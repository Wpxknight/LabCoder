import type { Metadata } from "next";
import { LiveSandbox } from "./LiveSandbox";
import { RunExplorer } from "./RunExplorer";

export const metadata: Metadata = {
  title: "LabCoder — Coding Agent Run Explorer",
  description:
    "面向科研代码仓库的轻量 Coding Agent Harness：可恢复、可验证、可审计。",
};

const metrics = [
  { value: "12 / 12", label: "固定回归任务通过", note: "Verifier pass rate 100%" },
  { value: "16.36%", label: "平均 Prompt 压缩", note: "6994 → 5576 chars" },
  { value: "90%", label: "恢复实验成功率", note: "10 类 Resume 场景" },
  { value: "100%", label: "Workspace 漂移识别", note: "拒绝过期状态误接续" },
];

const layers = [
  {
    index: "01",
    title: "Runtime Baseline",
    text: "采集分支、未提交改动与关键文档，将每次运行锚定到明确的 Workspace 状态。",
    tags: ["Git state", "Project docs", "Runtime identity"],
  },
  {
    index: "02",
    title: "Bounded Context",
    text: "Prefix、Working Memory、Relevant Memory、History 与 Current Request 分区预算并独立治理。",
    tags: ["Prefix reuse", "Compression", "Freshness"],
  },
  {
    index: "03",
    title: "Controlled Action",
    text: "七类受控工具覆盖检索、修改、命令执行与只读委派，统一经过权限和路径策略。",
    tags: ["Tool contract", "Approval", "Path sandbox"],
  },
  {
    index: "04",
    title: "Auditable State",
    text: "Task State、Trace、Report 与 Checkpoint 形成可恢复、可复盘、可回归的执行证据链。",
    tags: ["Trace JSONL", "Checkpoint", "Verifier"],
  },
];

const benchmarkRows = [
  ["Harness Regression", "12 tasks", "12 / 12", "固定 Fixture · Tool 白名单 · Verifier"],
  ["Context Ablation", "12 configs", "16.36%", "平均 Prompt 字符压缩率"],
  ["Recovery / Resume", "10 cases", "90%", "恢复成功率"],
  ["Workspace Drift", "10 cases", "100%", "运行身份与文件 freshness 识别"],
];

export default function Home() {
  return (
    <main>
      <nav className="nav" aria-label="主导航">
        <a className="brand" href="#top" aria-label="LabCoder 首页">
          <span className="brand-mark">LC</span>
          <span>LabCoder</span>
          <span className="brand-slash">/</span>
          <span className="brand-muted">Run Explorer</span>
        </a>
        <div className="nav-links">
          <a href="#sandbox">实时体验</a>
          <a href="#explorer">运行回放</a>
          <a href="#architecture">架构</a>
          <a href="#benchmarks">评测</a>
          <a className="nav-labops" href="/labops/">LabOps ↗</a>
        </div>
      </nav>

      <section className="hero section-shell" id="top">
        <div className="hero-copy">
          <div className="eyebrow"><span className="status-dot" /> CODING AGENT HARNESS · 2026</div>
          <h1>让 Coding Agent 的每一步，<br /><span>都可恢复、可验证、可审计。</span></h1>
          <p className="hero-lead">
            LabCoder 面向研究生实验室科研代码仓库，处理代码排查、测试修复、实验脚本维护与跨会话接续；重点解决长链路任务中的上下文膨胀、重复读取、工具误调用和执行过程难复盘。
          </p>
          <div className="hero-actions">
            <a className="button button-primary" href="#sandbox"><span>▶</span> 启动实时沙箱</a>
            <a className="button button-secondary" href="#explorer">查看运行回放</a>
          </div>
          <div className="tech-line" aria-label="技术栈">
            <span>Python</span><span>Agent Loop</span><span>Tool Calling</span><span>Memory</span><span>Checkpoint / Resume</span>
          </div>
        </div>

        <div className="hero-console" aria-label="LabCoder 运行概览">
          <div className="window-bar">
            <span className="traffic red" /><span className="traffic amber" /><span className="traffic green" />
            <span className="window-title">run_20260607_143208 · verified</span>
            <span className="window-live">LIVE TRACE</span>
          </div>
          <div className="console-body">
            <div className="console-command"><span>$</span> pico &quot;定位并修复解析器边界测试&quot;</div>
            <div className="console-baseline">
              <span>WORKSPACE</span><strong>fixture/parser-repo</strong>
              <span>BRANCH</span><strong>main · dirty: 0</strong>
              <span>POLICY</span><strong>approval: ask</strong>
            </div>
            <div className="console-stream">
              <p><i className="step-ok">01</i><span>baseline_captured</span><em>28 ms</em></p>
              <p><i className="step-ok">02</i><span>search_code</span><em>41 ms</em></p>
              <p><i className="step-ok">03</i><span>read_file · parser.py</span><em>12 ms</em></p>
              <p><i className="step-active">04</i><span>apply_patch · +7 / −2</span><em>86 ms</em></p>
              <p><i className="step-ok">05</i><span>run_shell · pytest -q</span><em>1.82 s</em></p>
            </div>
            <div className="console-result">
              <div><span>VERIFIER</span><strong>12 passed</strong></div>
              <div><span>STOP REASON</span><strong>final_answer_returned</strong></div>
            </div>
          </div>
        </div>
      </section>

      <section className="metrics section-shell" aria-label="核心指标">
        {metrics.map((metric) => (
          <article className="metric-card" key={metric.label}>
            <strong>{metric.value}</strong>
            <span>{metric.label}</span>
            <small>{metric.note}</small>
          </article>
        ))}
      </section>

      <section className="sandbox-wrap" id="sandbox">
        <div className="section-shell section-block">
          <div className="section-heading split-heading sandbox-heading">
            <div>
              <div className="section-kicker">LIVE INTERVIEW SANDBOX</div>
              <h2>每次体验，都是一个<br />全新的一次性环境。</h2>
            </div>
            <p>选择固定任务后，OpenSandbox 会创建受限容器并运行真实 LabCoder Harness。页面实时展示 Agent Trace、代码 Diff 和验证报告，任务结束后自动销毁环境。</p>
          </div>
          <LiveSandbox />
        </div>
      </section>

      <section className="section-shell section-block" id="explorer">
        <div className="section-heading split-heading">
          <div>
            <div className="section-kicker">INTERACTIVE RUN EXPLORER</div>
            <h2>不是聊天截图，<br />而是一条完整执行证据链。</h2>
          </div>
          <p>选择一个预置场景，沿时间线查看 Agent 的决策、工具参数、Observation、文件 Diff、Checkpoint 与最终验证结果。</p>
        </div>
        <RunExplorer />
      </section>

      <section className="architecture-wrap" id="architecture">
        <div className="section-shell section-block">
          <div className="section-heading">
            <div className="section-kicker">HARNESS ARCHITECTURE</div>
            <h2>感知、决策、行动、记录。</h2>
            <p>模型负责推理，Harness 负责边界、状态和证据。</p>
          </div>
          <div className="layer-stack">
            {layers.map((layer) => (
              <article className="layer" key={layer.index}>
                <span className="layer-index">{layer.index}</span>
                <div className="layer-copy"><h3>{layer.title}</h3><p>{layer.text}</p></div>
                <div className="layer-tags">{layer.tags.map((tag) => <span key={tag}>{tag}</span>)}</div>
              </article>
            ))}
          </div>
          <div className="flow-line" aria-label="Agent 运行循环">
            <span>Workspace</span><i>→</i><span>Context Builder</span><i>→</i><span>Model Client</span><i>→</i><span>Tool Policy</span><i>→</i><span>Run Store</span><i>↻</i>
          </div>
        </div>
      </section>

      <section className="section-shell section-block" id="benchmarks">
        <div className="section-heading split-heading benchmark-heading">
          <div>
            <div className="section-kicker">REPRODUCIBLE BENCHMARK</div>
            <h2>指标来自固定任务，<br />而不是主观演示。</h2>
          </div>
          <div className="provenance-card"><span>DATA PROVENANCE</span><strong>main-resume-repro-2026-06-07</strong><small>Fixture · Budget · Verifier · Raw artifacts</small></div>
        </div>
        <div className="benchmark-table" role="table" aria-label="LabCoder Benchmark 结果">
          <div className="benchmark-row benchmark-head" role="row">
            <span>实验层</span><span>样本</span><span>结果</span><span>验证口径</span>
          </div>
          {benchmarkRows.map((row) => (
            <div className="benchmark-row" role="row" key={row[0]}>
              <strong>{row[0]}</strong><span>{row[1]}</span><b>{row[2]}</b><span>{row[3]}</span>
            </div>
          ))}
        </div>
        <div className="benchmark-note">
          <span>口径边界</span>
          <p>Harness regression 证明运行时合同稳定，不外推模型能力上限；Context、Memory 与 Recovery 指标只描述对应模块收益。</p>
        </div>
      </section>

      <section className="guardrails-wrap">
        <div className="section-shell guardrails">
          <div>
            <div className="section-kicker light">SECURITY BY DEFAULT</div>
            <h2>把工具能力放进明确边界。</h2>
          </div>
          <div className="guardrail-grid">
            <article><strong>01</strong><h3>路径隔离</h3><p>所有文件操作限制在当前 Workspace，拒绝目录逃逸。</p></article>
            <article><strong>02</strong><h3>审批策略</h3><p>高风险命令进入 ask / auto / never 统一决策链。</p></article>
            <article><strong>03</strong><h3>重复拦截</h3><p>识别无进展的重复工具调用，避免循环消耗预算。</p></article>
            <article><strong>04</strong><h3>敏感脱敏</h3><p>Trace 与 Report 写盘前统一替换环境密钥。</p></article>
          </div>
        </div>
      </section>

      <footer className="footer section-shell">
        <div><span className="brand-mark">LC</span><strong>LabCoder</strong><small>Engineering evidence for a local coding agent.</small></div>
        <p>Built around controlled tools, bounded context and recoverable state.</p>
        <a href="#top">返回顶部 ↑</a>
      </footer>
    </main>
  );
}
