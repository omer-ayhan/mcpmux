# Agent Context: mcpmux

## Project Overview

Dynamic, two-stage MCP (Model Context Protocol) gateway that sits between Codex clients and upstream MCP servers. Reduces token usage by exposing a small fixed interface (~5 tools) instead of hundreds from upstream.

## Architecture

```
Codex Client → Gateway (MCP Server) → Upstream Servers (MCP Clients)
```

- **Transport**: stdio (standard input/output)
- **Upstream**: Connects as MCP client to configured servers
- **Tool ID format**: `{serverId}:{toolName}` (e.g., `jira:search_issues`)

## Two-Stage Tool Discovery

1. **Stage 1 - `discover_tools`**: Accepts natural-language query, scores/ranks tools from upstream, returns top N candidates with metadata (no full schemas).
2. **Stage 2 - `call_discovered_tool`**: Executes selected tool by `toolId`, proxies to appropriate upstream, tracks success/failure for ranking.

## Gateway Tools Exposed

| Tool                   | Purpose                    |
| ---------------------- | -------------------------- |
| `discover_tools`       | Query-based tool discovery |
| `call_discovered_tool` | Execute discovered tools   |
| `refresh_tool_catalog` | Reload upstream catalogs   |
| `gateway_stats`        | Usage metrics              |
| `upstream_status`      | Server connection status   |

## Key Modules

### Core (`src/`)

- `src/gateway.ts` - Main gateway logic and MCP server setup
- `src/upstream.ts` - Upstream pool management, catalog aggregation, tool routing
- `src/scoring.ts` - Tool ranking (verb, domain, intent, history, cost, risk)
- `src/config.ts` - JSON/YAML config loading
- `src/cli.ts` - Entry point
- `src/types.ts` - Type definitions

### Test & Tooling (`src/test/`)

- `src/test/scoring.test.ts` - Scoring unit tests
- `src/test/smoke-client.ts` - End-to-end smoke test client
- `src/test/measure-savings.ts` - Token savings measurement
- `src/test/mock-upstream.ts` - Mock MCP upstream for testing
- `src/test/fixtures/` - Mock config files

## Scoring Signals (scoring.ts)

- Verb matching, domain matching, intent inference
- Identifier detection for lookup queries
- History-based priors (success/failure rates)
- Cost penalty, risk filtering (`allowHighRisk` in config)

## Configuration

- JSON or YAML via `--config`
- `servers[]`: upstream definitions (command, args, env, includeTools, excludeTools)
- `routing`: topN, minimumScore, allowHighRisk, cacheTtlMs

## Development Commands

- `npm run build` - Compile TypeScript
- `npm run test` - Unit tests (scoring)
- `npm run smoke` - End-to-end smoke test
- `npm run measure-savings` - Token savings against config
- `npm run dev` - Run with tsx

## Conventions

- TypeScript (ES2022, NodeNext)
- Uses `@modelcontextprotocol/sdk`, `zod`, `yaml`
- Upstream servers must support MCP stdio transport
- Gateways proxy tools only (not resources/prompts)
