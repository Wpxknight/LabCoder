import asyncio
import json
import os
import time
import uuid
from collections import defaultdict, deque
from dataclasses import dataclass, field
from datetime import timedelta

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import StreamingResponse
from opensandbox import Sandbox, SandboxManager
from opensandbox.adapters.factory import AdapterFactory
from opensandbox.config import ConnectionConfig
from opensandbox.models.execd import ExecutionHandlers, RunCommandOpts
from opensandbox.models.sandboxes import SandboxEndpoint, SandboxFilter
from pydantic import BaseModel


SCENARIOS = {"repair", "resume", "safety"}
RUN_TTL_SECONDS = int(os.getenv("RUN_TTL_SECONDS", "90"))
RUN_COMMAND_SECONDS = int(os.getenv("RUN_COMMAND_SECONDS", "60"))
RATE_LIMIT_WINDOW_SECONDS = int(os.getenv("RATE_LIMIT_WINDOW_SECONDS", "600"))
RATE_LIMIT_RUNS = int(os.getenv("RATE_LIMIT_RUNS", "4"))
MAX_RETAINED_RUNS = 12


class RunRequest(BaseModel):
    scenario: str


@dataclass
class RunRecord:
    id: str
    scenario: str
    client_ip: str
    state: str = "queued"
    created_at: float = field(default_factory=time.time)
    events: list[dict] = field(default_factory=list)
    condition: asyncio.Condition = field(default_factory=asyncio.Condition)
    finished: bool = False

    async def emit(self, event: dict) -> None:
        async with self.condition:
            self.events.append(event)
            self.condition.notify_all()


app = FastAPI(title="LabCoder Sandbox Controller", docs_url=None, redoc_url=None)
runs: dict[str, RunRecord] = {}
rate_windows: dict[str, deque[float]] = defaultdict(deque)
state_lock = asyncio.Lock()
active_run_id: str | None = None


def client_ip(request: Request) -> str:
    real_ip = request.headers.get("x-real-ip", "").strip()
    if real_ip:
        return real_ip
    forwarded = request.headers.get("x-forwarded-for", "")
    if forwarded:
        return forwarded.rsplit(",", 1)[-1].strip()
    return request.client.host if request.client else "unknown"


def enforce_rate_limit(ip: str) -> None:
    now = time.time()
    window = rate_windows[ip]
    while window and now - window[0] > RATE_LIMIT_WINDOW_SECONDS:
        window.popleft()
    if len(window) >= RATE_LIMIT_RUNS:
        raise HTTPException(status_code=429, detail="体验次数已达上限，请稍后再试。")
    window.append(now)


async def emit_lifecycle(record: RunRecord, phase: str, message: str, **extra: object) -> None:
    await record.emit({"type": "lifecycle", "phase": phase, "message": message, **extra})


def sandbox_connection() -> ConnectionConfig:
    return ConnectionConfig(
        domain=os.getenv("OPEN_SANDBOX_DOMAIN", "opensandbox:8080"),
        protocol="http",
        api_key=os.environ["OPEN_SANDBOX_API_KEY"],
        use_server_proxy=True,
        request_timeout=timedelta(seconds=35),
    )


async def runtime_has_labcoder_sandbox() -> bool:
    """Fail closed if a controller restart left a TTL-bound sandbox alive."""
    manager = await SandboxManager.create(sandbox_connection())
    try:
        page = await manager.list_sandbox_infos(
            SandboxFilter(metadata={"app": "labcoder"}, page_size=2, page=1)
        )
        return bool(page.sandbox_infos)
    finally:
        await manager.close()


async def run_in_sandbox(record: RunRecord) -> None:
    global active_run_id
    sandbox: Sandbox | None = None
    stdout_seen = False
    stderr_seen = False

    async def consume_stdout(message: object) -> None:
        nonlocal stdout_seen
        stdout_seen = True
        text = str(getattr(message, "text", ""))
        for line in text.splitlines() or [text]:
            line = line.strip()
            if not line:
                continue
            try:
                payload = json.loads(line)
            except json.JSONDecodeError:
                payload = {"type": "output", "stream": "stdout", "message": line[:1200]}
            await record.emit(payload)

    async def consume_stderr(message: object) -> None:
        nonlocal stderr_seen
        stderr_seen = True
        text = str(getattr(message, "text", "")).strip()
        if text:
            await record.emit({"type": "output", "stream": "stderr", "message": text[:1200]})

    try:
        record.state = "provisioning"
        await emit_lifecycle(record, "provisioning", "正在申请一次性 OpenSandbox 容器…")
        sandbox = await Sandbox.create(
            os.getenv("LABCODER_SANDBOX_IMAGE", "labcoder-sandbox:latest"),
            timeout=timedelta(seconds=RUN_TTL_SECONDS),
            ready_timeout=timedelta(seconds=30),
            env={"PYTHONUNBUFFERED": "1", "HOME": "/tmp"},
            metadata={"app": "labcoder", "scenario": record.scenario, "run": record.id},
            resource={"cpu": "500m", "memory": "384Mi"},
            entrypoint=["tail", "-f", "/dev/null"],
            connection_config=sandbox_connection(),
        )
        record.state = "running"
        await emit_lifecycle(
            record,
            "running",
            "沙箱已就绪，开始运行 LabCoder Harness。",
            sandbox_id=sandbox.id[:12],
        )

        handlers = ExecutionHandlers(on_stdout=consume_stdout, on_stderr=consume_stderr)
        # Lifecycle and readiness go through the authenticated control-plane
        # proxy. Command streaming stays on the private runtime network so SSE
        # output is not buffered by the lifecycle proxy.
        command_service = AdapterFactory(sandbox._connection_config).create_command_service(
            SandboxEndpoint(endpoint=f"sandbox-{sandbox.id}:44772")
        )
        execution = await command_service.run(
            f"python /opt/labcoder/run_demo.py {record.scenario}",
            opts=RunCommandOpts(
                timeout=timedelta(seconds=RUN_COMMAND_SECONDS),
                envs={"PYTHONUNBUFFERED": "1", "HOME": "/tmp"},
            ),
            handlers=handlers,
        )
        # Older execd transports can return accumulated logs without invoking
        # streaming callbacks. Replaying only in that case keeps the public SSE
        # contract complete while avoiding duplicate events on newer runtimes.
        if not stdout_seen:
            for message in execution.logs.stdout:
                await consume_stdout(message)
        if not stdout_seen and execution.text:
            class BufferedOutput:
                text = execution.text + "\n"

            await consume_stdout(BufferedOutput())
        if not stderr_seen:
            for message in execution.logs.stderr:
                await consume_stderr(message)
        if not stdout_seen:
            raise RuntimeError("沙箱命令未返回事件输出")
        if execution.exit_code not in (0, None):
            raise RuntimeError(f"预置任务退出码为 {execution.exit_code}")

        record.state = "cleaning"
        await emit_lifecycle(record, "cleaning", "运行产物已脱敏，正在销毁一次性环境…")
    except asyncio.CancelledError:
        raise
    except Exception as exc:
        record.state = "failed"
        await record.emit({"type": "error", "message": f"沙箱运行失败：{str(exc)[:320]}"})
    finally:
        if sandbox is not None:
            try:
                await sandbox.kill()
            except Exception:
                pass
            try:
                await sandbox.close()
            except Exception:
                pass

        if record.state != "failed":
            record.state = "completed"
            await emit_lifecycle(record, "destroyed", "临时容器与工作区已销毁。")
        record.finished = True
        await record.emit({"type": "done", "state": record.state})
        async with record.condition:
            record.condition.notify_all()
        async with state_lock:
            if active_run_id == record.id:
                active_run_id = None


@app.get("/health")
async def health() -> dict:
    return {"status": "healthy"}


@app.get("/status")
async def status() -> dict:
    current = runs.get(active_run_id) if active_run_id else None
    is_busy = bool(current and not current.finished)
    runtime_available = True
    if not is_busy:
        try:
            is_busy = await runtime_has_labcoder_sandbox()
        except Exception:
            runtime_available = False
    return {
        "mode": "single-concurrency",
        "runtime": "OpenSandbox / Docker",
        "runtime_available": runtime_available,
        "busy": is_busy,
        "active_scenario": current.scenario if current and not current.finished else None,
        "limits": {"cpu": "500m", "memory": "384Mi", "ttl_seconds": RUN_TTL_SECONDS},
    }


@app.post("/runs", status_code=202)
async def create_run(payload: RunRequest, request: Request) -> dict:
    global active_run_id
    if payload.scenario not in SCENARIOS:
        raise HTTPException(status_code=400, detail="未知的预置任务。")
    ip = client_ip(request)

    async with state_lock:
        active = runs.get(active_run_id) if active_run_id else None
        if active and not active.finished:
            raise HTTPException(status_code=409, detail="当前已有体验任务运行，请等待它完成。")
        try:
            runtime_busy = await runtime_has_labcoder_sandbox()
        except Exception as exc:
            raise HTTPException(status_code=503, detail="沙箱运行时暂时不可用，请稍后再试。") from exc
        if runtime_busy:
            raise HTTPException(status_code=409, detail="当前已有体验任务运行，请等待它完成。")
        enforce_rate_limit(ip)
        run_id = "run_" + uuid.uuid4().hex[:12]
        record = RunRecord(id=run_id, scenario=payload.scenario, client_ip=ip)
        runs[run_id] = record
        active_run_id = run_id

        completed = sorted(
            (item for item in runs.values() if item.finished and item.id != run_id),
            key=lambda item: item.created_at,
        )
        for old in completed[:-MAX_RETAINED_RUNS]:
            runs.pop(old.id, None)

    asyncio.create_task(run_in_sandbox(record))
    return {"run_id": run_id, "scenario": payload.scenario}


@app.get("/runs/{run_id}/events")
async def stream_events(run_id: str, request: Request) -> StreamingResponse:
    record = runs.get(run_id)
    if record is None:
        raise HTTPException(status_code=404, detail="运行记录不存在或已过期。")
    last_event_id = request.headers.get("last-event-id", "")
    try:
        cursor = max(0, int(last_event_id) + 1) if last_event_id else 0
    except ValueError:
        cursor = 0

    async def generate():
        nonlocal cursor
        while True:
            while cursor < len(record.events):
                event = record.events[cursor]
                yield f"id: {cursor}\ndata: {json.dumps(event, ensure_ascii=False)}\n\n"
                cursor += 1
                if event.get("type") == "done":
                    return
            if record.finished:
                return
            try:
                async with record.condition:
                    await asyncio.wait_for(record.condition.wait(), timeout=12)
            except TimeoutError:
                yield ": keep-alive\n\n"

    return StreamingResponse(
        generate(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no"},
    )
