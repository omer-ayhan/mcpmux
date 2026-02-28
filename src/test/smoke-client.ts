#!/usr/bin/env node
/* eslint-disable no-console */

import { writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

interface TextContent {
  type: 'text';
  text: string;
}

function getTextContent(result: unknown): string | undefined {
  if (
    result == null ||
    typeof result !== 'object' ||
    !('content' in result) ||
    !Array.isArray((result as { content?: unknown[] }).content)
  ) {
    return undefined;
  }

  const items = (result as { content: unknown[] }).content;
  const textItem = items.find(
    (item): item is TextContent =>
      item != null &&
      typeof item === 'object' &&
      'type' in item &&
      'text' in item &&
      (item as { type?: unknown }).type === 'text' &&
      typeof (item as { text?: unknown }).text === 'string',
  );

  return textItem?.text;
}

async function main(): Promise<void> {
  const jsonConfigPath = path.join(os.tmpdir(), 'gateway.mock.config.json');
  const yamlConfigPath = path.join(os.tmpdir(), 'gateway.mock.config.yaml');

  writeFileSync(
    jsonConfigPath,
    JSON.stringify(
      {
        mcpServers: {
          mock: {
            command: 'node',
            args: [path.resolve('dist/test/mock-upstream.js')],
            defaultDomain: 'general',
          },
        },
      },
      null,
      2,
    ),
    'utf8',
  );

  writeFileSync(
    yamlConfigPath,
    [
      'mcpServers:',
      '  mock:',
      '    command: node',
      '    args:',
      `      - ${path.resolve('dist/test/mock-upstream.js')}`,
      '    defaultDomain: general',
      '',
    ].join('\n'),
    'utf8',
  );

  for (const configPath of [jsonConfigPath, yamlConfigPath]) {
    const transport = new StdioClientTransport({
      command: 'node',
      args: [path.resolve('dist/cli.js'), '--config', configPath],
      stderr: 'inherit',
    });

    const client = new Client(
      {
        name: 'smoke-client',
        version: '0.1.0',
      },
      {
        capabilities: {},
      },
    );

    await client.connect(transport);

    const list = await client.listTools();
    console.log('gateway_tools', configPath, list.tools.map((tool) => tool.name));

    const discover = await client.callTool({
      name: 'discover_tools',
      arguments: {
        query: 'search jira issues about payments',
        topN: 2,
      },
    });

    const discoverText = getTextContent(discover);
    const parsed = discoverText != null ? JSON.parse(discoverText) : null;

    if (parsed == null || !Array.isArray(parsed.candidates) || parsed.candidates.length === 0) {
      throw new Error('discover_tools returned no candidates');
    }

    const toolId = parsed.candidates[0].toolId as string;

    const called = await client.callTool({
      name: 'call_discovered_tool',
      arguments: {
        toolId,
        arguments: {
          query: 'payments',
        },
      },
    });

    console.log(
      'discover_candidates',
      configPath,
      parsed.candidates.map((c: { toolId: string }) => c.toolId),
    );
    console.log('call_result', configPath, getTextContent(called) ?? '');

    await client.close();
    await transport.close();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
