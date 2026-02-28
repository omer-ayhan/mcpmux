#!/usr/bin/env node

import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';

import { loadConfig } from './config.js';
import { createGateway } from './gateway.js';

const __dirname = dirname(fileURLToPath(import.meta.url));

function getVersion(): string {
  try {
    const pkg = JSON.parse(readFileSync(resolve(__dirname, '..', 'package.json'), 'utf8'));
    return pkg.version as string;
  } catch {
    return 'unknown';
  }
}

function printHelp(): void {
  const version = getVersion();
  process.stdout.write(`mcpmux v${version}
Dynamic MCP multiplexer — one gateway, many upstream MCP servers.

Usage:
  mcpmux [options]

Options:
  -c, --config <path>   Path to config file (default: ./gateway.config.json)
  -h, --help            Show this help message
  -v, --version         Show version number

Examples:
  npx mcpmux --config ./gateway.config.json
  mcpmux -c ./my-config.yaml

Documentation: https://github.com/omerayhan/mcpmux
`);
}

function parseArgs(argv: string[]): { configPath: string } {
  let configPath = './gateway.config.json';

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '--help' || token === '-h') {
      printHelp();
      process.exit(0);
    }
    if (token === '--version' || token === '-v') {
      process.stdout.write(`${getVersion()}\n`);
      process.exit(0);
    }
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

  const { server, pool } = await createGateway(config);
  const transport = new StdioServerTransport();

  const shutdown = async (): Promise<void> => {
    await Promise.allSettled([server.close(), pool.closeAll(), transport.close()]);
  };

  process.on('SIGINT', () => {
    void shutdown().finally(() => process.exit(0));
  });

  process.on('SIGTERM', () => {
    void shutdown().finally(() => process.exit(0));
  });

  await server.connect(transport);
}

main().catch((error) => {
  const message = error instanceof Error ? (error.stack ?? error.message) : String(error);
  process.stderr.write(`${message}\n`);
  process.exit(1);
});
