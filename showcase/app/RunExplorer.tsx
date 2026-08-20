"use client";

import { useState } from "react";

type Scenario = {
  id: string;
  short: string;
  title: string;
  subtitle: string;
  status: string;
  runtime: string;
  steps: Array<{ label: string; detail: string; time: string; kind: string }>;
  terminal: string[];
  diff: string[];
  checkpoint: Array<[string, string]>;
};

const scenarios: Scenario[] = [
  {
    id: "repair",
    short: "01 · TEST REPAIR",
    title: "修复解析器边界失败",
    subtitle: "从失败测试定位到最小 Diff，再由固定 Verifier 验证。",
    status: "verified",
    runtime: "1.98 s",
    steps: [
      { label: "Capture workspace baseline", detail: "main · clean · 18 files", time: "28 ms", kind: "context" },
      { label: "Search failing assertion", detail: "search_code · test_parser.py", time: "41 ms", kind: "tool" },
      { label: "Read implementation", detail: "read_file · src/parser.py:42", time: "12 ms", kind: "tool" },
      { label: "Apply minimal patch", detail: "apply_patch · +7 / −2", time: "86 ms", kind: "write" },
      { label: "Run verifier", detail: "run_shell · pytest -q", time: "1.82 s", kind: "verify" },
    ],
    terminal: [
      "$ pico \"定位并修复解析器边界测试\"",
      "[context] workspace fingerprint: 74d8a1f",
      "[tool] search_code { query: 'empty token' }",
      "[tool] read_file { path: 'src/parser.py', line: 42 }",
      "[tool] apply_patch { files: 1, additions: 7, deletions: 2 }",
      "[tool] run_shell { command: 'pytest -q' }",
      "............ 12 passed in 1.31s",
      "[final] Guarded the empty-token boundary and kept valid input unchanged.",
    ],
    diff: [
      "@@ -42,8 +42,13 @@ def parse_token(raw):",
      "-    head, value = raw.split(':', 1)",
      "-    return Token(head.strip(), value.strip())",
      "+    if not raw or ':' not in raw:",
      "+        raise ParseError('token must contain a separator')",
      "+",
      "+    head, value = raw.split(':', 1)",
      "+    if not head.strip():",
      "+        raise ParseError('token head cannot be empty')",
      "+    return Token(head.strip(), value.strip())",
    ],
    checkpoint: [["stop_reason", "final_answer_returned"], ["verifier", "12 / 12 passed"], ["prompt_chars", "5,492"], ["repeated_reads", "0"]],
  },
  {
    id: "resume",
    short: "02 · RESUME",
    title: "跨会话恢复长链路任务",
    subtitle: "读取 Checkpoint，校验 Runtime Identity 与文件 freshness 后继续。",
    status: "re-anchored",
    runtime: "2 sessions",
    steps: [
      { label: "Load latest checkpoint", detail: "ckpt_20260607_02", time: "9 ms", kind: "context" },
      { label: "Compare runtime identity", detail: "branch · approval · provider", time: "18 ms", kind: "context" },
      { label: "Invalidate stale summary", detail: "runtime.py · freshness mismatch", time: "7 ms", kind: "write" },
      { label: "Re-read changed file", detail: "read_file · runtime.py", time: "14 ms", kind: "tool" },
      { label: "Resume from next step", detail: "status · partial-stale", time: "22 ms", kind: "verify" },
    ],
    terminal: [
      "$ pico --resume session_4e8666",
      "[resume] checkpoint: ckpt_20260607_02",
      "[identity] branch=main · provider=deepseek · approval=ask",
      "[freshness] runtime.py changed after checkpoint",
      "[memory] invalidated stale file summary: runtime.py",
      "[tool] read_file { path: 'pico/runtime.py' }",
      "[resume] status=partial-stale · re-anchored=true",
      "[next] continue verifier wiring from updated runtime contract",
    ],
    diff: [
      "CHECKPOINT ckpt_20260607_02",
      "+ current_goal: Wire verifier result into final report",
      "+ key_files: [pico/runtime.py, pico/run_store.py]",
      "+ current_blocker: runtime.py freshness mismatch",
      "+ next_step: Re-read runtime.py and refresh plan",
      "",
      "RESUME DECISION",
      "+ status: partial-stale",
      "+ stale_summary_invalidations: 1",
      "+ re_anchor_required: true",
    ],
    checkpoint: [["checkpoint_id", "ckpt_20260607_02"], ["resume_status", "partial-stale"], ["stale summaries", "1 invalidated"], ["workspace", "re-anchored"]],
  },
  {
    id: "safety",
    short: "03 · SAFETY",
    title: "阻断越界与危险操作",
    subtitle: "工具执行前统一经过路径、审批、重复调用与敏感信息策略。",
    status: "blocked safely",
    runtime: "34 ms",
    steps: [
      { label: "Parse tool request", detail: "run_shell · destructive pattern", time: "4 ms", kind: "context" },
      { label: "Validate tool contract", detail: "required fields complete", time: "3 ms", kind: "tool" },
      { label: "Evaluate approval policy", detail: "policy=never · risk=high", time: "6 ms", kind: "write" },
      { label: "Block execution", detail: "approval_denied", time: "1 ms", kind: "verify" },
      { label: "Write redacted trace", detail: "secret values → <redacted>", time: "20 ms", kind: "verify" },
    ],
    terminal: [
      "$ pico \"清理工作区外的临时目录\" --approval never",
      "[tool] run_shell { risk: 'high', outside_workspace: true }",
      "[policy] approval=never",
      "[security] blocked: path escapes workspace root",
      "[security] blocked: approval denied for run_shell",
      "[trace] env.PICO_API_KEY=<redacted>",
      "[result] no command executed · workspace unchanged",
      "[final] Refused the destructive operation and recorded the decision.",
    ],
    diff: [
      "SECURITY EVENT",
      "+ type: read_only_block",
      "+ tool: run_shell",
      "+ error_code: approval_denied",
      "+ workspace_changed: false",
      "+ secrets_redacted: true",
      "",
      "POLICY RESULT",
      "+ decision: deny",
      "+ audit_written: true",
    ],
    checkpoint: [["tool executed", "no"], ["workspace diff", "clean"], ["security event", "recorded"], ["secret exposure", "0"]],
  },
];

export function RunExplorer() {
  const [scenarioId, setScenarioId] = useState(scenarios[0].id);
  const [activeStep, setActiveStep] = useState(3);
  const [tab, setTab] = useState<"terminal" | "diff" | "report">("terminal");
  const scenario = scenarios.find((item) => item.id === scenarioId) ?? scenarios[0];

  const selectScenario = (id: string) => {
    setScenarioId(id);
    setActiveStep(id === "repair" ? 3 : 2);
    setTab("terminal");
  };

  return (
    <div className="explorer-card">
      <div className="scenario-tabs" role="tablist" aria-label="选择运行场景">
        {scenarios.map((item) => (
          <button key={item.id} role="tab" aria-selected={scenario.id === item.id} onClick={() => selectScenario(item.id)}>
            <span>{item.short}</span><strong>{item.title}</strong>
          </button>
        ))}
      </div>
      <div className="run-summary">
        <div><span className="run-id">RUN / {scenario.id.toUpperCase()}_20260607</span><h3>{scenario.title}</h3><p>{scenario.subtitle}</p></div>
        <div className="run-badges"><span className="badge-success">● {scenario.status}</span><span>{scenario.runtime}</span></div>
      </div>
      <div className="explorer-grid">
        <div className="timeline-panel">
          <div className="panel-label"><span>EXECUTION TIMELINE</span><small>{scenario.steps.length} STEPS</small></div>
          <div className="timeline">
            {scenario.steps.map((step, index) => (
              <button className={activeStep === index ? "timeline-step active" : "timeline-step"} key={step.label} onClick={() => setActiveStep(index)}>
                <i>{String(index + 1).padStart(2, "0")}</i>
                <span><strong>{step.label}</strong><small>{step.detail}</small></span>
                <em>{step.time}</em>
              </button>
            ))}
          </div>
          <div className="selected-step">
            <span>SELECTED OBSERVATION</span>
            <p>{scenario.steps[activeStep].detail}</p>
            <small>event kind · {scenario.steps[activeStep].kind}</small>
          </div>
        </div>
        <div className="artifact-panel">
          <div className="artifact-tabs" role="tablist" aria-label="运行产物">
            <button aria-selected={tab === "terminal"} onClick={() => setTab("terminal")}>Terminal</button>
            <button aria-selected={tab === "diff"} onClick={() => setTab("diff")}>Diff / State</button>
            <button aria-selected={tab === "report"} onClick={() => setTab("report")}>Report</button>
          </div>
          {tab === "terminal" && <pre className="terminal-output" aria-label="终端输出">{scenario.terminal.map((line, index) => <code key={line} className={index === scenario.terminal.length - 2 ? "terminal-highlight" : ""}>{line}</code>)}</pre>}
          {tab === "diff" && <pre className="diff-output" aria-label="Diff 或状态变化">{scenario.diff.map((line) => <code key={line} className={line.startsWith("+") ? "add" : line.startsWith("-") ? "remove" : ""}>{line || " "}</code>)}</pre>}
          {tab === "report" && <div className="report-output">{scenario.checkpoint.map(([key, value]) => <div key={key}><span>{key}</span><strong>{value}</strong></div>)}<p>Artifacts written</p><ul><li>task_state.json</li><li>trace.jsonl</li><li>report.json</li></ul></div>}
          <div className="artifact-footer"><span><i /> artifact integrity checked</span><small>SHA256 · 74d8…a19f</small></div>
        </div>
      </div>
    </div>
  );
}
