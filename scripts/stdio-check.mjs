#!/usr/bin/env node
/**
 * stdio round-trip check for apex-infrastructure-mcp.
 *
 * Spawns the built server (dist/index.js), runs initialize + tools/list,
 * then calls free read tools against the LIVE corpus (get_corpus_stats,
 * search_company for UBER, entity_graph for UBER, commitment_timeline for
 * CIK 1750) and one local tool (verify_math_claim).
 * Exits non-zero if any step fails. Run: npm run check:stdio
 */
import { spawn } from "node:child_process";
import { once } from "node:events";

const proc = spawn("node", ["dist/index.js"], { stdio: ["pipe", "pipe", "inherit"] });

let buffer = "";
const pending = new Map();
let nextId = 1;

proc.stdout.on("data", (chunk) => {
  buffer += chunk.toString("utf8");
  let idx;
  while ((idx = buffer.indexOf("\n")) >= 0) {
    const line = buffer.slice(0, idx).trim();
    buffer = buffer.slice(idx + 1);
    if (!line) continue;
    let msg;
    try {
      msg = JSON.parse(line);
    } catch {
      continue;
    }
    if (msg.id !== undefined && pending.has(msg.id)) {
      pending.get(msg.id)(msg);
      pending.delete(msg.id);
    }
  }
});

function send(method, params) {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    pending.set(id, resolve);
    proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
    setTimeout(() => reject(new Error(`timeout waiting for ${method}`)), 60000);
  });
}

function notify(method, params) {
  proc.stdin.write(JSON.stringify({ jsonrpc: "2.0", method, params }) + "\n");
}

function fail(message) {
  console.error(`FAIL: ${message}`);
  proc.kill();
  process.exit(1);
}

try {
  const init = await send("initialize", {
    protocolVersion: "2025-03-26",
    capabilities: {},
    clientInfo: { name: "stdio-check", version: "1.0.0" },
  });
  if (init.error) fail(`initialize error: ${JSON.stringify(init.error)}`);
  console.log(`initialize OK — server: ${init.result.serverInfo.name} ${init.result.serverInfo.version}`);
  notify("notifications/initialized", {});

  const list = await send("tools/list", {});
  if (list.error) fail(`tools/list error: ${JSON.stringify(list.error)}`);
  const names = list.result.tools.map((t) => t.name);
  console.log(`tools/list OK — ${names.length} tools: ${names.join(", ")}`);
  const expected = [
    "get_corpus_stats",
    "search_company",
    "search_findings",
    "get_company_findings",
    "get_latest_filing",
    "recompute_metric",
    "compare_periods",
    "get_source_reference",
    "get_major_findings",
    "get_markets_overview",
    "verify_seal",
    "verify_math_claim",
    "entity_graph",
    "commitment_timeline",
    "get_api_capabilities",
  ];
  for (const name of expected) {
    if (!names.includes(name)) fail(`missing tool: ${name}`);
  }

  const stats = await send("tools/call", { name: "get_corpus_stats", arguments: {} });
  const statsText = stats.result?.content?.[0]?.text ?? "";
  console.log(`get_corpus_stats (live, no key) — first 300 chars:\n${statsText.slice(0, 300)}`);
  if (stats.result?.isError) fail("get_corpus_stats returned a tool error");
  const statsJson = JSON.parse(statsText);
  if (!statsJson.success || !(statsJson.corpus?.total_rows > 0)) fail("get_corpus_stats: no live corpus totals");

  const search = await send("tools/call", { name: "search_company", arguments: { query: "UBER" } });
  const searchText = search.result?.content?.[0]?.text ?? "";
  if (search.result?.isError) fail("search_company returned a tool error");
  const searchJson = JSON.parse(searchText);
  const uber = (searchJson.matches ?? []).find((m) => m.ticker === "UBER");
  if (!uber || !(uber.records_held > 0)) fail("search_company: UBER not found in the live corpus");
  console.log(`search_company UBER (live, no key) — records_held: ${uber.records_held}, findings_held: ${uber.findings_held}`);

  const graph = await send("tools/call", { name: "entity_graph", arguments: { identifier: "UBER" } });
  const graphText = graph.result?.content?.[0]?.text ?? "";
  if (graph.result?.isError) fail("entity_graph returned a tool error");
  const graphJson = JSON.parse(graphText);
  if (!graphJson.success || !graphJson.found || graphJson.company?.company_key !== "UBER") {
    fail("entity_graph: UBER not resolved in the live graph");
  }
  if (!graphJson.proof_layer?.layer_b || !(graphJson.proof_layer.layer_b.findings_total >= 0)) {
    fail("entity_graph: UBER Layer B counts missing");
  }
  console.log(
    `entity_graph UBER (live, no key) — resolved_via: ${graphJson.resolved_via}, edges_count: ${graphJson.edges?.count}, layer_b findings_total: ${graphJson.proof_layer.layer_b.findings_total}`,
  );

  const missing = await send("tools/call", { name: "entity_graph", arguments: { identifier: "ZZZZNOTREAL" } });
  const missingText = missing.result?.content?.[0]?.text ?? "";
  if (missing.result?.isError) fail("entity_graph (unknown identifier) returned a tool error");
  const missingJson = JSON.parse(missingText);
  if (missingJson.found !== false || !Array.isArray(missingJson.closest_matches)) {
    fail("entity_graph: unknown identifier did not return found:false with closest_matches");
  }
  console.log("entity_graph unknown identifier — found: false with closest_matches, as expected");

  const timeline = await send("tools/call", {
    name: "commitment_timeline",
    arguments: { identifier: "1750", limit: 5 },
  });
  const timelineText = timeline.result?.content?.[0]?.text ?? "";
  if (timeline.result?.isError) fail("commitment_timeline returned a tool error");
  const timelineJson = JSON.parse(timelineText);
  if (!timelineJson.success || !timelineJson.found || !(timelineJson.total_count > 0) || timelineJson.steps?.length !== 5) {
    fail("commitment_timeline: CIK 1750 timeline missing or not capped at the requested limit");
  }
  if (!timelineJson.steps[0]?.first_filing?.accession || !timelineJson.steps[0]?.later_filing?.accession) {
    fail("commitment_timeline: first step lacks filing accession numbers");
  }
  console.log(
    `commitment_timeline CIK 1750 (live, no key) — total_count: ${timelineJson.total_count}, returned: ${timelineJson.returned}`,
  );

  const math = await send("tools/call", {
    name: "verify_math_claim",
    arguments: { operation: "sum", inputs: ["1200.50", "799.50"], claimed: "2000" },
  });
  const mathText = math.result?.content?.[0]?.text ?? "";
  if (math.result?.isError) fail("verify_math_claim returned a tool error");
  if (!mathText.includes('"status": "RECONCILED"')) fail("verify_math_claim: expected RECONCILED for 1200.50 + 799.50 = 2000");
  console.log("verify_math_claim (local) — RECONCILED for 1200.50 + 799.50 = 2000, as expected");

  console.log("stdio-check: ALL CHECKS PASSED");
  proc.kill();
  await once(proc, "exit").catch(() => {});
  process.exit(0);
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}
