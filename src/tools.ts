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

import { createHash } from "node:crypto";
import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import {
  ROW_COLUMNS,
  corpusAll,
  corpusCount,
  corpusGet,
  corpusStats,
  mcpError,
  mcpResult,
  metricFamily,
  recomputeLocally,
  recordShape,
  rowsForTicker,
  sealBlock,
  sourceBlock,
  type CorpusRow,
} from "./corpus.js";
import { OPERATIONS, canonicalJson, verifyClaim } from "./claim-verify.js";

const API_V1_BASE = (
  process.env.APEX_API_V1_BASE || "https://bckoxhxwnuvyfgjmyrqa.supabase.co/functions/v1/api-v1"
).replace(/\/$/, "");

const readOnly = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: true,
} as const;

// ---------------------------------------------------------------------------
// Entity graph tables (graph_companies / graph_edges / graph_layer_b /
// graph_revised_summary / hunt_revisions) — read through the same PostgREST
// helpers and the same public key as every corpus read above. Layer A is the
// identity record the graph holds for a company; the edges are the recorded
// links from it; Layer B and the revision tables are counts and dated filing
// records. Each section is returned with the table it came from and the
// stamp that table carries. The graph states recorded positions, counts and
// filing records — what they mean is for the reader to decide.
// ---------------------------------------------------------------------------

interface GraphCompany {
  company_key: string;
  company_name: string | null;
  sector: string | null;
  sub_sector: string | null;
  cik: number | null;
  edgar_name: string | null;
  tickers: unknown;
  exchanges: unknown;
  sic: string | number | null;
  sic_description: string | null;
  state_or_country_description: string | null;
  fiscal_year_end: string | null;
  latest_form: string | null;
  latest_filed: string | null;
  latest_accession: string | null;
  facts_fetched_at: string | null;
  lei: string | null;
  legal_country: string | null;
  hq_country: string | null;
  direct_parent_lei: string | null;
  direct_parent_name: string | null;
  ultimate_parent_lei: string | null;
  ultimate_parent_name: string | null;
}

const GRAPH_COMPANY_COLUMNS =
  "company_key,company_name,sector,sub_sector,cik,edgar_name,tickers,exchanges,sic,sic_description,state_or_country_description,fiscal_year_end,latest_form,latest_filed,latest_accession,facts_fetched_at,lei,legal_country,hq_country,direct_parent_lei,direct_parent_name,ultimate_parent_lei,ultimate_parent_name";

interface GraphEdge {
  from_key: string;
  from_type: string | null;
  to_key: string;
  to_type: string | null;
  edge_type: string;
  source: string | null;
  edge_date: string | null;
  to_label: string | null;
}

interface GraphLayerB {
  company_key: string;
  discrepancies: number | null;
  notes: number | null;
  findings_total: number | null;
  corrections_count: number | null;
  last_corrected_at: string | null;
}

interface GraphRevisedSummary {
  cik: number;
  revision_count: number | null;
  last_revision_filed: string | null;
  sign_flips: number | null;
  amendment_count: number | null;
}

interface HuntRevision {
  cik: number;
  company: string | null;
  taxonomy: string | null;
  concept: string;
  unit: string | null;
  period_start: string | null;
  period_end: string | null;
  first_val: number | null;
  first_accn: string | null;
  first_filed: string | null;
  first_form: string | null;
  later_val: number | null;
  later_accn: string | null;
  later_filed: string | null;
  later_form: string | null;
  delta: number | null;
  delta_pct: number | null;
  sign_flip: boolean | null;
  amendment: boolean | null;
  class: string | null;
  n_distinct_values: number | null;
  n_filings: number | null;
}

const HUNT_REVISION_COLUMNS =
  "cik,company,taxonomy,concept,unit,period_start,period_end,first_val,first_accn,first_filed,first_form,later_val,later_accn,later_filed,later_form,delta,delta_pct,sign_flip,amendment,class,n_distinct_values,n_filings";

/**
 * Resolve a company identifier against graph_companies, in the order the
 * identifier kinds are documented: ticker / company_key first, then CIK
 * (digits only), then LEI, then the tickers column the table carries.
 * Returns which route matched, so the caller can state it.
 */
async function resolveGraphCompany(
  identifier: string,
): Promise<{ company: GraphCompany; resolved_via: string } | null> {
  const raw = identifier.trim();
  const upper = raw.toUpperCase();
  const byKey = (await corpusGet(
    `/graph_companies?select=${GRAPH_COMPANY_COLUMNS}&company_key=eq.${encodeURIComponent(upper)}&limit=1`,
  )) as GraphCompany[];
  if (byKey[0]) return { company: byKey[0], resolved_via: "company_key" };
  if (/^\d+$/.test(raw)) {
    const byCik = (await corpusGet(
      `/graph_companies?select=${GRAPH_COMPANY_COLUMNS}&cik=eq.${Number(raw)}&limit=1`,
    )) as GraphCompany[];
    if (byCik[0]) return { company: byCik[0], resolved_via: "cik" };
  }
  const byLei = (await corpusGet(
    `/graph_companies?select=${GRAPH_COMPANY_COLUMNS}&lei=eq.${encodeURIComponent(upper)}&limit=1`,
  )) as GraphCompany[];
  if (byLei[0]) return { company: byLei[0], resolved_via: "lei" };
  try {
    const byTickers = (await corpusGet(
      `/graph_companies?select=${GRAPH_COMPANY_COLUMNS}&tickers=ilike.%25${encodeURIComponent(upper)}%25&limit=1`,
    )) as GraphCompany[];
    if (byTickers[0]) return { company: byTickers[0], resolved_via: "tickers" };
  } catch {
    /* the tickers column is an enrichment route; the routes above stand */
  }
  return null;
}

/** Closest company_key / company_name matches the graph holds for a term. */
async function closestGraphMatches(identifier: string) {
  const term = identifier.trim().replace(/[%,]/g, " ");
  try {
    const rows = (await corpusGet(
      `/graph_companies?select=company_key,company_name,cik,lei,sector&or=(company_key.ilike.%25${encodeURIComponent(term)}%25,company_name.ilike.%25${encodeURIComponent(term)}%25)&limit=10`,
    )) as Array<Pick<GraphCompany, "company_key" | "company_name" | "cik" | "lei" | "sector">>;
    return rows.map((r) => ({
      company_key: r.company_key,
      company_name: r.company_name,
      cik: r.cik,
      lei: r.lei,
      sector: r.sector,
    }));
  } catch {
    return [];
  }
}

export function registerTools(server: McpServer): void {
  // -- get_corpus_stats -----------------------------------------------------
  server.registerTool(
    "get_corpus_stats",
    {
      title: "Apex Infrastructure corpus totals",
      description:
        "Return the live totals of the Apex Infrastructure corpus: sealed recomputed records held, findings published (split by severity: material, discrepancy, note), companies tracked, and the Bitcoin block the ledger's seals are anchored through. Read-only, no key. Output: JSON. A failure returns a tool error whose text is JSON: { success: false, error }.",
      annotations: readOnly,
      inputSchema: {},
    },
    async () => {
      try {
        const stats = (await corpusStats()) as Record<string, unknown>;
        return mcpResult({
          success: true,
          corpus: {
            total_rows: stats.total_rows,
            sealed_rows: stats.sealed_rows,
            total_findings: stats.total_findings,
            findings_by_severity: {
              material: stats.material,
              discrepancies: stats.discrepancies,
              notes: stats.notes,
            },
            tracked_companies: stats.tracked_companies,
            total_entities: stats.total_entities,
            sealed_through_bitcoin_block: stats.btc_block,
          },
          note: "Live totals from the corpus's own stats record — the same numbers the public website reads. Records are what they are: reported figures, recomputations and sources — not verdicts.",
        });
      } catch (error) {
        return mcpError(error);
      }
    },
  );

  // -- search_company -------------------------------------------------------
  server.registerTool(
    "search_company",
    {
      title: "Search the filings corpus by company",
      description:
        "Find a company in the Apex Infrastructure corpus — the public record of company filings whose arithmetic has been recomputed and sealed. Search by ticker or by company name; returns each match with its market, the number of recomputed records held for it, how many of those records carry findings, and the periods covered. Use it to discover what the corpus holds before calling get_company_findings, recompute_metric or compare_periods. Read-only, no key; returns only records that exist. Output: JSON with corpus totals and a matches array. A failure returns a tool error whose text is JSON: { success: false, error }.",
      annotations: readOnly,
      inputSchema: {
        query: z.string().min(1).describe("Ticker (e.g. UBER, BHP) or company name (e.g. Uber, Commonwealth Bank)"),
        limit: z.number().int().min(1).max(25).optional().describe("Maximum matches to return (default 10)"),
      },
    },
    async ({ query, limit }) => {
      try {
        const q = query.trim();
        const max = limit ?? 10;
        const stats = (await corpusStats()) as Record<string, unknown>;
        const tickers = new Map<string, { markets: Set<string>; name: string | null; sector: string | null }>();

        // Exact or partial ticker match in the corpus itself.
        const tickerRows = await corpusAll<{ ticker: string; market: string | null }>(
          `/reconciliation_rows?select=ticker,market&ticker=ilike.%25${encodeURIComponent(q)}%25`,
        );
        for (const r of tickerRows) {
          const entry = tickers.get(r.ticker) ?? { markets: new Set<string>(), name: null, sector: null };
          if (r.market) entry.markets.add(r.market);
          tickers.set(r.ticker, entry);
        }

        // Name match in the universe table the website reads (ASX names).
        const uniRows = await corpusAll<{ ticker: string; company_name: string; sector: string | null; market: string | null }>(
          `/asx_universe?select=ticker,company_name,sector,market&or=(company_name.ilike.%25${encodeURIComponent(q)}%25,ticker.ilike.%25${encodeURIComponent(q)}%25)`,
        );
        for (const r of uniRows) {
          const entry = tickers.get(r.ticker) ?? { markets: new Set<string>(), name: null, sector: null };
          entry.name = r.company_name;
          entry.sector = r.sector;
          if (r.market) entry.markets.add(r.market);
          tickers.set(r.ticker, entry);
        }

        const matches = [];
        for (const [ticker, info] of [...tickers.entries()].slice(0, max)) {
          const records = await corpusCount(`/reconciliation_rows?ticker=eq.${encodeURIComponent(ticker)}`);
          const findings = await corpusCount(
            `/reconciliation_rows?ticker=eq.${encodeURIComponent(ticker)}&finding_severity=neq.none`,
          );
          matches.push({
            ticker,
            company_name: info.name,
            sector: info.sector,
            markets: [...info.markets],
            records_held: records,
            findings_held: findings,
            in_corpus: records > 0,
          });
        }

        return mcpResult({
          success: true,
          query: q,
          corpus: {
            total_rows: stats.total_rows,
            tracked_companies: stats.tracked_companies,
            total_findings: stats.total_findings,
            sealed_through_bitcoin_block: stats.btc_block,
          },
          matches,
          note: "Company names are returned only where the corpus's universe table carries one; a null name means the corpus holds the company under its ticker. Records are what they are: reported figures, recomputations and sources — not verdicts.",
        });
      } catch (error) {
        return mcpError(error);
      }
    },
  );

  // -- search_findings ------------------------------------------------------
  server.registerTool(
    "search_findings",
    {
      title: "Search reconciliation findings",
      description:
        "Search published Apex Infrastructure findings across company filings by ticker, company name wording, metric or finding text. Optionally filter by severity (material, discrepancy, note). Each result is the full record: the figure the company reported, the recomputation from its own published inputs, the variance, the finding, its source and its seal. Read-only, no key. Output: JSON with count and rows. A failure returns a tool error whose text is JSON: { success: false, error }.",
      annotations: readOnly,
      inputSchema: {
        query: z.string().min(1).describe("Search text: ticker, company name, metric or finding wording."),
        severity: z.enum(["material", "discrepancy", "note"]).optional().describe("Optional severity filter."),
        limit: z.number().int().min(1).max(100).optional().describe("Maximum rows to return (default 20, max 100)."),
      },
    },
    async ({ query, severity, limit }) => {
      try {
        const take = Math.min(Math.max(limit ?? 20, 1), 100);
        const term = query.trim().replace(/[%,]/g, " ");
        const sev = severity ? `&finding_severity=eq.${severity}` : `&finding_severity=neq.none`;
        const rows = (await corpusGet(
          `/reconciliation_rows?select=${ROW_COLUMNS}&or=(ticker.ilike.%25${encodeURIComponent(term)}%25,metric.ilike.%25${encodeURIComponent(term)}%25,finding.ilike.%25${encodeURIComponent(term)}%25)${sev}&order=computed_at.desc&limit=${take}`,
        )) as CorpusRow[];
        return mcpResult({
          success: true,
          query,
          count: rows.length,
          rows: rows.map(recordShape),
          note: "Each row is a recomputation result over a company's own published figures, with its source. It is a record, not a verdict.",
        });
      } catch (error) {
        return mcpError(error);
      }
    },
  );

  // -- get_company_findings -------------------------------------------------
  server.registerTool(
    "get_company_findings",
    {
      title: "A company's findings from its own filings",
      description:
        "Return a company's findings from the Apex Infrastructure corpus: every record where the recomputation of the company's own published filing arithmetic produced a finding, at severity material, discrepancy or note. Each finding states the figure the company reported, the recomputation from its own published inputs, the variance, the source filing reference, and the record's seal (PSI receipt id and Bitcoin block) — the seal resolves with verify_seal in this server, and the receipt is checkable on the public record. This is how silent historical restatements and corrections surface: a later filing reporting a different figure for a period an earlier filing already reported. A finding is an arithmetic result, not an allegation. Read-only, no key. Output: JSON findings array. A failure returns a tool error whose text is JSON: { success: false, error }.",
      annotations: readOnly,
      inputSchema: {
        ticker: z.string().min(1).describe("Company ticker as held in the corpus (e.g. UBER, SNOW, BHP)"),
        severity: z
          .enum(["material", "discrepancy", "note"])
          .optional()
          .describe("Only findings at this severity (default: all findings)"),
        limit: z.number().int().min(1).max(200).optional().describe("Maximum findings to return (default 50)"),
      },
    },
    async ({ ticker, severity, limit }) => {
      try {
        const t = ticker.trim().toUpperCase();
        const sevFilter = severity ? `&finding_severity=eq.${severity}` : `&finding_severity=neq.none`;
        const rows = await corpusAll<CorpusRow>(
          `/reconciliation_rows?select=${ROW_COLUMNS}&ticker=eq.${encodeURIComponent(t)}${sevFilter}&order=computed_at.desc`,
        );
        const total = rows.length;
        const shown = rows.slice(0, limit ?? 50);
        const counts: Record<string, number> = {};
        for (const r of rows) counts[r.finding_severity || "none"] = (counts[r.finding_severity || "none"] || 0) + 1;
        return mcpResult({
          success: true,
          ticker: t,
          findings_total: total,
          findings_returned: shown.length,
          by_severity: counts,
          findings: shown.map(recordShape),
          note: "Each finding is a recomputation result over the company's own published figures, with its source. It is a record, not a verdict.",
        });
      } catch (error) {
        return mcpError(error);
      }
    },
  );

  // -- get_latest_filing ----------------------------------------------------
  server.registerTool(
    "get_latest_filing",
    {
      title: "Latest filing held for a company",
      description:
        "Return the most recent filing the Apex Infrastructure corpus holds for a company: the filing's accession number where the record carries one, its source reference, the period it covers, and every recomputed metric the corpus derived from that filing, each with its seal. Use it to see which filing a company's current records rest on before recomputing a metric or comparing periods. Read-only, no key; if the corpus holds nothing for the ticker, the result says so. Output: JSON. A failure returns a tool error whose text is JSON: { success: false, error }.",
      annotations: readOnly,
      inputSchema: {
        ticker: z.string().min(1).describe("Company ticker as held in the corpus (e.g. CVS, F, CBA)"),
      },
    },
    async ({ ticker }) => {
      try {
        const t = ticker.trim().toUpperCase();
        const rows = await rowsForTicker(t);
        if (rows.length === 0) {
          return mcpResult({
            success: true,
            ticker: t,
            found: false,
            message: "The corpus holds no records for this ticker.",
          });
        }
        const newest = rows[0];
        const group = newest.accession
          ? rows.filter((r) => r.accession === newest.accession)
          : rows.filter((r) => r.computed_at === newest.computed_at);
        return mcpResult({
          success: true,
          ticker: t,
          found: true,
          filing: {
            accession: newest.accession,
            period: newest.as_of,
            computed_at: newest.computed_at,
            source: sourceBlock(newest),
            metrics_from_this_filing: group.map((r) => ({
              record_id: r.id,
              metric: r.metric,
              reported: r.own_claim,
              recomputation: r.apex_recomputation,
              variance: r.variance,
              severity: r.finding_severity,
              seal: sealBlock(r),
            })),
          },
          records_held_for_company: rows.length,
          note: "The latest filing record in the corpus, by the time its recomputation was sealed. Older filings for this company remain in the corpus and are reachable through compare_periods and get_company_findings.",
        });
      } catch (error) {
        return mcpError(error);
      }
    },
  );

  // -- recompute_metric -----------------------------------------------------
  server.registerTool(
    "recompute_metric",
    {
      title: "Recompute one metric from a filing's own inputs",
      description:
        "Recompute one named metric for a company from the inputs its own filing published. Returns the figure the company reported, the corpus's sealed recomputation of it, and — for the metric families with a fixed formula (net profit margin, revenue growth, net income growth, revenue per dollar of earnings, the earnings-consistency margin path) — an independent local recomputation performed by this server from the recorded inputs, with the formula used and whether it matches the sealed value. This is the check that catches a printed figure that disagrees with the filing's own XBRL data or with the arithmetic of its own inputs. Where a record's inputs are not machine-readable, the result says so and returns the sealed recomputation as recorded — nothing is estimated. Read-only, no key. Output: JSON. A failure returns a tool error whose text is JSON: { success: false, error }.",
      annotations: readOnly,
      inputSchema: {
        ticker: z.string().min(1).describe("Company ticker as held in the corpus (e.g. F, UBER)"),
        metric: z
          .string()
          .min(1)
          .describe("Metric name or part of it, e.g. 'Net Profit Margin' or 'Revenue Growth FY2024 → FY2025'"),
      },
    },
    async ({ ticker, metric }) => {
      try {
        const t = ticker.trim().toUpperCase();
        const rows = await rowsForTicker(t);
        const needle = metric.trim().toLowerCase();
        const matched = rows.filter((r) => r.metric.toLowerCase().includes(needle));
        if (matched.length === 0) {
          return mcpResult({
            success: true,
            ticker: t,
            metric_query: metric,
            found: false,
            metrics_held_for_company: [...new Set(rows.map((r) => r.metric))],
            message: "No record for that metric. The metrics the corpus holds for this company are listed.",
          });
        }
        return mcpResult({
          success: true,
          ticker: t,
          metric_query: metric,
          found: true,
          results: matched.map((r) => ({
            ...recordShape(r),
            local_recomputation: recomputeLocally(r),
          })),
          note: "local_recomputation is this server's own arithmetic on the inputs the record carries, shown next to the sealed recomputation so the two can be compared. matches_sealed is null where the record's inputs are not machine-readable.",
        });
      } catch (error) {
        return mcpError(error);
      }
    },
  );

  // -- compare_periods ------------------------------------------------------
  server.registerTool(
    "compare_periods",
    {
      title: "Compare one metric across periods",
      description:
        "Place one metric for one company side by side across every period the corpus holds: for each period, the figure as reported, the recomputation, the variance, the record's status (including corrected records) and its source. This is the comparison that surfaces silent historical restatements — where a later filing reports a different figure for a period an earlier filing already reported — and where a printed statement figure and the filing's XBRL data disagree. Variants the corpus holds separately (as reported vs the Apex recomputation) are shown as separate rows for the same period, labelled. A difference is an arithmetic result, not an allegation. Read-only, no key. Output: JSON with one entry per period record, oldest first. A failure returns a tool error whose text is JSON: { success: false, error }.",
      annotations: readOnly,
      inputSchema: {
        ticker: z.string().min(1).describe("Company ticker as held in the corpus (e.g. CVS, UBER)"),
        metric: z
          .string()
          .min(1)
          .describe("Metric family, e.g. 'Net Profit Margin' or 'Total revenue' — the period is stripped before matching"),
      },
    },
    async ({ ticker, metric }) => {
      try {
        const t = ticker.trim().toUpperCase();
        const rows = await rowsForTicker(t);
        const queryFamily = metricFamily(metric).family;
        const matched = rows
          .map((r) => ({ row: r, fam: metricFamily(r.metric) }))
          .filter(({ fam }) => fam.family === queryFamily || fam.family.includes(queryFamily) || queryFamily.includes(fam.family))
          .sort((a, b) => (a.fam.period || "").localeCompare(b.fam.period || ""));
        if (matched.length === 0) {
          return mcpResult({
            success: true,
            ticker: t,
            metric_query: metric,
            found: false,
            metric_families_held: [...new Set(rows.map((r) => metricFamily(r.metric).family))],
            message: "The corpus holds no records in that metric family for this company. The families it does hold are listed.",
          });
        }
        return mcpResult({
          success: true,
          ticker: t,
          metric_family: queryFamily,
          found: true,
          periods: matched.map(({ row, fam }) => ({
            period: fam.period || row.as_of,
            variant: fam.variant,
            metric: row.metric,
            reported: row.own_claim,
            recomputation: row.apex_recomputation,
            variance: row.variance,
            severity: row.finding_severity,
            status: row.status,
            source: sourceBlock(row),
            seal: sealBlock(row),
          })),
          note: "Rows are the corpus's records for this metric across periods, as recorded. Where two rows share a period, they are distinct records (for example an as-reported figure and a recomputation) — compare their reported and recomputation fields, and follow each row's source to the filing itself.",
        });
      } catch (error) {
        return mcpError(error);
      }
    },
  );

  // -- get_source_reference -------------------------------------------------
  server.registerTool(
    "get_source_reference",
    {
      title: "Source reference behind a record",
      description:
        "Return the source reference behind a corpus record: the filing it came from (accession number where the record carries one), the page or statement inside the filing, the quoted figures, and the public links the corpus holds for checking it — plus the record's own seal, which resolves with verify_seal in this server. Give a record_id (returned by the other corpus tools), or a ticker and metric to resolve the record first. Every number in this corpus carries its source; this tool is how a reader walks from a number back to the filing it came from. Read-only, no key. Output: JSON. A failure returns a tool error whose text is JSON: { success: false, error }.",
      annotations: readOnly,
      inputSchema: {
        record_id: z.string().optional().describe("A corpus record id (UUID) as returned by the other corpus tools"),
        ticker: z.string().optional().describe("Company ticker — used with metric when record_id is not given"),
        metric: z.string().optional().describe("Metric name or part of it — used with ticker when record_id is not given"),
      },
    },
    async ({ record_id, ticker, metric }) => {
      try {
        let row: CorpusRow | undefined;
        if (record_id) {
          const rows = (await corpusGet(
            `/reconciliation_rows?select=${ROW_COLUMNS}&id=eq.${encodeURIComponent(record_id)}`,
          )) as CorpusRow[];
          row = rows[0];
        } else if (ticker) {
          const rows = await rowsForTicker(ticker.trim().toUpperCase());
          const needle = (metric || "").trim().toLowerCase();
          row = needle ? rows.find((r) => r.metric.toLowerCase().includes(needle)) : rows[0];
        } else {
          return mcpError(new Error("Provide a record_id, or a ticker (with an optional metric)."));
        }
        if (!row) {
          return mcpResult({
            success: true,
            found: false,
            message: "No corpus record matches that reference.",
          });
        }
        return mcpResult({
          success: true,
          found: true,
          record_id: row.id,
          ticker: row.ticker,
          market: row.market,
          metric: row.metric,
          period: row.as_of,
          reported: row.own_claim,
          recomputation: row.apex_recomputation,
          source: sourceBlock(row),
          seal: sealBlock(row),
        });
      } catch (error) {
        return mcpError(error);
      }
    },
  );

  // -- get_major_findings ---------------------------------------------------
  server.registerTool(
    "get_major_findings",
    {
      title: "Major findings — the largest recorded divergences",
      description:
        "Return the Apex Infrastructure corpus's major findings: published findings ranked by the divergence recorded in each finding, largest first — the same ranking the public website's findings pages use. Each entry is the full record (reported figure, recomputation, variance, finding, source, seal). The classified Major Findings presentation — the fifty largest figure revisions with the reason recorded in the later filing — lives at apex-infrastructure.com/findings/major. Read-only, no key. Output: JSON. A failure returns a tool error whose text is JSON: { success: false, error }.",
      annotations: readOnly,
      inputSchema: {
        limit: z.number().int().min(1).max(50).optional().describe("Maximum findings to return (default 20, max 50)."),
      },
    },
    async ({ limit }) => {
      try {
        const take = limit ?? 20;
        // Same method as the website's findings pages: pull the findings that
        // record a divergence, parse the points figure, rank descending.
        // Capped at 5,000 candidate rows, as the website caps its own pull.
        const candidates: CorpusRow[] = [];
        for (let page = 0; page < 5; page++) {
          const rows = (await corpusGet(
            `/reconciliation_rows?select=${ROW_COLUMNS}&finding=not.is.null&or=(finding.ilike.%25divergence%25,finding.ilike.%25point%20gap%25)&limit=1000&offset=${page * 1000}`,
          )) as CorpusRow[];
          candidates.push(...rows);
          if (rows.length < 1000) break;
        }
        const DIVERGENCE_RE = /([\d.]+)\s*(?:point|pt)s?\s*(?:divergence|gap)/i;
        const ranked = candidates
          .map((row) => {
            const m = (row.finding || "").match(DIVERGENCE_RE);
            return m ? { row, divergence_points: Number(m[1]) } : null;
          })
          .filter((x): x is { row: CorpusRow; divergence_points: number } => x !== null && Number.isFinite(x.divergence_points))
          .sort((a, b) => b.divergence_points - a.divergence_points)
          .slice(0, take);

        // Company names where the universe table carries them (ASX names).
        const names = new Map<string, string>();
        try {
          const uni = await corpusAll<{ ticker: string; company_name: string }>(
            `/asx_universe?select=ticker,company_name`,
          );
          for (const u of uni) names.set(u.ticker, u.company_name);
        } catch {
          /* names are an enrichment; the records stand without them */
        }

        return mcpResult({
          success: true,
          ranked_by: "divergence recorded in each finding, descending",
          candidates_examined: candidates.length,
          findings_returned: ranked.length,
          findings: ranked.map(({ row, divergence_points }) => ({
            divergence_points,
            company_name: names.get(row.ticker) ?? null,
            ...recordShape(row),
          })),
          note: "Ranked by the divergence each finding records, as the public findings pages rank them. Each entry is a recomputation result over a company's own published figures, with its source. It is a record, not a verdict.",
        });
      } catch (error) {
        return mcpError(error);
      }
    },
  );

  // -- get_markets_overview -------------------------------------------------
  server.registerTool(
    "get_markets_overview",
    {
      title: "Markets overview — corpus coverage by market",
      description:
        "Return the Apex Infrastructure corpus's coverage market by market: for each market (US, ASX, IN, UK, EU, JP and any other the corpus records), the sealed records held, the findings among them, and the distinct companies covered — plus the corpus totals. Computed live from the corpus on each call (the company counts are cached inside the server for a few minutes). Read-only, no key. Output: JSON. A failure returns a tool error whose text is JSON: { success: false, error }.",
      annotations: readOnly,
      inputSchema: {},
    },
    async () => {
      try {
        const stats = (await corpusStats()) as Record<string, unknown>;
        const companiesByMarket = await distinctCompaniesByMarket();
        const marketNames = new Set<string>([...companiesByMarket.keys()]);
        // Markets known from the corpus's own market field, in house order.
        for (const m of ["US", "ASX", "IN", "UK", "EU", "JP"]) marketNames.add(m);
        const markets = [];
        let accounted = 0;
        for (const market of marketNames) {
          const records = await corpusCount(`/reconciliation_rows?market=eq.${encodeURIComponent(market)}`);
          const findings = await corpusCount(
            `/reconciliation_rows?market=eq.${encodeURIComponent(market)}&finding_severity=neq.none`,
          );
          accounted += records;
          markets.push({
            market,
            records_held: records,
            findings_held: findings,
            companies_covered: companiesByMarket.get(market)?.size ?? 0,
          });
        }
        markets.sort((a, b) => b.records_held - a.records_held);
        const totalRows = typeof stats.total_rows === "number" ? stats.total_rows : null;
        return mcpResult({
          success: true,
          corpus: {
            total_rows: stats.total_rows,
            sealed_rows: stats.sealed_rows,
            total_findings: stats.total_findings,
            tracked_companies: stats.tracked_companies,
            sealed_through_bitcoin_block: stats.btc_block,
          },
          markets,
          records_without_market: totalRows !== null ? totalRows - accounted : null,
          note: "Coverage counted live from the corpus. A market row states what the corpus holds for that market — records, findings and companies — nothing more.",
        });
      } catch (error) {
        return mcpError(error);
      }
    },
  );

  // -- verify_seal ----------------------------------------------------------
  server.registerTool(
    "verify_seal",
    {
      title: "Resolve an Apex seal hash to its sealed record",
      description:
        "Look up a SHA-256 seal hash (full, or a leading portion of at least 8 hex characters) in the Apex Infrastructure ledger and return the sealed record it belongs to, with its Bitcoin anchor block, its APEX PSI receipt id and its Merkle placement as recorded. This resolves a seal to its record; the cryptographic check of the receipt itself is APEX PSI's public verification, which is free forever. Read-only, no key. Output: JSON with found true/false and the matching records. A failure returns a tool error whose text is JSON: { success: false, error }.",
      annotations: readOnly,
      inputSchema: {
        hash: z.string().min(8).describe("Full or leading portion (8+ hex characters) of the SHA-256 seal hash."),
      },
    },
    async ({ hash }) => {
      try {
        const digest = hash.trim().toLowerCase().replace(/[^a-f0-9]/g, "");
        if (digest.length < 8) {
          return mcpError(new Error("Provide at least 8 hex characters of the seal hash."));
        }
        const rows = (await corpusGet(
          `/reconciliation_rows?select=${ROW_COLUMNS}&pramaan_sha256=ilike.${digest}%25&limit=5`,
        )) as CorpusRow[];
        if (rows.length === 0) {
          return mcpResult({
            success: true,
            found: false,
            hash_prefix: digest,
            message: "No sealed record in the corpus carries a seal hash starting with that prefix.",
          });
        }
        return mcpResult({
          success: true,
          found: true,
          hash_prefix: digest,
          matches: rows.map(recordShape),
          note: "The seal resolves to the record above, as sealed. The record's APEX PSI receipt (seal.psi_receipt_id) is checkable on the public record; verification is free forever.",
        });
      } catch (error) {
        return mcpError(error);
      }
    },
  );

  // -- verify_math_claim ----------------------------------------------------
  server.registerTool(
    "verify_math_claim",
    {
      title: "Verify a numeric claim",
      description:
        "Recompute a claimed figure from its inputs with exact decimal arithmetic (BigInt — no binary floats) and return RECONCILED, VARIANCE, INDETERMINATE or UNSUPPORTED, plus reproducible SHA-256 hashes of the input and the result. Operations: compare, sum, difference, product, ratio (a ÷ b as a fraction), percent (a ÷ b × 100), percent_change ((b − a) ÷ a × 100). Runs locally in this server — the same apex-verify/1.1.0 engine the keyed API runs — so it needs no key and no network. Use it before acting on any figure you computed or extracted. Arithmetic agreement is not truth: RECONCILED means the numbers agree within tolerance, nothing more. Output: JSON. A malformed request returns a tool error whose text is JSON: { success: false, error }.",
      annotations: readOnly,
      inputSchema: {
        operation: z
          .enum(OPERATIONS as unknown as [string, ...string[]])
          .describe("compare, sum, difference, product, ratio, percent or percent_change."),
        inputs: z
          .array(z.string().trim().min(1).max(80))
          .min(1)
          .max(100)
          .describe('Input figures as decimal strings, e.g. ["1200.50", "799.50"].'),
        claimed: z.string().trim().min(1).max(80).describe("The figure being checked, as a decimal string, in the unit you declare."),
        units: z.array(z.string().max(16)).max(100).optional().describe("Optional unit per input. No conversion is ever performed."),
        unit: z.string().max(16).optional().describe("Optional unit label for the result."),
        tolerance: z
          .object({
            absolute: z.string().trim().min(1).max(80).optional().describe("Allowed absolute difference, default 0."),
            relative: z.string().trim().min(1).max(80).optional().describe("Allowed relative difference between 0 and 1."),
          })
          .optional(),
        rounding: z
          .object({
            decimals: z.number().int().min(0).max(20),
            mode: z.enum(["half_even", "half_up"]).optional(),
          })
          .optional()
          .describe("Round the recomputed figure before comparing."),
        label: z.string().max(200).optional().describe("Optional free-text label echoed back."),
      },
    },
    async (input) => {
      try {
        const outcome = verifyClaim(input);
        if (!outcome.ok) return mcpError(new Error(outcome.error));
        const result = outcome.result;
        const sha256Hex = (s: string) => createHash("sha256").update(s).digest("hex");
        const input_sha256 = sha256Hex(canonicalJson(input));
        const result_sha256 = sha256Hex(canonicalJson(result));
        const summary =
          result.status === "RECONCILED" || result.status === "VARIANCE"
            ? `${result.status}: claimed ${result.claimed}, recomputed ${result.computed}, difference ${result.difference}.`
            : `${result.status}: ${result.reason}`;
        return {
          content: [
            {
              type: "text" as const,
              text: `${summary}\nRECONCILED means the numbers agree within tolerance; it does not mean any figure is true.\n\n${JSON.stringify(
                { success: true, ...result, input_sha256, result_sha256 },
                null,
                2,
              )}`,
            },
          ],
        };
      } catch (error) {
        return mcpError(error);
      }
    },
  );

  // -- entity_graph ---------------------------------------------------------
  server.registerTool(
    "entity_graph",
    {
      title: "A company's position in the entity graph",
      description:
        "Return one company's position in the Apex Infrastructure entity graph: its Layer A identity record (company name, tickers, exchanges, SIC and SIC description, sector, countries, fiscal year end, the latest filing held with its form, filed date and accession, its LEI, and its direct and ultimate parent LEIs and names as recorded), the edges recorded from it in graph_edges (member-of, listed-on, sector-of, incorporated-in, operates-in, subsidiary-of, currency-of, filed — each with its source and edge date), and the counts the corpus holds for it (Layer B findings totals and corrections count, and the revision summary by CIK). Resolve the company by ticker / company_key, CIK or LEI. Every section carries the table it came from and the as-of or fetched-at stamp that table holds; a field the source record does not carry is returned null. If no company matches the identifier, the result says so plainly and lists the closest company_key matches the graph holds. Read-only, no key. Output: JSON. A failure returns a tool error whose text is JSON: { success: false, error }.",
      annotations: readOnly,
      inputSchema: {
        identifier: z
          .string()
          .min(1)
          .describe("Company identifier: ticker / company_key (e.g. UBER), CIK (e.g. 1543151), or LEI"),
      },
    },
    async ({ identifier }) => {
      try {
        const resolution = await resolveGraphCompany(identifier);
        if (!resolution) {
          return mcpResult({
            success: true,
            found: false,
            identifier: identifier.trim(),
            message:
              "No company in graph_companies matches that identifier as a ticker / company_key, a CIK or an LEI. The closest matches the graph holds are listed; call entity_graph again with one of those company_keys.",
            closest_matches: await closestGraphMatches(identifier),
            source: "graph_companies (Apex Infrastructure corpus)",
          });
        }
        const { company, resolved_via } = resolution;
        const unavailable: string[] = [];

        let edges: GraphEdge[] | null = null;
        let edgesError: string | null = null;
        try {
          edges = (await corpusGet(
            `/graph_edges?select=from_key,from_type,to_key,to_type,edge_type,source,edge_date,to_label&from_key=eq.${encodeURIComponent(company.company_key)}&limit=200`,
          )) as GraphEdge[];
        } catch (error) {
          edgesError = error instanceof Error ? error.message : String(error);
          unavailable.push("edges");
        }

        let layerB: GraphLayerB | null = null;
        try {
          const rows = (await corpusGet(
            `/graph_layer_b?select=company_key,discrepancies,notes,findings_total,corrections_count,last_corrected_at&company_key=eq.${encodeURIComponent(company.company_key)}&limit=1`,
          )) as GraphLayerB[];
          layerB = rows[0] ?? null;
        } catch {
          unavailable.push("layer_b");
        }

        let revised: GraphRevisedSummary | null = null;
        if (company.cik !== null && company.cik !== undefined) {
          try {
            const rows = (await corpusGet(
              `/graph_revised_summary?select=cik,revision_count,last_revision_filed,sign_flips,amendment_count&cik=eq.${company.cik}&limit=1`,
            )) as GraphRevisedSummary[];
            revised = rows[0] ?? null;
          } catch {
            unavailable.push("revised_summary");
          }
        }

        return mcpResult({
          success: true,
          found: true,
          identifier: identifier.trim(),
          resolved_via,
          company: {
            company_key: company.company_key,
            company_name: company.company_name,
            sector: company.sector,
            sub_sector: company.sub_sector,
            cik: company.cik,
            edgar_name: company.edgar_name,
            tickers: company.tickers,
            exchanges: company.exchanges,
            sic: company.sic,
            sic_description: company.sic_description,
            state_or_country_description: company.state_or_country_description,
            legal_country: company.legal_country,
            hq_country: company.hq_country,
            fiscal_year_end: company.fiscal_year_end,
            latest_filing: {
              form: company.latest_form,
              filed: company.latest_filed,
              accession: company.latest_accession,
            },
            lei: company.lei,
            direct_parent: { lei: company.direct_parent_lei, name: company.direct_parent_name },
            ultimate_parent: { lei: company.ultimate_parent_lei, name: company.ultimate_parent_name },
            source: "graph_companies (Apex Infrastructure corpus)",
            facts_fetched_at: company.facts_fetched_at,
          },
          edges: {
            source: "graph_edges (Apex Infrastructure corpus)",
            count: edges ? edges.length : null,
            rows: edges ?? [],
            ...(edgesError ? { read_error: edgesError } : {}),
          },
          proof_layer: {
            layer_b: layerB
              ? {
                  company_key: layerB.company_key,
                  discrepancies: layerB.discrepancies,
                  notes: layerB.notes,
                  findings_total: layerB.findings_total,
                  corrections_count: layerB.corrections_count,
                  last_corrected_at: layerB.last_corrected_at,
                  source: "graph_layer_b (Apex Infrastructure corpus)",
                  as_of: layerB.last_corrected_at,
                }
              : null,
            revised_summary: revised
              ? {
                  cik: revised.cik,
                  revision_count: revised.revision_count,
                  last_revision_filed: revised.last_revision_filed,
                  sign_flips: revised.sign_flips,
                  amendment_count: revised.amendment_count,
                  source: "graph_revised_summary (Apex Infrastructure corpus)",
                  as_of: revised.last_revision_filed,
                }
              : null,
          },
          ...(unavailable.length > 0 ? { sections_unavailable: unavailable } : {}),
          note: "Each section is returned as its graph table holds it, with its source table and the stamp that table carries. Null fields are fields the source record does not carry. The graph states recorded positions and counts, as recorded — what they mean is for the reader to decide.",
        });
      } catch (error) {
        return mcpError(error);
      }
    },
  );

  // -- commitment_timeline --------------------------------------------------
  server.registerTool(
    "commitment_timeline",
    {
      title: "A company's recorded filing-value timeline",
      description:
        "Return the recorded filing-value timeline for one company from hunt_revisions: for each concept and period, the value in the first filing the table holds for that period (with its form, filed date and accession number) and the value in a later filing for the same period (with its form, filed date and accession number), the delta and delta percent the table records, and the number of distinct values and filings the table holds for that period. Steps are ordered by period end, then by first filed date. Optionally filter by concept wording. Resolve the company by ticker / company_key, CIK or LEI. If no company matches the identifier, the result says so plainly and lists the closest company_key matches the graph holds. Read-only, no key. Output: JSON with total_count, the limit applied and a steps array. A failure returns a tool error whose text is JSON: { success: false, error }.",
      annotations: readOnly,
      inputSchema: {
        identifier: z
          .string()
          .min(1)
          .describe("Company identifier: ticker / company_key (e.g. UBER), CIK (e.g. 1543151), or LEI"),
        concept: z
          .string()
          .min(1)
          .optional()
          .describe("Optional concept / metric wording filter, matched against the recorded concept name (e.g. 'Revenue' or 'ContractWithCustomerLiability')"),
        limit: z.number().int().min(1).max(200).optional().describe("Maximum steps to return (default 50, max 200)"),
      },
    },
    async ({ identifier, concept, limit }) => {
      try {
        const take = Math.min(Math.max(limit ?? 50, 1), 200);
        const resolution = await resolveGraphCompany(identifier);
        if (!resolution) {
          return mcpResult({
            success: true,
            found: false,
            identifier: identifier.trim(),
            message:
              "No company in graph_companies matches that identifier as a ticker / company_key, a CIK or an LEI. The closest matches the graph holds are listed; call commitment_timeline again with one of those company_keys.",
            closest_matches: await closestGraphMatches(identifier),
            source: "graph_companies (Apex Infrastructure corpus)",
          });
        }
        const { company, resolved_via } = resolution;
        if (company.cik === null || company.cik === undefined) {
          return mcpResult({
            success: true,
            found: true,
            identifier: identifier.trim(),
            resolved_via,
            company: { company_key: company.company_key, company_name: company.company_name, cik: null },
            total_count: 0,
            returned: 0,
            steps: [],
            message:
              "The graph_companies record for this company carries no CIK, and hunt_revisions is keyed by CIK, so the table holds no timeline rows to return for it.",
            source: "hunt_revisions (Apex Infrastructure corpus)",
          });
        }
        const term = concept ? concept.trim().replace(/[%,]/g, " ") : null;
        const conceptFilter = term ? `&concept=ilike.%25${encodeURIComponent(term)}%25` : "";
        const rows = await corpusAll<HuntRevision>(
          `/hunt_revisions?select=${HUNT_REVISION_COLUMNS}&cik=eq.${company.cik}${conceptFilter}&order=period_end.asc,first_filed.asc`,
        );
        const shown = rows.slice(0, take);
        return mcpResult({
          success: true,
          found: true,
          identifier: identifier.trim(),
          resolved_via,
          company: { company_key: company.company_key, company_name: company.company_name, cik: company.cik },
          concept_filter: concept ?? null,
          total_count: rows.length,
          returned: shown.length,
          limit: take,
          steps: shown.map((r) => ({
            taxonomy: r.taxonomy,
            concept: r.concept,
            unit: r.unit,
            period_start: r.period_start,
            period_end: r.period_end,
            first_filing: { value: r.first_val, filed: r.first_filed, form: r.first_form, accession: r.first_accn },
            later_filing: { value: r.later_val, filed: r.later_filed, form: r.later_form, accession: r.later_accn },
            delta: r.delta,
            delta_pct: r.delta_pct,
            sign_flip: r.sign_flip,
            amendment: r.amendment,
            class: r.class,
            n_distinct_values: r.n_distinct_values,
            n_filings: r.n_filings,
          })),
          source: "hunt_revisions (Apex Infrastructure corpus)",
          note: "Each step pairs the first filing record the table holds for a period with a later filing record for the same period, exactly as hunt_revisions records them, with the delta the table records. The steps state dated filing records and their accession numbers; what a change between two filings means is for the reader to decide.",
        });
      } catch (error) {
        return mcpError(error);
      }
    },
  );

  // -- get_api_capabilities -------------------------------------------------
  server.registerTool(
    "get_api_capabilities",
    {
      title: "The keyed Apex API's published contract",
      description:
        "Return the Apex Infrastructure keyed API's own published capabilities document, fetched live from the API: its actions (reconcile, verify, export, seals, usage), what each costs in credits, the key format it accepts (x-apex-key header, apex_live_… / apex_v_…), and where a key is obtained — including the free key tier the document itself names. Those actions require a key and are NOT part of this server's free tools; this tool exists so an agent can discover the keyed door accurately, from the API's own words. Read-only, no key. Output: the capabilities JSON as the API publishes it. A failure returns a tool error whose text is JSON: { success: false, error }.",
      annotations: readOnly,
      inputSchema: {},
    },
    async () => {
      try {
        const response = await fetch(`${API_V1_BASE}?action=capabilities`);
        if (!response.ok) {
          throw new Error(`Capabilities read failed: ${response.status} ${response.statusText}`);
        }
        const capabilities = await response.json();
        return mcpResult({
          success: true,
          source: `${API_V1_BASE}?action=capabilities`,
          capabilities,
          note: "The keyed API's own contract, as it publishes it. This server's other fourteen tools are the free door and need no key; the actions in this document are the keyed door.",
        });
      } catch (error) {
        return mcpError(error);
      }
    },
  );
}

// ---------------------------------------------------------------------------
// Markets helper — distinct companies per market, cached for five minutes
// (the corpus holds ~18k rows; the ticker/market projection is small).
// ---------------------------------------------------------------------------

let companiesCache: { at: number; byMarket: Map<string, Set<string>> } | null = null;

async function distinctCompaniesByMarket(): Promise<Map<string, Set<string>>> {
  if (companiesCache && Date.now() - companiesCache.at < 5 * 60 * 1000) {
    return companiesCache.byMarket;
  }
  const rows = await corpusAll<{ ticker: string; market: string | null }>(
    `/reconciliation_rows?select=ticker,market`,
  );
  const byMarket = new Map<string, Set<string>>();
  for (const r of rows) {
    if (!r.market) continue;
    const set = byMarket.get(r.market) ?? new Set<string>();
    set.add(r.ticker);
    byMarket.set(r.market, set);
  }
  companiesCache = { at: Date.now(), byMarket };
  return byMarket;
}
