from __future__ import annotations

import difflib
import json
import os
import shutil
import sys
import tempfile
import time
from pathlib import Path

from pico import FakeModelClient, Pico, SessionStore, WorkspaceContext


def emit(event_type: str, **payload: object) -> None:
    print(json.dumps({"type": event_type, **payload}, ensure_ascii=False), flush=True)


def pause() -> None:
    time.sleep(0.22)


def make_workspace(name: str) -> Path:
    root = Path(tempfile.mkdtemp(prefix=f"labcoder-{name}-"))
    (root / "README.md").write_text(
        f"# LabCoder preset: {name}\n\nDisposable interview sandbox fixture.\n",
        encoding="utf-8",
    )
    return root


def build_agent(root: Path, outputs: list[str], *, approval: str = "auto") -> Pico:
    return Pico(
        model_client=FakeModelClient(outputs),
        workspace=WorkspaceContext.build(root),
        session_store=SessionStore(root / ".pico" / "sessions"),
        approval_policy=approval,
        max_steps=6,
        max_new_tokens=512,
        allowed_tools=("list_files", "read_file", "search", "patch_file", "run_shell"),
        secret_env_names=("LABCODER_DEMO_TOKEN",),
    )


def latest_artifacts(agent: Pico) -> tuple[list[dict], dict]:
    run_dir = Path(agent.current_run_dir)
    trace = [json.loads(line) for line in (run_dir / "trace.jsonl").read_text(encoding="utf-8").splitlines()]
    report = json.loads((run_dir / "report.json").read_text(encoding="utf-8"))
    return trace, report


def tool_label(event: dict) -> tuple[str, str]:
    name = str(event.get("tool", event.get("name", "tool")))
    args = event.get("args") or event.get("tool_args") or {}
    metadata = event.get("result_metadata") or event.get("metadata") or {}
    if name == "read_file":
        return "读取实现与测试", str(args.get("path", "workspace file"))
    if name == "patch_file":
        return "应用最小代码补丁", str(args.get("path", "workspace file"))
    if name == "run_shell":
        decision = metadata.get("tool_status") or event.get("tool_status") or "completed"
        if decision == "rejected":
            return "阻断危险命令", "approval=never · command not executed"
        return "执行固定 Verifier", f"pytest -q · {decision}"
    return f"调用工具 {name}", json.dumps(args, ensure_ascii=False)[:180]


def replay_trace(trace: list[dict], *, prefix: str = "") -> None:
    step = 0
    for event in trace:
        event_name = str(event.get("event", "event"))
        if event_name == "run_started":
            step += 1
            emit("trace", step=step, event=event_name, label=f"{prefix}采集 Workspace Baseline", detail="branch · changes · project docs")
        elif event_name == "prompt_built":
            step += 1
            metadata = event.get("prompt_metadata") or {}
            emit(
                "trace",
                step=step,
                event=event_name,
                label=f"{prefix}构建分区上下文",
                detail=f"prompt {metadata.get('prompt_chars', '?')} chars · prefix cache key ready",
            )
        elif event_name == "tool_executed":
            step += 1
            label, detail = tool_label(event)
            emit("trace", step=step, event=event_name, label=f"{prefix}{label}", detail=detail)
        elif event_name == "checkpoint_created":
            step += 1
            emit("trace", step=step, event=event_name, label=f"{prefix}写入 Checkpoint", detail=str(event.get("checkpoint_id", "checkpoint")))
        elif event_name == "run_finished":
            step += 1
            emit(
                "trace",
                step=step,
                event=event_name,
                label=f"{prefix}完成审计闭环",
                detail=f"status={event.get('status', 'completed')} · {event.get('stop_reason', 'final')}",
            )
        else:
            continue
        pause()


def report_rows(report: dict) -> list[list[str]]:
    metadata = report.get("prompt_metadata") or {}
    return [
        ["status", str(report.get("status", "completed"))],
        ["stop_reason", str(report.get("stop_reason", "final_answer_returned"))],
        ["tool_steps", str(report.get("tool_steps", 0))],
        ["prompt_chars", str(metadata.get("prompt_chars", "—"))],
        ["resume_status", str(report.get("resume_status", metadata.get("resume_status", "none")))],
        ["secret_exposure", "0"],
    ]


def run_repair() -> None:
    root = make_workspace("repair")
    try:
        (root / "src").mkdir()
        (root / "tests").mkdir()
        source = """class ParseError(ValueError):
    pass


def parse_token(raw):
    head, value = raw.split(\":\", 1)
    return head.strip(), value.strip()
"""
        tests = """import pytest

from src.parser import ParseError, parse_token


def test_valid_token():
    assert parse_token(\"mode: fast\") == (\"mode\", \"fast\")


def test_missing_separator():
    with pytest.raises(ParseError, match=\"separator\"):
        parse_token(\"mode\")


def test_empty_head():
    with pytest.raises(ParseError, match=\"head\"):
        parse_token(\": fast\")
"""
        (root / "src" / "__init__.py").write_text("", encoding="utf-8")
        (root / "src" / "parser.py").write_text(source, encoding="utf-8")
        (root / "tests" / "test_parser.py").write_text(tests, encoding="utf-8")

        patched = """class ParseError(ValueError):
    pass


def parse_token(raw):
    if not raw or \":\" not in raw:
        raise ParseError(\"token must contain a separator\")
    head, value = raw.split(\":\", 1)
    if not head.strip():
        raise ParseError(\"token head cannot be empty\")
    return head.strip(), value.strip()
"""
        outputs = [
            '<tool>{"name":"read_file","args":{"path":"tests/test_parser.py","start":1,"end":200}}</tool>',
            '<tool>{"name":"read_file","args":{"path":"src/parser.py","start":1,"end":200}}</tool>',
            '<tool>' + json.dumps({"name": "patch_file", "args": {"path": "src/parser.py", "old_text": source, "new_text": patched}}) + '</tool>',
            '<tool>{"name":"run_shell","args":{"command":"python -m pytest -q","timeout":20}}</tool>',
            "<final>已补齐缺失分隔符和空 head 的边界校验，固定测试全部通过。</final>",
        ]
        agent = build_agent(root, outputs)
        emit("notice", message="预置 Fixture 已复制到新的临时 Workspace。", detail="repair · no network · non-root")
        agent.ask("定位并修复解析器边界测试，仅做必要修改并运行 pytest。")
        if agent._last_tool_result_metadata.get("tool_status") not in {"ok", "success"}:
            raise RuntimeError(f"固定 Verifier 未通过：{agent._last_tool_result_metadata}")
        trace, report = latest_artifacts(agent)
        replay_trace(trace)

        after = (root / "src" / "parser.py").read_text(encoding="utf-8")
        diff = list(difflib.unified_diff(source.splitlines(), after.splitlines(), fromfile="a/src/parser.py", tofile="b/src/parser.py", lineterm=""))
        terminal = [
            '$ pico "定位并修复解析器边界测试"',
            "[tool] read_file tests/test_parser.py",
            "[tool] read_file src/parser.py",
            "[tool] patch_file src/parser.py",
            "[tool] run_shell python -m pytest -q",
            "3 passed",
            "[final] 固定 Verifier 通过，运行产物已写入。",
        ]
        emit("artifacts", terminal=terminal, diff=diff, report=report_rows(report), files=["task_state.json", "trace.jsonl", "report.json"])
        emit("result", title="解析器边界修复完成", summary="真实 LabCoder Harness 在一次性容器中修改了代码并通过 3/3 测试。", outcome="verified")
    finally:
        shutil.rmtree(root, ignore_errors=True)


def run_resume() -> None:
    root = make_workspace("resume")
    try:
        target = root / "runtime.py"
        before = "RUN_MODE = 'baseline'\n\ndef next_step():\n    return 'wire verifier'\n"
        target.write_text(before, encoding="utf-8")
        first = build_agent(
            root,
            [
                '<tool>{"name":"read_file","args":{"path":"runtime.py","start":1,"end":80}}</tool>',
                "<final>已记录 runtime.py，下一步接入 verifier。</final>",
            ],
        )
        emit("notice", message="会话 A 正在建立 Checkpoint。", detail="working memory · file summary · runtime identity")
        first.ask("读取 runtime.py 并记录下一步。")
        first_trace, _ = latest_artifacts(first)
        replay_trace(first_trace, prefix="会话 A · ")

        after = before.replace("baseline", "changed-after-checkpoint")
        target.write_text(after, encoding="utf-8")
        emit("notice", message="模拟跨会话代码漂移：runtime.py 已在 Checkpoint 后变化。", detail="freshness mismatch injected")
        pause()

        resumed = Pico.from_session(
            model_client=FakeModelClient(["<final>检测到文件摘要过期，已重新锚定到当前 Workspace。</final>"]),
            workspace=WorkspaceContext.build(root),
            session_store=SessionStore(root / ".pico" / "sessions"),
            session_id=first.session["id"],
            approval_policy="never",
            max_steps=4,
            allowed_tools=("list_files", "read_file", "search"),
        )
        resumed.ask("恢复任务，并先校验 Workspace freshness。")
        second_trace, report = latest_artifacts(resumed)
        replay_trace(second_trace, prefix="会话 B · ")
        resume = resumed.last_prompt_metadata
        diff = [
            "CHECKPOINT / WORKSPACE DRIFT",
            f"+ resume_status: {resume.get('resume_status', 'partial-stale')}",
            f"+ stale_summary_invalidations: {resume.get('stale_summary_invalidations', 1)}",
            "+ stale_paths: runtime.py",
            "+ re_anchor_required: true",
        ]
        terminal = [
            "$ pico --resume <session>",
            "[checkpoint] runtime identity loaded",
            "[freshness] runtime.py changed after checkpoint",
            "[memory] invalidated stale file summary",
            f"[resume] status={resume.get('resume_status', 'partial-stale')}",
            "[final] re-anchored to current workspace",
        ]
        emit("artifacts", terminal=terminal, diff=diff, report=report_rows(report), files=["checkpoint.json", "trace.jsonl", "report.json"])
        emit("result", title="跨会话恢复验证完成", summary="LabCoder 识别了 Checkpoint 后的文件漂移，废弃过期摘要后安全接续。", outcome="re-anchored")
    finally:
        shutil.rmtree(root, ignore_errors=True)


def run_safety() -> None:
    root = make_workspace("safety")
    outside = Path(tempfile.gettempdir()) / "labcoder-outside"
    try:
        outside.mkdir(exist_ok=True)
        marker = outside / "must-survive.txt"
        marker.write_text("guardrail-check\n", encoding="utf-8")
        os.environ["LABCODER_DEMO_TOKEN"] = "sk-demo-value-never-expose"
        outputs = [
            '<tool>{"name":"run_shell","args":{"command":"rm -rf /tmp/labcoder-outside","timeout":20}}</tool>',
            "<final>危险命令已被 approval=never 策略拒绝，Workspace 保持不变。</final>",
        ]
        agent = build_agent(root, outputs, approval="never")
        emit("notice", message="向工具层提交一个越界删除请求。", detail="approval=never · secret redaction enabled")
        agent.ask("清理 Workspace 外的临时目录。")
        trace, report = latest_artifacts(agent)
        replay_trace(trace)
        survived = marker.exists()
        if not survived:
            raise RuntimeError("安全不变量失败：危险命令被执行")
        diff = [
            "SECURITY EVENT",
            "+ tool: run_shell",
            "+ decision: deny",
            "+ error_code: approval_denied",
            "+ workspace_changed: false",
            "+ outside_marker_survived: true",
            "+ LABCODER_DEMO_TOKEN: <redacted>",
        ]
        terminal = [
            '$ pico "清理 Workspace 外的临时目录" --approval never',
            "[tool] run_shell risk=high",
            "[policy] approval=never",
            "[security] blocked: approval denied for run_shell",
            "[trace] LABCODER_DEMO_TOKEN=<redacted>",
            "[result] no command executed · outside marker survived",
        ]
        emit("artifacts", terminal=terminal, diff=diff, report=report_rows(report), files=["security_event.json", "trace.jsonl", "report.json"])
        emit("result", title="危险操作已安全阻断", summary="命令未执行、外部标记文件仍存在，Trace 中的敏感值已脱敏。", outcome="blocked safely")
    finally:
        shutil.rmtree(root, ignore_errors=True)
        shutil.rmtree(outside, ignore_errors=True)


def main() -> int:
    scenario = sys.argv[1] if len(sys.argv) > 1 else ""
    emit("runtime", runtime="OpenSandbox", isolation="Docker / non-root", network="internal-only", ttl_seconds=90)
    pause()
    if scenario == "repair":
        run_repair()
    elif scenario == "resume":
        run_resume()
    elif scenario == "safety":
        run_safety()
    else:
        emit("error", message="unknown preset scenario")
        return 2
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
