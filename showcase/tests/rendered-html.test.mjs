import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../", import.meta.url);

async function render() {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("test", `${process.pid}-${Date.now()}`);
  const { default: worker } = await import(workerUrl.href);
  return worker.fetch(
    new Request("http://localhost/", { headers: { accept: "text/html" } }),
    { ASSETS: { fetch: async () => new Response("Not found", { status: 404 }) } },
    { waitUntil() {}, passThroughOnException() {} },
  );
}

test("server-renders the LabCoder case study", async () => {
  const response = await render();
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/i);
  const html = await response.text();
  assert.match(html, /LabCoder/);
  assert.match(html, /Coding Agent Run Explorer/i);
  assert.match(html, /12 \/ 12/);
  assert.match(html, /16\.36%/);
  assert.match(html, /Checkpoint/);
  assert.match(html, /LIVE INTERVIEW SANDBOX/);
  assert.match(html, /OpenSandbox/);
  assert.doesNotMatch(html, /codex-preview|Your site is taking shape/);
});

test("ships a project-specific social card and no starter preview", async () => {
  const [page, layout, packageJson, og] = await Promise.all([
    readFile(new URL("app/page.tsx", root), "utf8"),
    readFile(new URL("app/layout.tsx", root), "utf8"),
    readFile(new URL("package.json", root), "utf8"),
    readFile(new URL("public/og.png", root)),
  ]);
  assert.match(page, /RunExplorer/);
  assert.match(page, /LiveSandbox/);
  assert.match(layout, /og\.png/);
  assert.doesNotMatch(packageJson, /react-loading-skeleton/);
  assert.ok(og.length > 100_000);
});
