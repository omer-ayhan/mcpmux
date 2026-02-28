import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

import { buildToolMetadata } from './scoring.js';
import { UpstreamServerConfig, ToolMetadata } from './types.js';

interface UpstreamHandle {
  config: UpstreamServerConfig;
  client: Client;
  transport: StdioClientTransport;
}

export interface UpstreamStatus {
  serverId: string;
  connected: boolean;
  lastError?: string;
}

export interface CatalogEntry {
  id: string;
  tool: ToolMetadata;
}

export class UpstreamPool {
  private readonly handles = new Map<string, UpstreamHandle>();
  private catalog = new Map<string, CatalogEntry>();
  private readonly statuses = new Map<string, UpstreamStatus>();

  constructor(private readonly servers: UpstreamServerConfig[]) {}

  async connectAll(): Promise<void> {
    for (const server of this.servers) {
      await this.connectServer(server);
    }
    if (this.handles.size > 0) {
      await this.refreshCatalog();
    }
  }

  async closeAll(): Promise<void> {
    for (const handle of this.handles.values()) {
      await handle.client.close();
      await handle.transport.close();
    }

    this.handles.clear();
    this.catalog.clear();
  }

  async refreshCatalog(): Promise<void> {
    const next = new Map<string, CatalogEntry>();

    for (const handle of this.handles.values()) {
      const list = await handle.client.listTools().catch((error: unknown) => {
        this.statuses.set(handle.config.id, {
          serverId: handle.config.id,
          connected: false,
          lastError: error instanceof Error ? error.message : String(error),
        });
        this.handles.delete(handle.config.id);
        return { tools: [] };
      });

      for (const remoteTool of list.tools) {
        if (!this.isIncluded(handle.config, remoteTool.name)) {
          continue;
        }

        const id = `${handle.config.id}:${remoteTool.name}`;
        const metadata = buildToolMetadata({
          serverId: handle.config.id,
          toolName: remoteTool.name,
          description: remoteTool.description,
          inputSchema: remoteTool.inputSchema,
          defaultDomain: handle.config.defaultDomain,
        });

        next.set(id, {
          id,
          tool: metadata,
        });
      }
    }

    this.catalog = next;
  }

  listCatalog(): CatalogEntry[] {
    return [...this.catalog.values()];
  }

  getStatuses(): UpstreamStatus[] {
    return this.servers.map((server) => {
      const status = this.statuses.get(server.id);
      if (status != null) {
        return status;
      }

      return {
        serverId: server.id,
        connected: false,
      };
    });
  }

  getCatalogEntry(toolId: string): CatalogEntry | undefined {
    return this.catalog.get(toolId);
  }

  async callTool(toolId: string, args: Record<string, unknown>): Promise<unknown> {
    const entry = this.catalog.get(toolId);
    if (entry == null) {
      throw new Error(`Unknown tool id: ${toolId}`);
    }

    const handle = this.handles.get(entry.tool.serverId);
    if (handle == null) {
      throw new Error(`Disconnected server: ${entry.tool.serverId}`);
    }

    const result = await handle.client.callTool({
      name: entry.tool.name,
      arguments: args,
    });

    return result;
  }

  private isIncluded(config: UpstreamServerConfig, toolName: string): boolean {
    if (config.includeTools != null && config.includeTools.length > 0) {
      const included = config.includeTools.some((pattern) => toolName.includes(pattern));
      if (!included) {
        return false;
      }
    }

    if (config.excludeTools != null && config.excludeTools.length > 0) {
      const excluded = config.excludeTools.some((pattern) => toolName.includes(pattern));
      if (excluded) {
        return false;
      }
    }

    return true;
  }

  private async connectServer(server: UpstreamServerConfig): Promise<void> {
    const transport = new StdioClientTransport({
      command: server.command,
      args: server.args,
      env: server.env,
      cwd: server.cwd,
      stderr: 'inherit',
    });

    const client = new Client(
      {
        name: 'mcpmux-client',
        version: '0.1.0',
      },
      {
        capabilities: {},
      },
    );

    try {
      await client.connect(transport);
      this.handles.set(server.id, {
        config: server,
        client,
        transport,
      });
      this.statuses.set(server.id, {
        serverId: server.id,
        connected: true,
      });
    } catch (error) {
      this.statuses.set(server.id, {
        serverId: server.id,
        connected: false,
        lastError: error instanceof Error ? error.message : String(error),
      });

      await Promise.allSettled([client.close(), transport.close()]);
    }
  }
}
