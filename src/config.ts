import fs from 'node:fs';
import path from 'node:path';

import { parse as parseYaml } from 'yaml';

import { ConfigSchema, GatewayConfig } from './types.js';

function normalizeMcpServersConfig(parsed: unknown): unknown {
  if (parsed == null || typeof parsed !== 'object') {
    return parsed;
  }

  const config = parsed as Record<string, unknown>;
  if (config.servers != null) {
    return parsed;
  }

  const mcpServers = config.mcpServers;
  if (mcpServers == null || typeof mcpServers !== 'object') {
    return parsed;
  }

  const servers = Object.entries(mcpServers as Record<string, unknown>)
    .filter(([, server]) => server != null && typeof server === 'object')
    .map(([id, server]) => ({
      id,
      ...(server as Record<string, unknown>),
    }));

  return {
    ...config,
    servers,
  };
}

export function loadConfig(configPath: string): GatewayConfig {
  const absolute = path.resolve(configPath);
  const raw = fs.readFileSync(absolute, 'utf8');
  const ext = path.extname(absolute).toLowerCase();

  let parsed: unknown;
  if (ext === '.yaml' || ext === '.yml') {
    parsed = parseYaml(raw) as unknown;
  } else {
    try {
      parsed = JSON.parse(raw) as unknown;
    } catch {
      parsed = parseYaml(raw) as unknown;
    }
  }

  return ConfigSchema.parse(normalizeMcpServersConfig(parsed));
}
