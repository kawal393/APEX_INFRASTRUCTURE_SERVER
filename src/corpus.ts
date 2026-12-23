/**
 * Apex Infrastructure corpus client — the public data layer of the
 * apex-infrastructure-mcp server.
 *
 * Every read in this file goes to the same live Supabase project
 * (bckoxhxwnuvyfgjmyrqa) the public website reads, through PostgREST with
 * the project's PUBLIC publishable (anon) key. That key is a public
 * credential by design — the website inlines it into every visitor's
 * browser bundle, and Row Level Security makes it read-only. It is NOT the
 * service_role key, and nothing in this file can write to the corpus.
 * Override with APEX_CORPUS_URL / APEX_CORPUS_ANON_KEY when self-hosting.
 *
 * Doctrine carried by every tool built on this file:
 *  - Records, not verdicts. A row states what a company reported, what the
 *    arithmetic gives from the company's own published inputs, and the
 *    source for each. What a difference means is for the reader, their
 *    analyst or their counsel to decide.
 *  - Nothing here is invented. Every value returned is a value the corpus
 *    holds, or arithmetic this file performs on values the corpus holds,
 *    labelled as such. Where a record's inputs are not machine-readable,
 *    the local recomputation says so instead of guessing.
 */

// ---------------------------------------------------------------------------

const CORPUS_BASE = (
  process.env.APEX_CORPUS_URL || "https://bckoxhxwnuvyfgjmyrqa.supabase.co"
).replace(/\/$/, "");
const CORPUS_REST = `${CORPUS_BASE}/rest/v1`;

// The corpus project's public publishable key. Public by design: it ships in
// the website's browser bundle and Row Level Security limits it to reads of
// public tables. It grants no write access and is not the service_role key.
const CORPUS_KEY =
  process.env.APEX_CORPUS_ANON_KEY ||
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImJja294aHh3bnV2eWZnam15cnFhIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzAyOTE5MzYsImV4cCI6MjA4NTg2NzkzNn0.X_qotFbXxxgGrL2LDrpfkKM1v9rgb5x24_3CkjC_C2Q";

const PAGE = 1000; // PostgREST answers at most 1,000 rows per request.
const MAX_PAGES = 100; // Safety stop: 100,000 rows per query, far above any real one.

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

export function mcpResult(result: unknown) {
  return { content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }] };
}

export function mcpError(error: unknown) {
  return {
    content: [
      {
        type: "text" as const,
        text: JSON.stringify(
          { success: false, error: error instanceof Error ? error.message : String(error) },
          null,
          2,
        ),
      },
    ],
    isError: true,
  };
}

export async function corpusGet(path: string): Promise<unknown> {
  const response = await fetch(`${CORPUS_REST}${path}`, {
    headers: { apikey: CORPUS_KEY, Authorization: `Bearer ${CORPUS_KEY}` },
  });
  if (!response.ok) {
    let detail = "";
    try {
      detail = (await response.text()).slice(0, 300);
    } catch {
      /* ignore */
    }
    throw new Error(`Corpus read failed: ${response.status} ${response.statusText}${detail ? ` — ${detail}` : ""}`);
  }
  return response.json();
}

/** Fetch every row a query matches, paging past the 1,000-row PostgREST cap. */
export async function corpusAll<T>(path: string): Promise<T[]> {
  const sep = path.includes("?") ? "&" : "?";
  const out: T[] = [];
  for (let page = 0; page < MAX_PAGES; page++) {
    const rows = (await corpusGet(`${path}${sep}limit=${PAGE}&offset=${page * PAGE}`)) as T[];
    out.push(...rows);
    if (rows.length < PAGE) break;
  }
  return out;
}

/** Exact row count for a query, from PostgREST's content-range header. */
export async function corpusCount(path: string): Promise<number> {
  const sep = path.includes("?") ? "&" : "?";
  const response = await fetch(`${CORPUS_REST}${path}${sep}select=id&limit=1`, {
    headers: {
      apikey: CORPUS_KEY,
      Authorization: `Bearer ${CORPUS_KEY}`,
      Prefer: "count=exact",
    },
  });
  if (!response.ok) throw new Error(`Corpus count failed: ${response.status} ${response.statusText}`);
  const range = response.headers.get("content-range") || "";
  const total = Number(range.split("/")[1]);
  return Number.isFinite(total) ? total : 0;
}

// ---------------------------------------------------------------------------
// Corpus row shape and projections
// ---------------------------------------------------------------------------

export interface CorpusRow {
  id: string;
  ticker: string;
  market: string | null;
  metric: string;
  own_claim: string | null;
  apex_recomputation: string | null;
  variance: string | null;
  finding: string | null;
  finding_severity: string | null;
  as_of: string | null;
  status: string | null;
  computed_at: string | null;
  citation_page: string | null;
  citation_quote: string | null;
  source_quote: string | null;
  source_url: string | null;
  verify_url: string | null;
  verify_label: string | null;
  accession: string | null;
  period_start: string | null;
  period_end: string | null;
  worker_a_source_url: string | null;
  worker_b_source_url: string | null;
  pramaan_sha256: string | null;
  pramaan_btc_block: number | null;
  pramaan_sealed_at: string | null;
  pramaan_issuer: string | null;
  psi_receipt_id: string | null;
  psi_merkle_leaf: string | null;
  psi_merkle_root: string | null;
  psi_notarized_at: string | null;
}

export const ROW_COLUMNS =
  "id,ticker,market,metric,own_claim,apex_recomputation,variance,finding,finding_severity,as_of,status,computed_at,citation_page,citation_quote,source_quote,source_url,verify_url,verify_label,accession,period_start,period_end,worker_a_source_url,worker_b_source_url,pramaan_sha256,pramaan_btc_block,pramaan_sealed_at,pramaan_issuer,psi_receipt_id,psi_merkle_leaf,psi_merkle_root,psi_notarized_at";

export function sourceBlock(row: CorpusRow) {
  return {
    source_url: row.source_url,
    citation_page: row.citation_page,
    citation_quote: row.citation_quote,
    source_quote: row.source_quote,
    accession: row.accession,
    verify_url: row.verify_url,
    verify_label: row.verify_label,
    worker_a_source_url: row.worker_a_source_url,
    worker_b_source_url: row.worker_b_source_url,
  };
}

export function sealBlock(row: CorpusRow) {
  return {
    psi_receipt_id: row.psi_receipt_id,
    pramaan_sha256: row.pramaan_sha256,
    psi_merkle_leaf: row.psi_merkle_leaf,
    psi_merkle_root: row.psi_merkle_root,
    pramaan_btc_block: row.pramaan_btc_block,
    pramaan_sealed_at: row.pramaan_sealed_at,
    psi_notarized_at: row.psi_notarized_at,
    pramaan_issuer: row.pramaan_issuer,
    note: "This record's seal hash resolves to this record with the verify_seal tool in this server. The record's APEX PSI receipt is checkable on the public record; verification is free forever.",
  };
}

/** The public shape of one corpus record: reported, recomputed, sourced, sealed. */
export function recordShape(row: CorpusRow) {
  return {
    record_id: row.id,
    ticker: row.ticker,
    market: row.market,
    metric: row.metric,
    period: row.as_of,
    period_start: row.period_start,
    period_end: row.period_end,
    reported: row.own_claim,
    recomputation: row.apex_recomputation,
    variance: row.variance,
    finding: row.finding,
    severity: row.finding_severity,
    status: row.status,
    computed_at: row.computed_at,
    source: sourceBlock(row),
    seal: sealBlock(row),
  };
}

export async function corpusStats() {
  const rows = (await corpusGet("/apex_stats?select=*")) as Array<Record<string, unknown>>;
  return rows[0] || {};
}

export async function rowsForTicker(ticker: string): Promise<CorpusRow[]> {
  return corpusAll<CorpusRow>(
    `/reconciliation_rows?select=${ROW_COLUMNS}&ticker=eq.${encodeURIComponent(ticker)}&order=computed_at.desc`,
  );

}

// ---------------------------------------------------------------------------
// The recomputation engine
//
// The corpus's structured records carry their inputs in own_claim in labelled
// form ("FY2024 revenue 184992000000; FY2024 net income 5894000000"). For the
// metric families whose formula is fixed, this engine re-derives the result
// from those recorded inputs and compares it with the sealed recomputation
// the corpus holds. Where the inputs are prose, or the family has no fixed
// formula, it reports that plainly instead of inventing a check.
// ---------------------------------------------------------------------------

interface Figure {
  kind: "revenue" | "net_income";
  year: number | null;
  value: number;
}

const NUMBER_RE = /-?[\d]{1,3}(?:,\d{3})+(?:\.\d+)?|-?\d+(?:\.\d+)?/g;

function firstNumber(text: string): number | null {
  const cleaned = text.replace(/\(?FY\s?\d{4}\)?/gi, " ");
  const m = cleaned.match(NUMBER_RE);
  if (!m) return null;
  const n = Number(m[0].replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
}

function parseFigures(ownClaim: string): Figure[] {
  const figures: Figure[] = [];
  const segments = ownClaim.split(";");
  for (const seg of segments) {
    const yearMatch = seg.match(/FY\s?(\d{4})/i);
    const year = yearMatch ? Number(yearMatch[1]) : null;
    const hasNI = /net income/i.test(seg);
    const hasRev = /revenue/i.test(seg);
    if (hasNI && hasRev) {
      // One segment carrying both ("Net income ₹1,400 cr on revenue ₹11,939 cr").
      const ni = seg.match(/net income[^0-9-]*/i);
      const rev = seg.match(/revenue[^0-9-]*/i);
      if (ni && rev) {
        const niVal = firstNumber(seg.slice((ni.index ?? 0) + ni[0].length));
        const revVal = firstNumber(seg.slice((rev.index ?? 0) + rev[0].length));
        if (niVal !== null) figures.push({ kind: "net_income", year, value: niVal });
        if (revVal !== null) figures.push({ kind: "revenue", year, value: revVal });
      }
      continue;
    }
    if (hasNI || hasRev) {
      const value = firstNumber(seg);
      if (value !== null) {
        figures.push({ kind: hasNI ? "net_income" : "revenue", year, value });
      }
    }
  }
  return figures;
}

function percentsIn(text: string | null): number[] {
  if (!text) return [];
  const out: number[] = [];
  const re = /(-?\d+(?:\.\d+)?)\s*%/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text)) !== null) out.push(Number(m[1]));
  return out;
}

function metricYears(metric: string): number[] {
  const years: number[] = [];
  const re = /FY\s?(\d{4})/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(metric)) !== null) years.push(Number(m[1]));
  return years;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export interface LocalRecompute {
  family: string;
  formula: string | null;
  local_value: number | null;
  local_unit: "%" | "ratio" | null;
  local_path: number[] | null;
  sealed_value: number | null;
  sealed_path: number[] | null;
  matches_sealed: boolean | null;
  note: string;
}

const NO_CHECK: Omit<LocalRecompute, "family"> = {
  formula: null,
  local_value: null,
  local_unit: null,
  local_path: null,
  sealed_value: null,
  sealed_path: null,
  matches_sealed: null,
  note: "No local recomputation: this record's inputs are not held in machine-readable form, or its metric has no single fixed formula. The sealed recomputation is returned as recorded.",
};

export function recomputeLocally(row: CorpusRow): LocalRecompute {
  const metric = row.metric || "";
  const figures = row.own_claim ? parseFigures(row.own_claim) : [];
  const years = metricYears(metric);
  const sealedPercents = percentsIn(row.apex_recomputation);
  const fig = (kind: Figure["kind"], year: number | null) =>
    figures.find((f) => f.kind === kind && (year === null || f.year === year || f.year === null));

  // Revenue per dollar of earnings — revenue / net income, a ratio.
  if (/revenue per dollar of earnings/i.test(metric)) {
    const year = years[0] ?? null;
    const rev = fig("revenue", year);
    const ni = fig("net_income", year);
    const sealedMatch = row.apex_recomputation?.match(/(-?\d+(?:\.\d+)?)\s+revenue dollars/i);
    const sealed = sealedMatch ? Number(sealedMatch[1]) : null;
    if (rev && ni && ni.value !== 0) {
      const local = round2(rev.value / ni.value);
      return {
        family: "revenue_per_dollar_of_earnings",
        formula: "revenue / net income",
        local_value: local,
        local_unit: "ratio",
        local_path: null,
        sealed_value: sealed,
        sealed_path: null,
        matches_sealed: sealed === null ? null : Math.abs(local - sealed) <= 0.02,
        note: "Recomputed locally from the inputs this record itself carries.",
      };
    }
    return { family: "revenue_per_dollar_of_earnings", ...NO_CHECK, sealed_value: sealed };
  }

  // Three-year earnings consistency — the net margin path across three years.
  if (/earnings consistency/i.test(metric)) {
    const path: number[] = [];
    const pathYears = [...new Set(figures.map((f) => f.year).filter((y): y is number => y !== null))].sort();
    for (const y of pathYears) {
      const rev = fig("revenue", y);
      const ni = fig("net_income", y);
      if (rev && ni && rev.value !== 0) path.push(round2((ni.value / rev.value) * 100));
    }
    const sealedPath = sealedPercents.length >= 2 ? sealedPercents : null;
    if (path.length >= 2 && sealedPath) {
      const matches =
        path.length === sealedPath.length &&
        path.every((v, i) => Math.abs(v - sealedPath[i]) <= 0.06);
      return {
        family: "earnings_consistency_margin_path",
        formula: "net income / revenue x 100, per year",
        local_value: null,
        local_unit: "%",
        local_path: path,
        sealed_value: null,
        sealed_path: sealedPath,
        matches_sealed: matches,
        note: "Margin path recomputed locally from the inputs this record itself carries, year by year.",
      };
    }
    return { family: "earnings_consistency_margin_path", ...NO_CHECK, sealed_path: sealedPath };
  }

  // Growth families — (later - earlier) / earlier x 100.
  const growthKind: Figure["kind"] | null = /revenue growth/i.test(metric)
    ? "revenue"
    : /net income growth/i.test(metric)
      ? "net_income"
      : null;
  if (growthKind) {
    const kindFigures = figures
      .filter((f) => f.kind === growthKind && f.year !== null)
      .sort((a, b) => (a.year ?? 0) - (b.year ?? 0));
    const sealed = sealedPercents.length ? sealedPercents[sealedPercents.length - 1] : null;
    if (kindFigures.length >= 2) {
      const earlier = kindFigures[0];
      const later = kindFigures[kindFigures.length - 1];
      if (earlier.value !== 0) {
        const local = round2(((later.value - earlier.value) / Math.abs(earlier.value)) * 100);
        return {
          family: growthKind === "revenue" ? "revenue_growth" : "net_income_growth",
          formula: `(${growthKind.replace("_", " ")} FY${later.year} - FY${earlier.year}) / FY${earlier.year} x 100`,
          local_value: local,
          local_unit: "%",
          local_path: null,
          sealed_value: sealed,
          sealed_path: null,
          matches_sealed: sealed === null ? null : Math.abs(local - sealed) <= 0.06,
          note: "Recomputed locally from the inputs this record itself carries.",
        };
      }
    }
    return { family: growthKind === "revenue" ? "revenue_growth" : "net_income_growth", ...NO_CHECK, sealed_value: sealed };
  }

  // Net profit margin — net income / revenue x 100 for one period.
  if (/net profit margin|net margin/i.test(metric)) {
    const year = years[0] ?? null;
    const rev = fig("revenue", year);
    const ni = fig("net_income", year);
    const sealed = sealedPercents.length ? sealedPercents[sealedPercents.length - 1] : null;
    if (rev && ni && rev.value !== 0) {
      const local = round2((ni.value / rev.value) * 100);
      return {
        family: "net_profit_margin",
        formula: "net income / revenue x 100",
        local_value: local,
        local_unit: "%",
        local_path: null,
        sealed_value: sealed,
        sealed_path: null,
        matches_sealed: sealed === null ? null : Math.abs(local - sealed) <= 0.06,
        note: "Recomputed locally from the inputs this record itself carries.",
      };
    }
    return { family: "net_profit_margin", ...NO_CHECK, sealed_value: sealed };
  }

  return { family: "recorded_only", ...NO_CHECK };
}

/** Metric family key: the metric name with its period and variant stripped. */
export function metricFamily(metric: string): { family: string; period: string | null; variant: string | null } {
  const years = metricYears(metric);
  let variant: string | null = null;
  const vm = metric.match(/—\s*(as reported|apex recomputation)\s*$/i);
  if (vm) variant = vm[1].toLowerCase();
  let family = metric
    .replace(/\(?FY\s?\d{4}\)?/gi, " ")
    .replace(/FY\s?\d{4}\s*(?:→|->|–|-)\s*FY?\s?\d{4}/gi, " ")
    .replace(/\([^)]*\)/g, " ")
    .replace(/—\s*(as reported|apex recomputation)\s*$/i, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
  if (!family) family = metric.toLowerCase();
  const period =
    years.length === 0 ? null : years.length === 1 ? `FY${years[0]}` : `FY${years[0]}-FY${years[years.length - 1]}`;
  return { family, period, variant };
}
