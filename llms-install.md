# Installing the Apex Infrastructure MCP server

Machine-readable install notes for agents and directory scrapers.

## What this is

`apex-infrastructure-mcp` is a Model Context Protocol (MCP) server, run over
stdio, that exposes fifteen read-only tools over the Apex Infrastructure
filings-recomputation corpus (company filings whose arithmetic has been
recomputed from the companies' own published inputs and sealed). No API key,
account or sign-up is required for any tool.

## Install

npm package: `apex-infrastructure-mcp` (version 1.0.0). Runtime: Node.js ≥ 18.

MCP client configuration (one block, no environment variables required):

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

Equivalent local install: `npm install apex-infrastructure-mcp`, then run the
`apex-infrastructure-mcp` binary (entry point `dist/index.js`).

## Tools exposed

`get_corpus_stats`, `search_company`, `search_findings`,
`get_company_findings`, `get_latest_filing`, `recompute_metric`,
`compare_periods`, `get_source_reference`, `get_major_findings`,
`get_markets_overview`, `verify_seal`, `verify_math_claim`,
`entity_graph`, `commitment_timeline`, `get_api_capabilities`.

All tools are read-only. Corpus tools read the public corpus the website at
apex-infrastructure.com reads (PostgREST with the project's public
publishable key; read-only by Row Level Security). `verify_math_claim`
computes locally. `get_api_capabilities` fetches the keyed API's own public
contract document.

## Optional environment variables

- `APEX_CORPUS_URL` — corpus base URL override.
- `APEX_CORPUS_ANON_KEY` — override for the public publishable key (public by
  design, not a secret).
- `APEX_API_V1_BASE` — base URL override for `get_api_capabilities`.

## Registry identity

MCP Registry name: `io.github.kawal393/apex_infrastructure_server`
(see `server.json` in this repository). Source:
https://github.com/kawal393/apex_infrastructure_server
Website: https://apex-infrastructure.com
Licence: MIT.
