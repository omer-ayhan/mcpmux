import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';

import { ScoreContext, scoreTools } from './scoring.js';
import { GatewayConfig } from './types.js';
import { UpstreamPool } from './upstream.js';

interface GatewayState {
  successByToolId: Record<string, number>;
  failureByToolId: Record<string, number>;
}

function getRequiredFields(schema?: Record<string, unknown>): string[] {
  if (schema == null || typeof schema !== 'object') {
    return [];
  }

  const required = schema.required;
  if (!Array.isArray(required)) {
    return [];
  }

  return required.filter((item): item is string => typeof item === 'string');
}

function toTextResult(payload: unknown): {
  content: Array<{ type: 'text'; text: string }>;
} {
  return {
    content: [
      {
        type: 'text',
        text: JSON.stringify(payload, null, 2),
      },
    ],
  };
}

export async function createGateway(config: GatewayConfig): Promise<{
  server: McpServer;
  pool: UpstreamPool;
}> {
  const pool = new UpstreamPool(config.servers);
  await pool.connectAll();

  const state: GatewayState = {
    successByToolId: {},
    failureByToolId: {},
  };

  const mcp = new McpServer({
    name: config.name,
    version: config.version,
  });

  mcp.registerTool(
    'discover_tools',
    {
      description:
        'Stage 1 tool discovery. Provide natural language query and get top candidate upstream tools without exposing full global MCP inventory.',
      inputSchema: {
        query: z.string().min(1),
        topN: z.number().int().positive().max(20).optional(),
        allowHighRisk: z.boolean().optional(),
        includeDomains: z.array(z.string()).optional(),
      },
    },
    async ({ query, topN, allowHighRisk, includeDomains }) => {
      const catalog = pool.listCatalog();
      const scored = scoreTools({
        query,
        tools: catalog,
        allowHighRisk: allowHighRisk ?? config.routing.allowHighRisk,
        context: state as ScoreContext,
        includeDomains,
      })
        .filter((entry) => entry.score >= config.routing.minimumScore)
        .slice(0, topN ?? config.routing.topN);

      return toTextResult({
        strategy: 'lazy-two-stage',
        query,
        returned: scored.length,
        candidates: scored.map((entry) => ({
          toolId: entry.id,
          name: entry.tool.name,
          serverId: entry.tool.serverId,
          domain: entry.tool.domain,
          risk: entry.tool.risk,
          description: entry.tool.description,
          requiredFields: getRequiredFields(entry.tool.inputSchema),
          inputSchema: entry.tool.inputSchema,
          score: Number(entry.score.toFixed(3)),
          reasons: entry.reasons,
        })),
      });
    },
  );

  mcp.registerTool(
    'call_discovered_tool',
    {
      description:
        'Stage 2 execution. Call a selected tool returned by discover_tools with explicit arguments.',
      inputSchema: {
        toolId: z.string().min(1),
        arguments: z.record(z.unknown()).optional(),
      },
    },
    async ({ toolId, arguments: args }) => {
      const entry = pool.getCatalogEntry(toolId);
      if (entry == null) {
        return toTextResult({
          ok: false,
          error: `Unknown toolId: ${toolId}`,
          hint: 'Call discover_tools first and use returned toolId.',
        });
      }

      try {
        const result = await pool.callTool(toolId, args ?? {});
        state.successByToolId[toolId] =
          (state.successByToolId[toolId] ?? 0) + 1;

        return toTextResult({
          ok: true,
          toolId,
          toolName: entry.tool.name,
          serverId: entry.tool.serverId,
          result,
        });
      } catch (error) {
        state.failureByToolId[toolId] =
          (state.failureByToolId[toolId] ?? 0) + 1;

        const message = error instanceof Error ? error.message : String(error);
        return toTextResult({
          ok: false,
          toolId,
          toolName: entry.tool.name,
          serverId: entry.tool.serverId,
          error: message,
        });
      }
    },
  );

  mcp.registerTool(
    'refresh_tool_catalog',
    {
      description:
        'Reload upstream tool list. Use after upstream server config changes.',
      inputSchema: {},
    },
    async () => {
      await pool.refreshCatalog();
      return toTextResult({
        ok: true,
        tools: pool.listCatalog().length,
      });
    },
  );

  mcp.registerTool(
    'gateway_stats',
    {
      description: 'Show gateway usage metrics for tool discovery and calls.',
      inputSchema: {},
    },
    async () => {
      const attempts = [
        ...new Set([
          ...Object.keys(state.successByToolId),
          ...Object.keys(state.failureByToolId),
        ]),
      ];
      const perTool = attempts.map((toolId) => {
        const success = state.successByToolId[toolId] ?? 0;
        const failure = state.failureByToolId[toolId] ?? 0;
        const total = success + failure;
        return {
          toolId,
          success,
          failure,
          successRate: total > 0 ? Number((success / total).toFixed(3)) : 0,
        };
      });

      return toTextResult({
        toolsInCatalog: pool.listCatalog().length,
        upstream: pool.getStatuses(),
        toolUsage: perTool,
      });
    },
  );

  mcp.registerTool(
    'upstream_status',
    {
      description: 'Show upstream server connection status and last errors.',
      inputSchema: {},
    },
    async () => {
      return toTextResult({
        upstream: pool.getStatuses(),
        toolsInCatalog: pool.listCatalog().length,
      });
    },
  );

  return {
    server: mcp,
    pool,
  };
}
