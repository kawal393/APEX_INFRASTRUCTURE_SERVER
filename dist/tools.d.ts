/**
 * Apex Infrastructure MCP tools — the open door.
 *
 * Fifteen read-only tools over the public Apex Infrastructure corpus, its
 * entity graph tables and the house arithmetic engine. Every tool works
 * with NO API key: the corpus reads use the public publishable key the
 * website itself ships (see src/corpus.ts), the capabilities read is the
 * keyed API's own public contract document, and verify_math_claim computes
 * locally.
 *
 * The keyed doors stay keyed, and this file does not pretend otherwise:
 *  - the api-v1 actions reconcile / verify / export / seals / usage require
 *    an Apex API key (apex_live_… / apex_v_…) — get_api_capabilities returns
 *    that API's own published contract, key and all;
 *  - the hosted MCP edge function on the Infrastructure project is gated by
 *    Supabase OAuth sign-in and serves signed-in sessions.
 * This package is the public stdio door to the same corpus.
 *
 * Records, not verdicts: a tool returns what a company reported, what the
 * arithmetic gives from the company's own published inputs, and the source
 * for each. What a difference means is for the reader to decide.
 */
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
export declare function registerTools(server: McpServer): void;
