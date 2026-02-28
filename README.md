# mcpmux

Dynamic MCP multiplexer — one gateway, many upstream MCP servers.

This gateway sits between Codex and your real MCP servers. Instead of exposing hundreds of tools directly to the model, it exposes only a small fixed interface:

- `discover_tools` (stage 1)
- `call_discovered_tool` (stage 2)
- `refresh_tool_catalog`
- `gateway_stats`

This reduces tool-schema prompt bloat and keeps tool discovery lazy.

## Why this saves tokens

Without a gateway, Codex clients typically receive full tool inventories and all input schemas in `tools/list`.
With this gateway, Codex initially sees only 4 tool schemas total, then asks for relevant candidates via `discover_tools`.

In local benchmark runs with a synthetic 111-tool catalog, this pattern reduced tool-context payload by ~97%.

## Features

- Works as a standard MCP stdio server
- Proxies to multiple upstream MCP stdio servers
- Stage-1 ranking by query/domain/verb/history/cost/risk
- Stage-2 execution by `toolId`
- Optional tool filtering per upstream (`includeTools`, `excludeTools`)
- Per-tool success/failure tracking for ranking priors

## Quick Start

```bash
npx mcpmux --config ./gateway.config.json
```

No install needed — `npx` downloads and runs it directly.

### Global Install

```bash
npm install -g mcpmux
mcpmux --config ./gateway.config.json
```

### Local Project Install

```bash
npm install mcpmux
npx mcpmux --config ./gateway.config.json
```

## Configure

Create a `gateway.config.json` (or `.yaml`):

```json
{
  "routing": {
    "topN": 5,
    "minimumScore": 0.2,
    "allowHighRisk": false,
    "cacheTtlMs": 2700000
  },
  "servers": [
    {
      "id": "jira",
      "command": "npx",
      "args": ["-y", "mcp-remote@latest", "https://mcp.atlassian.com/v1/mcp"],
      "defaultDomain": "atlassian",
      "excludeTools": ["delete", "remove"]
    },
    {
      "id": "firebase",
      "command": "npx",
      "args": ["mcp"],
      "defaultDomain": "firebase"
    }
  ]
}
```

An example config is included in the package: `gateway.config.example.json`.

## Add to MCP Clients

Point your MCP client to mcpmux as a stdio server.

### Cursor / VS Code / Codex / Claude Desktop

```json
{
  "mcpServers": {
    "mcpmux": {
      "command": "npx",
      "args": [
        "-y",
        "mcpmux",
        "--config",
        "/absolute/path/to/gateway.config.json"
      ]
    }
  }
}
```

### Codex CLI

```bash
codex --mcp-server "npx -y mcpmux --config /path/to/gateway.config.json"
```

## Tool contract for models

The model should follow:

1. Call `discover_tools` with a natural-language task query.
2. Pick one returned `toolId`.
3. Call `call_discovered_tool` with arguments.
4. Retry with another candidate if needed.

## Security notes

- High-risk tools can be filtered out by default (`allowHighRisk: false`)
- Use `excludeTools` in config for irreversible tools (`delete`, `remove`, etc.)
- Run gateway with least-privilege credentials for upstream servers

## Publishing

```bash
npm publish --access public
```

The `prepublishOnly` script runs the build automatically.

## Limitations

- Upstream servers must support MCP stdio transport.
- This gateway currently proxies tools only (not resources/prompts passthrough).
- Ranking is heuristic; tune by domain and priors over time.

## Development

Type-check:

```bash
npm run check
```

Build:

```bash
npm run build
```

Smoke test:

```bash
npm run smoke
```

Measure real token savings for your config:

```bash
npm run measure-savings -- --config ./gateway.config.json
```
