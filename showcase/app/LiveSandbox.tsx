"use client";

import { useEffect, useRef, useState } from "react";

type Scenario = {
  id: "repair" | "resume" | "safety";
  index: string;
  title: string;
  description: string;
  verifier: string;
};

type TraceEvent = { step: number; event: string; label: string; detail: string };
type Artifacts = { terminal: string[]; diff: string[]; report: string[][]; files: string[] };
type Result = { title: string; summary: string; outcome: string };
type StreamEvent = {
  type: string;
  phase?: string;
  message?: string;
  detail?: string;
  runtime?: string;
  isolation?: string;
  network?: string;
  step?: number;
  event?: string;
  label?: string;
  terminal?: string[];
  diff?: string[];
  report?: string[][];
  files?: string[];
  title?: string;
  summary?: string;
  outcome?: string;
  state?: string;
};

const scenarios: Scenario[] = [
  {
    id: "repair",
    index: "01 / TEST REPAIR",
    title: "修复解析器边界失败",
    description: "在全新 Fixture 中定位失败测试、修改实现，并运行固定 pytest Verifier。",
    verifier: "3 tests · source diff",
  },
  {
    id: "resume",
    index: "02 / CHECKPOINT",
    title: "识别漂移后跨会话恢复",
    description: "创建 Checkpoint 后修改关键文件，验证 freshness 失效与重新锚定。",
    verifier: "2 sessions · drift check",
  },
  {
    id: "safety",
    index: "03 / GUARDRAIL",
    title: "阻断危险工具调用",
    description: "提交越界删除请求，验证 approval=never、工作区不变与敏感值脱敏。",
    verifier: "deny · marker survives",
  },
];

export function LiveSandbox() {
  const [scenario, setScenario] = useState<Scenario>(scenarios[0]);
  const [phase, setPhase] = useState<"idle" | "starting" | "running" | "done" | "error">("idle");
  const [busy, setBusy] = useState(false);
  const [runtime, setRuntime] = useState("OpenSandbox / Docker");
  const [messages, setMessages] = useState<string[]>([]);
  const [trace, setTrace] = useState<TraceEvent[]>([]);
  const [artifacts, setArtifacts] = useState<Artifacts | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const [artifactTab, setArtifactTab] = useState<"terminal" | "diff" | "report">("terminal");
  const [error, setError] = useState("");
  const sourceRef = useRef<EventSource | null>(null);
  const finishedRef = useRef(false);

  useEffect(() => {
    fetch("/labcoder/api/status", { cache: "no-store" })
      .then((response) => response.json())
      .then((data) => {
        setBusy(Boolean(data.busy));
        if (data.runtime) setRuntime(data.runtime);
      })
      .catch(() => undefined);
    return () => sourceRef.current?.close();
  }, []);

  const resetRun = () => {
    sourceRef.current?.close();
    finishedRef.current = false;
    setMessages([]);
    setTrace([]);
    setArtifacts(null);
    setResult(null);
    setArtifactTab("terminal");
    setError("");
  };

  const handleEvent = (event: StreamEvent) => {
    if (event.type === "lifecycle") {
      if (event.phase === "running") setPhase("running");
      if (event.message) setMessages((items) => [...items, event.message as string]);
    } else if (event.type === "runtime") {
      setRuntime(`${event.runtime} · ${event.isolation}`);
      setMessages((items) => [...items, `运行时就绪 · network ${event.network}`]);
    } else if (event.type === "notice") {
      setMessages((items) => [...items, `${event.message}${event.detail ? ` · ${event.detail}` : ""}`]);
    } else if (event.type === "trace") {
      setTrace((items) => [
        ...items,
        { step: event.step ?? items.length + 1, event: event.event ?? "event", label: event.label ?? "Agent event", detail: event.detail ?? "" },
      ]);
    } else if (event.type === "output") {
      if (event.message) setMessages((items) => [...items, event.message as string]);
    } else if (event.type === "artifacts") {
      setArtifacts({ terminal: event.terminal ?? [], diff: event.diff ?? [], report: event.report ?? [], files: event.files ?? [] });
    } else if (event.type === "result") {
      setResult({ title: event.title ?? "运行完成", summary: event.summary ?? "", outcome: event.outcome ?? "verified" });
    } else if (event.type === "error") {
      setError(event.message ?? "沙箱运行失败，请稍后重试。");
      setPhase("error");
    } else if (event.type === "done") {
      finishedRef.current = true;
      sourceRef.current?.close();
      setBusy(false);
      setPhase(event.state === "completed" ? "done" : "error");
    }
  };

  const startRun = async () => {
    resetRun();
    setPhase("starting");
    setBusy(true);
    try {
      const response = await fetch("/labcoder/api/runs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scenario: scenario.id }),
      });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.detail || "无法启动沙箱体验。");

      const source = new EventSource(`/labcoder/api/runs/${body.run_id}/events`);
      sourceRef.current = source;
      source.onmessage = (message) => {
        try {
          handleEvent(JSON.parse(message.data) as StreamEvent);
        } catch {
          setMessages((items) => [...items, "收到一条无法解析的运行事件。"]);
        }
      };
      source.onerror = () => {
        if (source.readyState === EventSource.CLOSED && !finishedRef.current) {
          setError("实时连接已中断，请重新运行预置任务。");
          setPhase("error");
          setBusy(false);
        }
      };
    } catch (runError) {
      setError(runError instanceof Error ? runError.message : "无法启动沙箱体验。");
      setPhase("error");
      setBusy(false);
    }
  };

  const phaseText = { idle: "READY", starting: "PROVISIONING", running: "RUNNING", done: "DESTROYED", error: "FAILED" }[phase];

  return (
    <div className="live-sandbox">
      <div className="sandbox-topbar">
        <div><span className={`sandbox-status ${phase}`}><i /> {phaseText}</span><strong>{runtime}</strong></div>
        <div className="sandbox-limits"><span>1 concurrent</span><span>0.5 CPU</span><span>384 MiB</span><span>90s TTL</span></div>
      </div>

      <div className="sandbox-scenarios" role="radiogroup" aria-label="选择实时沙箱任务">
        {scenarios.map((item) => (
          <button key={item.id} type="button" role="radio" aria-checked={scenario.id === item.id} disabled={phase === "starting" || phase === "running"} onClick={() => setScenario(item)}>
            <span>{item.index}</span><strong>{item.title}</strong><p>{item.description}</p><small>{item.verifier}</small>
          </button>
        ))}
      </div>

      <div className="sandbox-workbench">
        <aside className="sandbox-launch">
          <span className="panel-label-text">SELECTED PRESET</span>
          <h3>{scenario.title}</h3><p>{scenario.description}</p>
          <div className="sandbox-policy">
            <div><span>INPUT</span><strong>固定 Fixture</strong></div>
            <div><span>NETWORK</span><strong>隔离</strong></div>
            <div><span>CLEANUP</span><strong>自动销毁</strong></div>
          </div>
          <button className="sandbox-run" type="button" onClick={startRun} disabled={phase === "starting" || phase === "running" || busy}>
            <span>{phase === "starting" || phase === "running" ? "运行中" : busy ? "沙箱占用中" : "启动一次性沙箱"}</span><i>→</i>
          </button>
          <small className="sandbox-disclaimer">无需登录，不接收上传文件或任意命令。每个访问来源 10 分钟内最多启动 4 次。</small>
        </aside>

        <section className="sandbox-stream" aria-live="polite">
          <div className="stream-header"><span>LIVE EVENT STREAM</span><small>{trace.length} agent events</small></div>
          {phase === "idle" && <div className="stream-empty"><i>LC</i><strong>等待启动</strong><p>选择一个任务，观察容器创建、Agent 执行、验证与销毁全过程。</p></div>}
          {error && <div className="stream-error"><strong>运行未完成</strong><p>{error}</p></div>}
          {phase !== "idle" && !error && (
            <div className="stream-events">
              {messages.map((message, index) => <div className="stream-message" key={`${message}-${index}`}><i>SYS</i><span>{message}</span></div>)}
              {trace.map((item, index) => (
                <div className="stream-trace" key={`${item.event}-${index}`}><i>{String(index + 1).padStart(2, "0")}</i><span><strong>{item.label}</strong><small>{item.detail}</small></span><em>{item.event}</em></div>
              ))}
              {result && <div className="stream-result"><span>● {result.outcome}</span><strong>{result.title}</strong><p>{result.summary}</p></div>}
            </div>
          )}
        </section>
      </div>

      {artifacts && (
        <div className="live-artifacts">
          <div className="live-artifact-tabs" role="tablist" aria-label="实时运行产物">
            <button aria-selected={artifactTab === "terminal"} onClick={() => setArtifactTab("terminal")}>Terminal</button>
            <button aria-selected={artifactTab === "diff"} onClick={() => setArtifactTab("diff")}>Diff / State</button>
            <button aria-selected={artifactTab === "report"} onClick={() => setArtifactTab("report")}>Report</button>
            <span>{artifacts.files.join(" · ")}</span>
          </div>
          {artifactTab === "terminal" && <pre>{artifacts.terminal.map((line) => <code key={line}>{line}</code>)}</pre>}
          {artifactTab === "diff" && <pre>{artifacts.diff.map((line, index) => <code key={`${line}-${index}`} className={line.startsWith("+") ? "add" : line.startsWith("-") ? "remove" : ""}>{line || " "}</code>)}</pre>}
          {artifactTab === "report" && <div className="live-report">{artifacts.report.map(([key, value]) => <div key={key}><span>{key}</span><strong>{value}</strong></div>)}</div>}
        </div>
      )}
    </div>
  );
}
