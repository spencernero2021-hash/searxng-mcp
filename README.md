# searxng-mcp

Local MCP server that exposes a `web_search` tool backed by a local SearXNG instance.

## Requirements

- Node.js 18 or newer.
- A running SearXNG instance, for example `http://127.0.0.1:8080`.

## Tool

- `web_search`: searches via SearXNG and returns title, URL, snippet, search engines, and source quality metadata.

Arguments:

- `query`: search query.
- `language`: defaults to `zh-CN`.
- `limit`: defaults to `8`, maximum `20`.
- `categories`: defaults to `general`.
- `source_policy`: `balanced`, `strict`, or `raw`.

## Source Quality Ranking

The MCP enriches results with:

- `source_quality`: `high`, `medium`, or `low`.
- `source_score`: numeric ranking score.
- `source_reason`: explanation for the ranking.

Ranking policy:

- `balanced`: boosts reliable sources and lowers mirrors/SEO-like pages.
- `strict`: filters low-quality sources when at least three better results are available.
- `raw`: preserves SearXNG's original result order while still adding quality metadata.

High-priority sources include official documentation, GitHub/GitLab repositories, arXiv/DOI/PubMed, government, education, standards organizations, and known developer documentation domains.

Lower-priority sources include mirrors, aggregators, download pages, SEO-like content farms, and pages with weak provenance. They are not blocked by default; they are just ranked lower.

## Claude Code config

```json
{
  "mcpServers": {
    "searxng-search": {
      "command": "node",
      "args": ["D:\\Codex\\New\\searxng-mcp\\index.js"],
      "env": {
        "SEARXNG_URL": "http://127.0.0.1:8080"
      }
    }
  }
}
```
