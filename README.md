# Apex Infrastructure MCP server

Machine-readable setup for agents and directory scrapers: [llms-install.md](https://github.com/kawal393/apex_infrastructure_server/blob/main/llms-install.md).

The public, keyless door to the **Apex Infrastructure** filings-recomputation corpus: a public ledger of company filings whose arithmetic has been recomputed from the companies' own published inputs and sealed — the figure a company reported, our recomputation, the variance, the citation and the seal, in JSON.

**No API key is required for any tool in this server.** One config line gives any MCP-capable agent (Claude, Cursor, Qoder, Cline, Windsurf, and the rest) fifteen read-only tools over the live corpus. Corpus totals at build time — 18,047 sealed records, 8,929 findings, 4,717 companies — are stated as the corpus's own stats record states them; call `get_corpus_stats` for the live numbers.

We publish records, not verdicts. A record states what a company reported, what the arithmetic gives from the company's own published inputs, and the source for each. A difference between two numbers is an arithmetic result — not an allegation, not an audit opinion, and not financial advice.

## Who searches for this server — and what each of them finds

**External auditors and audit committees** — checking a client's reported figures against an independent recomputation before signing, or reviewing a prior-period figure that changed between filings. Start with `search_company`, then `compare_periods` for the metric that moved and `get_source_reference` for the filing behind each number. Search phrases this answers: *independent recomputation of reported figures, prior-period restatement check, silent revision in comparative columns, filing arithmetic verification.*

**Litigation and dispute firms** — building or testing a disclosure case: what did the company report in the first filing, what does the same period show in the later filing, and where exactly is each figure printed? `get_company_findings` returns reported figure, recomputation, variance, source and seal in one record; `get_source_reference` walks the number back to its accession, page and statement. Search phrases this answers: *evidence of changed financial figures, restatement evidence for litigation, source citation for a reported number, exhibit-ready filing record.*

**Forensic accountants** — screening a book or a target for figures whose own inputs do not reproduce them. `search_findings` filters by metric and severity; `recompute_metric` reruns one metric from the filing's own inputs; `verify_math_claim` checks any claimed figure with exact decimal arithmetic, locally. Search phrases this answers: *forensic accounting data source, figures that do not recompute, earnings consistency check, variance between reported and recomputed.*

**Short sellers, activist investors and short-biased researchers** — looking for the largest recorded divergences first. `get_major_findings` ranks findings by the divergence each records; the classified presentation of the fifty largest figure revisions lives at apex-infrastructure.com/findings/major. Search phrases this answers: *largest restatements, companies that revised revenue or profit, major findings ranked by divergence, short thesis data.*

**Regulators, enforcement staff and market supervisors** — triaging which filings deserve a closer read. The corpus covers US, ASX, IN, UK, EU and JP markets (`get_markets_overview`), and every record carries its source filing and a cryptographic seal anchored in Bitcoin, so a record pulled today can be shown unchanged later. Search phrases this answers: *cross-market filing surveillance, restatement screening across markets, sealed evidence record with timestamp.*

**Financial journalists** — verifying a company's number before publishing, or finding the story in a revision nobody announced. `get_latest_filing` returns the newest filing held with every metric recomputed; `compare_periods` shows the same metric across every period held — the comparison that surfaces silent restatements. Search phrases this answers: *verify a company's reported figure, unannounced revision, what changed between filings, fact-check a financial claim.*

**Compliance, risk and internal audit teams** — counterparty and portfolio screening against published records rather than summaries. `search_company` reports what the corpus holds for a ticker — records, findings, periods — and says so plainly when it holds nothing. Search phrases this answers: *counterparty filing check, portfolio company restatement history, due diligence data for listed companies.*

**Lenders, insurers and credit analysts** — testing whether a borrower's reported trend survives recomputation from its own filings. `compare_periods` and `recompute_metric` work from the filing's own published inputs, not from third-party estimates. Search phrases this answers: *borrower financial verification, credit due diligence from primary filings, recomputed growth and margin figures.*

**AI agents doing research or due diligence on behalf of any of the above** — this server is the machine-readable form of the same corpus the public website reads: fifteen read-only tools, no key, no account, no rate-card conversation. Install it, call `get_corpus_stats` first, and cite records by their seal.

## Install

Add to your MCP client config:

```json
{
  "mcpServers": {
    "apex-infrastructure": {
      "command": "npx",
      "args": ["-y", "apex-infrastructure-mcp"]
    }
  }
}
```

Or locally: `npm install apex-infrastructure-mcp`.

Requirements: Node.js ≥ 18. No environment variables are required; the optional overrides are listed under Configuration.

## Tools

| Tool | What it does |
| --- | --- |
| `get_corpus_stats` | Live corpus totals: sealed records, findings by severity, companies tracked, Bitcoin block the seals are anchored through. |
| `search_company` | Find a company by ticker or name; returns its markets, records held, findings held, periods covered. |
| `search_findings` | Search published findings by ticker, metric or finding text, with an optional severity filter. |
| `get_company_findings` | Every finding for one company: reported figure, recomputation, variance, source, seal. |
| `get_latest_filing` | The most recent filing the corpus holds for a company, with every metric recomputed from it. |
| `recompute_metric` | One metric recomputed from the filing's own inputs — sealed value plus this server's local recomputation where the formula is fixed. |
| `compare_periods` | One metric side by side across every period held — the comparison that surfaces silent restatements. |
| `get_source_reference` | The filing behind a record: accession, page/statement, quoted figures, public links. |
| `get_major_findings` | The corpus's major findings, ranked by the divergence each finding records — the ranking the public findings pages use. |
| `get_markets_overview` | Coverage by market (US, ASX, IN, UK, EU, JP): records, findings and companies per market, counted live. |
| `entity_graph` | One company's position in the entity graph: Layer A identity record (name, tickers, exchanges, SIC, countries, latest filing held, LEI, parents as recorded), its recorded edges, and the Layer B and revision-summary counts held for it — each section with its source table and stamp. |
| `commitment_timeline` | A company's recorded filing-value timeline from hunt_revisions: first filing value and later filing value per concept and period, with forms, filed dates, accession numbers and the recorded delta — ordered by period end, then first filed date. |
| `verify_seal` | Resolve a SHA-256 seal hash (full or 8+ hex prefix) to the sealed record it belongs to. |
| `verify_math_claim` | Recompute a claimed figure from its inputs with exact decimal arithmetic — RECONCILED, VARIANCE, INDETERMINATE or UNSUPPORTED, with reproducible hashes. Runs locally. |
| `get_api_capabilities` | The keyed Apex API's own published contract, fetched live: its actions, credit costs and where a key is obtained. |

Every corpus tool returns the record's source and its seal block (PSI receipt id, seal hash, Merkle placement, Bitcoin block). The seal hash resolves with `verify_seal` in this server; the cryptographic check of the receipt itself is APEX PSI's public verification, which is free forever — a separate protocol and a separate server (`apex-psi-mcp`).

## How the free door works

Corpus reads go to the same live Supabase project the public website reads, through PostgREST with the project's **public publishable (anon) key**. That key is a public credential by design — the website inlines it into every visitor's browser bundle, and Row Level Security limits it to reads of public tables. It grants no write access and is not the service_role key. `verify_math_claim` runs the apex-verify/1.1.0 exact-decimal engine locally in this package — the same engine the keyed API runs — so it needs no network at all.

## The other doors, stated plainly

Apex Infrastructure has three MCP/API doors. This package is the open one.

1. **This package (stdio, npm)** — the free public door. Fifteen read-only tools, no key.
2. **The keyed REST API (api-v1)** — action-based: `reconcile`, `verify`, `export`, `seals`, `usage`. Every action except `capabilities` requires an Apex API key (`x-apex-key` header, `apex_live_…` / `apex_v_…`). The API's own document — returned by `get_api_capabilities` — names a free key tier (50 credits/month, no card) at apex-infrastructure.com/pricing and a verifier tier at apex-infrastructure.com/verify-api. Packaged reports (Standard US$0.10/call, Expanded US$1.00/call) are sold per call on metered marketplaces; they are not part of this free package.
3. **The hosted MCP door** — a hosted MCP edge function on the Infrastructure project (`https://bckoxhxwnuvyfgjmyrqa.supabase.co/functions/v1/mcp`), generated from the website codebase. It is gated by **Supabase OAuth sign-in**: unauthenticated calls receive `{"error":"unauthorized"}` (HTTP 401), and its tools serve signed-in sessions under the caller's own token. It is the inside door, not the public one — this package exists so any agent can read the corpus without an account.

## Honest limits

- **Reads only.** Nothing in this server writes to the corpus, seals a record, or files anything. Sealing belongs to APEX PSI.
- **Coverage is what the corpus holds.** A ticker with no records returns an explicit "holds nothing" result, never an estimate. Company names are returned only where the corpus's universe table carries one (today: ASX names); elsewhere the company is held under its ticker.
- **Local recomputation covers the fixed-formula families** (net profit margin, revenue growth, net income growth, revenue per dollar of earnings, the earnings-consistency margin path). Where a record's inputs are prose rather than machine-readable figures, `recompute_metric` says so and returns the sealed recomputation as recorded — nothing is estimated or invented.
- **`get_major_findings` ranks by the divergence recorded in each finding's text** — the website's own method — over the first 5,000 candidate findings. The classified Major Findings presentation (the fifty largest figure revisions, each with the reason recorded in the later filing) lives at apex-infrastructure.com/findings/major.
- **Arithmetic agreement is not truth.** `verify_math_claim` returning RECONCILED says the numbers add up within tolerance. It says nothing about whether any figure is true — that is what the sources, and your own reading of them, are for.

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `APEX_CORPUS_URL` | `https://bckoxhxwnuvyfgjmyrqa.supabase.co` | Corpus base URL override (self-hosting). |
| `APEX_CORPUS_ANON_KEY` | the project's public publishable key | Override for the public read key. Public by design; not a secret. |
| `APEX_API_V1_BASE` | `https://bckoxhxwnuvyfgjmyrqa.supabase.co/functions/v1/api-v1` | Base for `get_api_capabilities`. |

## Development

```bash
npm install
npm run build
npm run check:stdio   # spawns the built server; initialize + tools/list + live calls
```

## Licence

MIT. © 2026 APEX Intelligence Empire / ROCKYFILMS888 PTY LTD (ABN 71 672 237 795), Victoria, Australia.

Apex Infrastructure — apex-infrastructure.com. APEX PSI, the verification protocol the corpus's seals ride on — ai-governance-standard.com.
