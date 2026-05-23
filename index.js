#!/usr/bin/env node

import { createInterface } from "node:readline";

const searxngUrl = (process.env.SEARXNG_URL || "http://127.0.0.1:8080").replace(/\/$/, "");

const tools = [
  {
    name: "web_search",
    description:
      "Search the web through the local SearXNG instance. Use for current facts, external references, docs, papers, and supplementary learning materials.",
    inputSchema: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description: "Search query.",
        },
        language: {
          type: "string",
          description: "Search language, for example zh-CN or en-US.",
          default: "zh-CN",
        },
        limit: {
          type: "integer",
          description: "Maximum number of results to return.",
          default: 8,
        },
        categories: {
          type: "string",
          description: "Optional SearXNG category, for example general, science, it, news.",
          default: "general",
        },
        source_policy: {
          type: "string",
          enum: ["balanced", "strict", "raw"],
          description:
            "Source ranking policy. balanced boosts reliable sources and lowers mirrors/SEO; strict filters low-quality sources when enough better results exist; raw keeps SearXNG order.",
          default: "balanced",
        },
      },
      required: ["query"],
      additionalProperties: false,
    },
  },
];

function send(message) {
  process.stdout.write(`${JSON.stringify(message)}\n`);
}

const HIGH_PRIORITY_HOSTS = [
  "github.com",
  "gitlab.com",
  "arxiv.org",
  "doi.org",
  "pubmed.ncbi.nlm.nih.gov",
  "ncbi.nlm.nih.gov",
  "docs.python.org",
  "developer.mozilla.org",
  "learn.microsoft.com",
  "docs.docker.com",
  "kubernetes.io",
  "nodejs.org",
  "npmjs.com",
  "pypi.org",
];

const HIGH_PRIORITY_SUFFIXES = [
  ".gov",
  ".edu",
  ".ac.uk",
  ".edu.cn",
  ".gov.cn",
  ".who.int",
  ".un.org",
  ".iso.org",
  ".w3.org",
  ".ietf.org",
];

const MEDIUM_PRIORITY_HOSTS = [
  "wikipedia.org",
  "stackoverflow.com",
  "stackexchange.com",
  "medium.com",
  "dev.to",
  "bbc.com",
  "reuters.com",
  "apnews.com",
  "nature.com",
  "science.org",
  "springer.com",
  "sciencedirect.com",
];

const LOW_QUALITY_PATTERNS = [
  /mirror/i,
  /mirrors?/i,
  /proxy/i,
  /archive(?!\.org)/i,
  /download/i,
  /crack/i,
  /apk/i,
  /softonic/i,
  /filehippo/i,
  /uptodown/i,
  /csdn\.net/i,
  /jb51\.net/i,
  /51cto\.com/i,
  /cloud\.tencent\.com\/developer\/article/i,
];

const MIRROR_OR_AGGREGATOR_HOSTS = [
  "gitcode.com",
  "gitee.com",
  "gitclone.com",
  "npm.io",
  "libraries.io",
  "readthedocs.io",
  "oschina.net",
];

function hostnameOf(value) {
  try {
    return new URL(value).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return "";
  }
}

function hostMatches(host, patterns) {
  return patterns.some((pattern) => host === pattern || host.endsWith(`.${pattern}`));
}

function suffixMatches(host, suffixes) {
  return suffixes.some((suffix) => host.endsWith(suffix));
}

function looksOfficial(result, host, query) {
  const title = `${result.title || ""} ${result.content || ""}`.toLowerCase();
  const queryTokens = (query || "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length >= 4);
  const hostTokens = host.split(".").filter((token) => token.length >= 4);
  const tokenMatch = queryTokens.some((token) => hostTokens.includes(token));
  return tokenMatch || /\bofficial\b|\bdocs?\b|\bdocumentation\b|\bdeveloper\b/.test(title);
}

function classifySource(result, query) {
  const url = result.url || "";
  const host = hostnameOf(url);
  const haystack = `${url} ${result.title || ""} ${result.content || ""}`;
  const reasons = [];
  let score = Number(result.score || 0);
  let quality = "medium";

  if (hostMatches(host, HIGH_PRIORITY_HOSTS)) {
    score += 8;
    quality = "high";
    reasons.push("trusted host");
  }

  if (suffixMatches(host, HIGH_PRIORITY_SUFFIXES)) {
    score += 8;
    quality = "high";
    reasons.push("government/education/standards domain");
  }

  if (/\/docs?\b|documentation|developer|api-docs|learn/i.test(url)) {
    score += 4;
    quality = quality === "low" ? "medium" : "high";
    reasons.push("documentation-like URL");
  }

  if (looksOfficial(result, host, query)) {
    score += 3;
    quality = quality === "low" ? "medium" : quality;
    reasons.push("likely official or documentation source");
  }

  if (hostMatches(host, MEDIUM_PRIORITY_HOSTS)) {
    score += 2;
    if (quality !== "high") quality = "medium";
    reasons.push("known reference/community/source");
  }

  if (hostMatches(host, MIRROR_OR_AGGREGATOR_HOSTS)) {
    score -= 4;
    if (quality !== "high") quality = "low";
    reasons.push("mirror or aggregator host");
  }

  if (LOW_QUALITY_PATTERNS.some((pattern) => pattern.test(haystack))) {
    score -= 5;
    if (quality !== "high") quality = "low";
    reasons.push("mirror/download/SEO-like pattern");
  }

  if (!host) {
    score -= 2;
    quality = "low";
    reasons.push("missing URL host");
  }

  if (reasons.length === 0) {
    reasons.push("general search result");
  }

  return {
    source_quality: quality,
    source_score: Number(score.toFixed(3)),
    source_reason: reasons.join("; "),
    host,
  };
}

function rankResults(results, query, policy) {
  const enriched = results.map((result, index) => ({
    ...result,
    original_rank: index + 1,
    ...classifySource(result, query),
  }));

  if (policy === "raw") {
    return enriched;
  }

  const sorted = enriched.sort((a, b) => {
    if (b.source_score !== a.source_score) return b.source_score - a.source_score;
    return a.original_rank - b.original_rank;
  });

  if (policy === "strict") {
    const preferred = sorted.filter((result) => result.source_quality !== "low");
    return preferred.length >= 3 ? preferred : sorted;
  }

  return sorted;
}

function formatResult(result, index) {
  const title = result.title || "(untitled)";
  const url = result.url || "";
  const content = result.content || result.snippet || "";
  const engine = Array.isArray(result.engines) ? result.engines.join(", ") : result.engine || "";
  return [
    `${index + 1}. ${title}`,
    url ? `URL: ${url}` : "",
    `Source quality: ${result.source_quality || "unknown"} (${result.source_reason || "not classified"})`,
    content ? `Summary: ${content}` : "",
    engine ? `Source engine: ${engine}` : "",
  ].filter(Boolean).join("\n");
}

async function search(args) {
  const url = new URL(`${searxngUrl}/search`);
  url.searchParams.set("q", args.query);
  url.searchParams.set("format", "json");
  url.searchParams.set("language", args.language || "zh-CN");
  url.searchParams.set("categories", args.categories || "general");

  const response = await fetch(url, {
    headers: {
      "Accept": "application/json",
      "User-Agent": "searxng-mcp/0.1.0",
    },
  });

  if (!response.ok) {
    const body = await response.text();
    throw new Error(`SearXNG returned ${response.status}: ${body.slice(0, 500)}`);
  }

  const data = await response.json();
  const limit = Math.max(1, Math.min(args.limit ?? 8, 20));
  const rawResults = data.results || [];
  const policy = args.source_policy || "balanced";
  const results = rankResults(rawResults, args.query, policy).slice(0, limit);
  return {
    query: args.query,
    searxngUrl,
    sourcePolicy: policy,
    resultCount: results.length,
    results,
    formatted: results.map(formatResult).join("\n\n") || "(No results.)",
  };
}

async function handle(request) {
  const { id, method, params } = request;

  if (method === "initialize") {
    return {
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion: params?.protocolVersion || "2025-06-18",
        capabilities: { tools: {} },
        serverInfo: { name: "searxng-mcp", version: "0.1.0" },
      },
    };
  }

  if (method === "tools/list") {
    return { jsonrpc: "2.0", id, result: { tools } };
  }

  if (method === "tools/call") {
    const name = params?.name;
    const args = params?.arguments || {};
    if (name !== "web_search") {
      return {
        jsonrpc: "2.0",
        id,
        error: { code: -32602, message: `Unknown tool: ${name}` },
      };
    }

    const result = await search(args);
    return {
      jsonrpc: "2.0",
      id,
      result: {
        content: [{ type: "text", text: result.formatted }],
        structuredContent: result,
      },
    };
  }

  if (id === undefined) {
    return null;
  }

  return {
    jsonrpc: "2.0",
    id,
    error: { code: -32601, message: `Method not found: ${method}` },
  };
}

const rl = createInterface({ input: process.stdin });

rl.on("line", async (line) => {
  if (!line.trim()) return;
  let request;
  try {
    request = JSON.parse(line);
  } catch (error) {
    send({
      jsonrpc: "2.0",
      id: null,
      error: { code: -32700, message: `Parse error: ${error.message}` },
    });
    return;
  }

  try {
    const response = await handle(request);
    if (response) send(response);
  } catch (error) {
    send({
      jsonrpc: "2.0",
      id: request.id ?? null,
      error: { code: -32000, message: error.message },
    });
  }
});
