#!/usr/bin/env node

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';

async function main(): Promise<void> {
  const toolCountRaw = process.env.MOCK_TOOL_COUNT;
  const totalTools =
    toolCountRaw != null && Number.isFinite(Number(toolCountRaw))
      ? Math.max(2, Number(toolCountRaw))
      : 2;

  const server = new McpServer({
    name: 'mock-upstream',
    version: '0.1.0',
  });

  server.registerTool(
    'jira_search_issues',
    {
      description: 'Search Jira issues by query',
      inputSchema: {
        query: z.string(),
      },
    },
    async ({ query }) => ({
      content: [
        {
          type: 'text',
          text: JSON.stringify({ issues: [`MOCK-1 for ${query}`, `MOCK-2 for ${query}`] }),
        },
      ],
    }),
  );

  server.registerTool(
    'firebase_get_user',
    {
      description: 'Get Firebase user by uid',
      inputSchema: {
        uid: z.string(),
      },
    },
    async ({ uid }) => ({
      content: [
        {
          type: 'text',
          text: JSON.stringify({ uid, email: `${uid}@example.com` }),
        },
      ],
    }),
  );

  for (let index = 0; index < totalTools - 2; index += 1) {
    server.registerTool(
      `generated_tool_${index + 1}`,
      {
        description: `Generated tool ${index + 1} for catalog scaling tests`,
        inputSchema: {
          query: z.string(),
        },
      },
      async ({ query }) => ({
        content: [
          {
            type: 'text',
            text: JSON.stringify({ generated: index + 1, query }),
          },
        ],
      }),
    );
  }

  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exit(1);
});
