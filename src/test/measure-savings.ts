#!/usr/bin/env node

/* eslint-disable no-console */
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { getEncoding } from 'js-tiktoken';
import path from 'node:path';

import { loadConfig } from '../config.js';
import { UpstreamPool } from '../upstream.js';

function parseArgs(argv: string[]): { configPath: string } {
  let configPath = './gateway.config.json';

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if ((token === '--config' || token === '-c') && argv[i + 1] != null) {
      configPath = argv[i + 1];
      i += 1;
    }
  }

  return { configPath };
}

async function main(): Promise<void> {
  const { configPath } = parseArgs(process.argv.slice(2));
  const config = loadConfig(configPath);

  const pool = new UpstreamPool(config.servers);
  await pool.connectAll();

  const directTools = pool.listCatalog().map((entry) => ({
    name: entry.tool.name,
    serverId: entry.tool.serverId,
    description: entry.tool.description,
    inputSchema: entry.tool.inputSchema,
  }));

  const baselinePayload = JSON.stringify({ tools: directTools });

  const gatewayTransport = new StdioClientTransport({
    command: 'node',
    args: [path.resolve('dist/cli.js'), '--config', path.resolve(configPath)],
    stderr: 'inherit',
  });

  const gatewayClient = new Client(
    {
      name: 'gateway-measure-client',
      version: '0.1.0',
    },
    {
      capabilities: {},
    },
  );

  await gatewayClient.connect(gatewayTransport);
  const gatewayTools = await gatewayClient.listTools();
  const stagedPayload = JSON.stringify({ tools: gatewayTools.tools });

  const enc = getEncoding('cl100k_base');
  const baselineTokens = enc.encode(baselinePayload).length;
  const stagedTokens = enc.encode(stagedPayload).length;
  const savedTokens = baselineTokens - stagedTokens;
  const savedPct =
    baselineTokens > 0 ? (savedTokens / baselineTokens) * 100 : 0;

  console.log(
    JSON.stringify(
      {
        toolCountBaseline: directTools.length,
        toolCountGateway: gatewayTools.tools.length,
        baselineTokens,
        stagedTokens,
        savedTokens,
        savedPct: Number(savedPct.toFixed(2)),
      },
      null,
      2,
    ),
  );

  await gatewayClient.close();
  await gatewayTransport.close();
  await pool.closeAll();
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});
