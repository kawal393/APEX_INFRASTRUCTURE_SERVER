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
export declare function mcpResult(result: unknown): {
    content: {
        type: "text";
        text: string;
    }[];
};
export declare function mcpError(error: unknown): {
    content: {
        type: "text";
        text: string;
    }[];
    isError: boolean;
};
export declare function corpusGet(path: string): Promise<unknown>;
/** Fetch every row a query matches, paging past the 1,000-row PostgREST cap. */
export declare function corpusAll<T>(path: string): Promise<T[]>;
/** Exact row count for a query, from PostgREST's content-range header. */
export declare function corpusCount(path: string): Promise<number>;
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
export declare const ROW_COLUMNS = "id,ticker,market,metric,own_claim,apex_recomputation,variance,finding,finding_severity,as_of,status,computed_at,citation_page,citation_quote,source_quote,source_url,verify_url,verify_label,accession,period_start,period_end,worker_a_source_url,worker_b_source_url,pramaan_sha256,pramaan_btc_block,pramaan_sealed_at,pramaan_issuer,psi_receipt_id,psi_merkle_leaf,psi_merkle_root,psi_notarized_at";
export declare function sourceBlock(row: CorpusRow): {
    source_url: string | null;
    citation_page: string | null;
    citation_quote: string | null;
    source_quote: string | null;
    accession: string | null;
    verify_url: string | null;
    verify_label: string | null;
    worker_a_source_url: string | null;
    worker_b_source_url: string | null;
};
export declare function sealBlock(row: CorpusRow): {
    psi_receipt_id: string | null;
    pramaan_sha256: string | null;
    psi_merkle_leaf: string | null;
    psi_merkle_root: string | null;
    pramaan_btc_block: number | null;
    pramaan_sealed_at: string | null;
    psi_notarized_at: string | null;
    pramaan_issuer: string | null;
    note: string;
};
/** The public shape of one corpus record: reported, recomputed, sourced, sealed. */
export declare function recordShape(row: CorpusRow): {
    record_id: string;
    ticker: string;
    market: string | null;
    metric: string;
    period: string | null;
    period_start: string | null;
    period_end: string | null;
    reported: string | null;
    recomputation: string | null;
    variance: string | null;
    finding: string | null;
    severity: string | null;
    status: string | null;
    computed_at: string | null;
    source: {
        source_url: string | null;
        citation_page: string | null;
        citation_quote: string | null;
        source_quote: string | null;
        accession: string | null;
        verify_url: string | null;
        verify_label: string | null;
        worker_a_source_url: string | null;
        worker_b_source_url: string | null;
    };
    seal: {
        psi_receipt_id: string | null;
        pramaan_sha256: string | null;
        psi_merkle_leaf: string | null;
        psi_merkle_root: string | null;
        pramaan_btc_block: number | null;
        pramaan_sealed_at: string | null;
        psi_notarized_at: string | null;
        pramaan_issuer: string | null;
        note: string;
    };
};
export declare function corpusStats(): Promise<Record<string, unknown>>;
export declare function rowsForTicker(ticker: string): Promise<CorpusRow[]>;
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
export declare function recomputeLocally(row: CorpusRow): LocalRecompute;
/** Metric family key: the metric name with its period and variant stripped. */
export declare function metricFamily(metric: string): {
    family: string;
    period: string | null;
    variant: string | null;
};
