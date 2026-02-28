import { z } from 'zod';

export const UpstreamServerSchema = z.object({
  id: z.string().min(1),
  command: z.string().min(1),
  args: z.array(z.string()).default([]),
  cwd: z.string().optional(),
  env: z.record(z.string()).optional(),
  includeTools: z.array(z.string()).optional(),
  excludeTools: z.array(z.string()).optional(),
  defaultDomain: z.string().optional(),
});

export const RoutingSchema = z.object({
  topN: z.number().int().positive().default(3),
  minimumScore: z.number().min(-1).max(1).default(0.2),
  allowHighRisk: z.boolean().default(false),
  cacheTtlMs: z
    .number()
    .int()
    .positive()
    .default(45 * 60 * 1000),
});

export const ConfigSchema = z.object({
  name: z.string().default('mcpmux'),
  version: z.string().default('0.1.0'),
  servers: z.array(UpstreamServerSchema).min(1),
  routing: RoutingSchema.default({}),
});

export type GatewayConfig = z.infer<typeof ConfigSchema>;
export type UpstreamServerConfig = z.infer<typeof UpstreamServerSchema>;

export interface ToolMetadata {
  name: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
  serverId: string;
  domain: string;
  verbs: string[];
  cost: number;
  risk: 'low' | 'medium' | 'high';
}
