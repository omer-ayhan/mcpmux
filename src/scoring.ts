import { ToolMetadata } from './types.js';

const STOPWORDS = new Set([
  'the',
  'a',
  'an',
  'for',
  'to',
  'of',
  'in',
  'on',
  'and',
  'please',
  'with',
  'from',
  'by',
]);

const IDENTIFIER_REFERENCE_PATTERN = /\b[A-Z0-9]+[-_/][A-Z0-9-_/]*\d+\b/i;
const IDENTIFIER_HINT_TOKENS = [
  'id',
  'key',
  'identifier',
  'ident',
  'number',
  'num',
  'ref',
  'reference',
  'uuid',
  'guid',
  'uid',
  'slug',
  'handle',
  'pk',
  'primary',
  'code',
  'external',
  'node',
  'item',
];

function normalize(input: string): string {
  return input.toLowerCase().replace(/[^a-z0-9_\s-]/g, ' ');
}

export function tokenize(input: string): string[] {
  return normalize(input)
    .split(/\s+/)
    .map((token) => token.trim())
    .filter((token) => token.length > 0 && !STOPWORDS.has(token));
}

function inferRisk(
  toolName: string,
  description?: string,
): 'low' | 'medium' | 'high' {
  const text = `${toolName} ${description ?? ''}`.toLowerCase();
  if (
    text.includes('delete') ||
    text.includes('remove') ||
    text.includes('destroy') ||
    text.includes('archive') ||
    text.includes('update') ||
    text.includes('edit')
  ) {
    return 'high';
  }

  if (
    text.includes('create') ||
    text.includes('write') ||
    text.includes('set')
  ) {
    return 'medium';
  }

  return 'low';
}

function inferDomain(serverId: string, defaultDomain?: string): string {
  if (defaultDomain != null && defaultDomain.trim().length > 0) {
    return defaultDomain;
  }

  const serverTokens = tokenize(serverId);
  if (serverTokens.length === 0) {
    return 'general';
  }

  return serverTokens.join('-');
}

export function buildToolMetadata(input: {
  serverId: string;
  toolName: string;
  description?: string;
  inputSchema?: Record<string, unknown>;
  defaultDomain?: string;
}): ToolMetadata {
  const { serverId, toolName, description, inputSchema, defaultDomain } = input;

  const verbs = tokenize(splitIdentifierTokens(toolName).join(' '));
  const propCount =
    inputSchema != null &&
    typeof inputSchema === 'object' &&
    inputSchema.properties != null &&
    typeof inputSchema.properties === 'object'
      ? Object.keys(inputSchema.properties as Record<string, unknown>).length
      : 0;

  return {
    name: toolName,
    description,
    inputSchema,
    serverId,
    domain: inferDomain(serverId, defaultDomain),
    verbs,
    cost: Math.min(8, 1 + propCount),
    risk: inferRisk(toolName, description),
  };
}

export interface ScoreContext {
  successByToolId: Record<string, number>;
  failureByToolId: Record<string, number>;
}

export interface ScoredTool {
  id: string;
  tool: ToolMetadata;
  score: number;
  reasons: string[];
}

function normalizeDomain(domain: string): string {
  return domain.toLowerCase().trim();
}

interface DomainSignal {
  domain: string;
  domainTokens: Set<string>;
  keywords: Set<string>;
}

function getDomainTokens(domain: string, serverId: string): Set<string> {
  const normalized = normalizeDomain(domain);
  return new Set([...tokenize(normalized), ...tokenize(serverId)]);
}

function buildDomainSignals(
  tools: Array<{ id: string; tool: ToolMetadata }>,
): DomainSignal[] {
  const byDomain = new Map<string, DomainSignal>();

  for (const { id, tool } of tools) {
    const domain = normalizeDomain(tool.domain);
    const signal =
      byDomain.get(domain) ??
      ({
        domain,
        domainTokens: getDomainTokens(domain, tool.serverId),
        keywords: new Set<string>(),
      } as DomainSignal);
    const keywords = signal.keywords;

    tokenize(domain).forEach((token) => keywords.add(token));
    tokenize(tool.serverId).forEach((token) => keywords.add(token));
    tokenize(tool.name).forEach((token) => keywords.add(token));
    tool.verbs.forEach((verb) => keywords.add(verb.toLowerCase()));
    tokenize(tool.description ?? '').forEach((token) => keywords.add(token));
    tokenize(id).forEach((token) => keywords.add(token));

    byDomain.set(domain, signal);
  }

  return [...byDomain.values()];
}

function inferIntentDomain(
  queryTokens: Set<string>,
  signals: DomainSignal[],
): string | undefined {
  const tokenDomainFrequency = new Map<string, number>();
  for (const signal of signals) {
    const uniqueTokens = new Set([
      ...signal.domainTokens.values(),
      ...signal.keywords.values(),
    ]);
    for (const token of uniqueTokens) {
      tokenDomainFrequency.set(
        token,
        (tokenDomainFrequency.get(token) ?? 0) + 1,
      );
    }
  }

  let bestDomain: string | undefined;
  let bestScore = 0;

  for (const signal of signals) {
    let overlap = 0;
    for (const token of queryTokens) {
      if (signal.domainTokens.has(token)) {
        overlap += 3;
      } else if (signal.keywords.has(token)) {
        const domainFrequency = tokenDomainFrequency.get(token) ?? 1;
        overlap += 1 / domainFrequency;
      }
    }

    if (overlap > bestScore) {
      bestScore = overlap;
      bestDomain = signal.domain;
    }
  }

  // Require at least one strong signal token to avoid accidental penalties.
  if (bestScore < 0.75) {
    return undefined;
  }

  return bestDomain;
}

function getInputSchemaProperties(tool: ToolMetadata): string[] {
  const schema = tool.inputSchema;
  if (schema == null || typeof schema !== 'object') {
    return [];
  }

  const properties = schema.properties;
  if (properties == null || typeof properties !== 'object') {
    return [];
  }

  return Object.keys(properties as Record<string, unknown>);
}

function splitIdentifierTokens(input: string): string[] {
  return input
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[^a-zA-Z0-9]+/g, ' ')
    .toLowerCase()
    .split(/\s+/)
    .filter((token) => token.length > 0);
}

function isBroadSearchTool(tool: ToolMetadata): boolean {
  const text = `${tool.name} ${tool.description ?? ''}`.toLowerCase();
  return text.includes('search');
}

function acceptsIdentifierLookup(tool: ToolMetadata): boolean {
  const properties = getInputSchemaProperties(tool);
  return properties.some((property) =>
    splitIdentifierTokens(property).some((token) =>
      IDENTIFIER_HINT_TOKENS.includes(token),
    ),
  );
}

function hasIdentifierLookupIntent(
  query: string,
  queryTokens: Set<string>,
  tools: Array<{ id: string; tool: ToolMetadata }>,
): boolean {
  if (IDENTIFIER_REFERENCE_PATTERN.test(query)) {
    return true;
  }

  const identifierSchemaTokens = new Set<string>();
  for (const { tool } of tools) {
    if (!acceptsIdentifierLookup(tool)) {
      continue;
    }

    for (const property of getInputSchemaProperties(tool)) {
      for (const token of splitIdentifierTokens(property)) {
        identifierSchemaTokens.add(token);
      }
    }
  }

  for (const token of queryTokens) {
    if (identifierSchemaTokens.has(token)) {
      return true;
    }
  }

  const mentionsIdentifierHint = [...queryTokens].some((token) =>
    IDENTIFIER_HINT_TOKENS.includes(token),
  );
  if (mentionsIdentifierHint) {
    return tools.some(({ tool }) => acceptsIdentifierLookup(tool));
  }

  return false;
}

function acceptsQueryOnly(tool: ToolMetadata): boolean {
  const properties = getInputSchemaProperties(tool);
  return (
    properties.length > 0 &&
    properties.every((property) =>
      splitIdentifierTokens(property).some((token) =>
        ['query', 'search', 'jql', 'cql', 'text'].includes(token),
      ),
    )
  );
}

export function scoreTools(input: {
  query: string;
  tools: Array<{ id: string; tool: ToolMetadata }>;
  allowHighRisk: boolean;
  context: ScoreContext;
  includeDomains?: string[];
}): ScoredTool[] {
  const queryTokens = new Set(tokenize(input.query));
  const domainFilters = input.includeDomains?.map((d) => normalizeDomain(d));
  const domainSignals = buildDomainSignals(input.tools);
  const intentDomain = inferIntentDomain(queryTokens, domainSignals);
  const identifierLookupIntent = hasIdentifierLookupIntent(
    input.query,
    queryTokens,
    input.tools,
  );

  return input.tools
    .filter(({ tool }) => {
      if (!input.allowHighRisk && tool.risk === 'high') {
        return false;
      }

      if (domainFilters == null || domainFilters.length === 0) {
        return true;
      }

      const domainTokens = getDomainTokens(tool.domain, tool.serverId);
      return domainFilters.some((filter) => domainTokens.has(filter));
    })
    .map(({ id, tool }) => {
      let score = 0;
      const reasons: string[] = [];
      const normalizedToolDomain = normalizeDomain(tool.domain);
      const toolDomainTokens = getDomainTokens(tool.domain, tool.serverId);

      const verbMatchCount = tool.verbs.filter((verb) => queryTokens.has(verb)).length;
      const verbOverlap = tool.verbs.length > 0 ? verbMatchCount / tool.verbs.length : 0;
      if (verbMatchCount > 0) {
        score += 0.3 + verbOverlap * 0.4;
        reasons.push(`verb match ${verbMatchCount}/${tool.verbs.length}`);
      }

      const domainHit = [...queryTokens].some((token) =>
        toolDomainTokens.has(token),
      );
      if (domainHit) {
        score += 0.35;
        reasons.push('domain match');
      }

      if (intentDomain != null) {
        if (normalizedToolDomain === intentDomain) {
          score += 0.5;
          reasons.push(`intent domain boost: ${intentDomain}`);
        } else {
          score -= 0.35;
          reasons.push(`intent domain penalty: ${intentDomain}`);
        }
      }

      const descriptionTokens = tokenize(tool.description ?? '');
      const descHit = descriptionTokens.some((token) => queryTokens.has(token));
      if (descHit) {
        score += 0.2;
        reasons.push('description match');
      }

      if (identifierLookupIntent && acceptsIdentifierLookup(tool)) {
        score += 0.95;
        reasons.push('identifier field match');
      }

      if (
        identifierLookupIntent &&
        isBroadSearchTool(tool) &&
        acceptsQueryOnly(tool)
      ) {
        score -= 0.55;
        reasons.push('identifier intent penalty for broad search');
      }

      const success = input.context.successByToolId[id] ?? 0;
      const failure = input.context.failureByToolId[id] ?? 0;
      const total = success + failure;
      if (total > 0) {
        const successRate = success / total;
        const prior = (successRate - 0.5) * 0.2;
        score += prior;
        reasons.push(`history ${success}/${total}`);
      }

      const costPenalty = Math.min(0.25, tool.cost * 0.03) * (1 - verbOverlap * 0.7);
      score -= costPenalty;
      reasons.push(`cost -${costPenalty.toFixed(2)}`);

      return { id, tool, score, reasons };
    })
    .sort((a, b) => b.score - a.score);
}
