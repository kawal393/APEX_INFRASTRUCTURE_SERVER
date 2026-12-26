#!/usr/bin/env node
/**
 * Apex Infrastructure MCP Server
 * The public, keyless door to the Apex Infrastructure filings corpus.
 *
 * 15 read-only tools: corpus totals, company search, findings search, a
 * company's findings, its latest filing, metric recomputation, period
 * comparison, source references, major findings, markets overview, seal
 * resolution, local claim verification, an entity graph lookup, a recorded
 * filing-value timeline, and the keyed API's own published capabilities
 * document.
 *
 * No API key is required for any tool. Corpus reads go to the same live
 * Supabase project the public website reads, through PostgREST with the
 * project's public publishable key (read-only by Row Level Security).
 * verify_math_claim computes locally with the apex-verify/1.1.0 exact-decimal
 * engine — the same engine the keyed API runs.
 *
 * The keyed doors stay keyed: the api-v1 actions (reconcile, verify, export,
 * seals, usage) require an Apex API key, and the hosted MCP edge function on
 * the Infrastructure project is gated by Supabase OAuth sign-in. This package
 * is the open door to the same corpus; get_api_capabilities returns the keyed
 * API's own contract for anyone who wants that door.
 *
 * Scope: this server publishes records — what a company reported, what the
 * arithmetic gives from the company's own published inputs, and the source
 * for each. We publish records, not verdicts. Nothing here is advice or an
 * audit opinion.
 */
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { readFileSync } from "node:fs";
import { registerTools } from "./tools.js";
// The version this server announces is the version it ships, read from the
// same package.json npm publishes.
const VERSION = readPackageVersion();
function readPackageVersion() {
    try {
        const pkgUrl = new URL("../package.json", import.meta.url);
        const pkg = JSON.parse(readFileSync(pkgUrl, "utf8"));
        if (typeof pkg.version === "string" && pkg.version.length > 0)
            return pkg.version;
        console.error("apex-infrastructure-mcp: package.json carries no version; announcing 0.0.0-unknown");
        return "0.0.0-unknown";
    }
    catch {
        console.error("apex-infrastructure-mcp: package.json could not be read; announcing 0.0.0-unknown");
        return "0.0.0-unknown";
    }
}
const server = new McpServer({
    name: "apex-infrastructure-mcp",
    version: VERSION,
});
registerTools(server);
// Start server
async function main() {
    const transport = new StdioServerTransport();
    await server.connect(transport);
    console.error(`Apex Infrastructure MCP Server running on stdio (corpus: public read)`);
}
main().catch((error) => {
    console.error("Fatal error:", error);
    process.exit(1);
});
