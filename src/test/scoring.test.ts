import assert from 'node:assert/strict';
import test from 'node:test';

import { buildToolMetadata, scoreTools } from '../scoring.js';

const EMPTY_CONTEXT = {
  successByToolId: {},
  failureByToolId: {},
};

function makeTool(input: {
  id: string;
  serverId: string;
  name: string;
  description: string;
  defaultDomain?: string;
  inputSchema?: Record<string, unknown>;
}) {
  return {
    id: input.id,
    tool: buildToolMetadata({
      serverId: input.serverId,
      toolName: input.name,
      description: input.description,
      defaultDomain: input.defaultDomain,
      inputSchema: input.inputSchema,
    }),
  };
}

test('issue-key query prioritizes id-or-key tools over broad search', () => {
  const tools = [
    makeTool({
      id: 'tracker:getWorkItem',
      serverId: 'tracker',
      name: 'getWorkItem',
      description: 'Get work item details',
      defaultDomain: 'work',
      inputSchema: {
        type: 'object',
        properties: {
          workspaceId: { type: 'string' },
          ticketIdOrKey: { type: 'string' },
        },
        required: ['workspaceId', 'ticketIdOrKey'],
      },
    }),
    makeTool({
      id: 'tracker:search',
      serverId: 'tracker',
      name: 'search',
      description: 'Search across tracker content',
      defaultDomain: 'work',
      inputSchema: {
        type: 'object',
        properties: {
          query: { type: 'string' },
        },
        required: ['query'],
      },
    }),
    makeTool({
      id: 'cccmemory:get_startup_context',
      serverId: 'cccmemory',
      name: 'get_startup_context',
      description: 'Get relevant context from memory',
      defaultDomain: 'memory',
      inputSchema: {
        type: 'object',
        properties: {
          query: { type: 'string' },
        },
      },
    }),
  ];

  const scored = scoreTools({
    query: 'Get tracker ticket ABC-445 summary and status',
    tools,
    allowHighRisk: false,
    context: EMPTY_CONTEXT,
  });

  assert.equal(scored[0]?.id, 'tracker:getWorkItem');
  const getScore = scored.find((entry) => entry.id === 'tracker:getWorkItem')?.score;
  const searchScore = scored.find((entry) => entry.id === 'tracker:search')?.score;
  assert.ok(getScore != null && searchScore != null);
  assert.ok(getScore > searchScore);
});

test('issue by key phrasing (without literal key) still boosts issue identifier tools', () => {
  const tools = [
    makeTool({
      id: 'tracker:getWorkItem',
      serverId: 'tracker',
      name: 'getWorkItem',
      description: 'Get work item details',
      defaultDomain: 'work',
      inputSchema: {
        type: 'object',
        properties: {
          workspaceId: { type: 'string' },
          taskIdentifier: { type: 'string' },
        },
      },
    }),
    makeTool({
      id: 'tracker:search',
      serverId: 'tracker',
      name: 'search',
      description: 'Search tracker content',
      defaultDomain: 'work',
      inputSchema: {
        type: 'object',
        properties: {
          query: { type: 'string' },
        },
      },
    }),
  ];

  const scored = scoreTools({
    query: 'Get issue by key and return summary and status',
    tools,
    allowHighRisk: false,
    context: EMPTY_CONTEXT,
  });

  assert.equal(scored[0]?.id, 'tracker:getWorkItem');
});

test('extended identifier hints detect uid/slug style lookup fields', () => {
  const tools = [
    makeTool({
      id: 'tracker:getEntityByUid',
      serverId: 'tracker',
      name: 'getEntityByUid',
      description: 'Get entity by unique identifier',
      defaultDomain: 'work',
      inputSchema: {
        type: 'object',
        properties: {
          workspaceSlug: { type: 'string' },
          nodeUid: { type: 'string' },
        },
      },
    }),
    makeTool({
      id: 'tracker:search',
      serverId: 'tracker',
      name: 'search',
      description: 'Search tracker content',
      defaultDomain: 'work',
      inputSchema: {
        type: 'object',
        properties: {
          query: { type: 'string' },
        },
      },
    }),
  ];

  const scored = scoreTools({
    query: 'find task by key and return details',
    tools,
    allowHighRisk: false,
    context: EMPTY_CONTEXT,
  });

  assert.equal(scored[0]?.id, 'tracker:getEntityByUid');
});

test('includeDomains matches by server token even when domain label differs', () => {
  const tools = [
    makeTool({
      id: 'jira:getJiraIssue',
      serverId: 'jira',
      name: 'getJiraIssue',
      description: 'Get issue details',
      defaultDomain: 'atlassian',
    }),
    makeTool({
      id: 'memory:get_startup_context',
      serverId: 'cccmemory',
      name: 'get_startup_context',
      description: 'Get startup context',
      defaultDomain: 'memory',
    }),
  ];

  const scored = scoreTools({
    query: 'issue lookup',
    tools,
    allowHighRisk: false,
    context: EMPTY_CONTEXT,
    includeDomains: ['jira'],
  });

  assert.equal(scored.length, 1);
  assert.equal(scored[0]?.id, 'jira:getJiraIssue');
});

test('query token matching server id favors the intended domain', () => {
  const tools = [
    makeTool({
      id: 'tracker:getWorkspaceContext',
      serverId: 'tracker',
      name: 'getWorkspaceContext',
      description: 'Get workspace context',
      defaultDomain: 'work',
    }),
    makeTool({
      id: 'memory:get_storage_stats',
      serverId: 'cccmemory',
      name: 'get_storage_stats',
      description: 'Get storage statistics and recommendations',
      defaultDomain: 'memory',
    }),
  ];

  const scored = scoreTools({
    query: 'Get tracker issue by key and read summary and status',
    tools,
    allowHighRisk: false,
    context: EMPTY_CONTEXT,
  });

  assert.equal(scored[0]?.tool.domain, 'work');
});

// ---------------------------------------------------------------------------
// Multi-domain A/B tests: verify correct tool surfaces first after scoring
// improvements (camelCase splitting, proportional overlap, cost damping).
// ---------------------------------------------------------------------------

test('Scenario A: Atlassian — getJiraIssue ranks above generic fetch', () => {
  const tools = [
    makeTool({
      id: 'jira:getJiraIssue',
      serverId: 'jira',
      name: 'getJiraIssue',
      description: 'Get a Jira issue by ID or key',
      defaultDomain: 'atlassian',
      inputSchema: {
        type: 'object',
        properties: {
          cloudId: { type: 'string' },
          issueIdOrKey: { type: 'string' },
        },
        required: ['cloudId', 'issueIdOrKey'],
      },
    }),
    makeTool({
      id: 'jira:fetch',
      serverId: 'jira',
      name: 'fetch',
      description: 'Get details of a Jira issue or Confluence page by ARI',
      defaultDomain: 'atlassian',
      inputSchema: {
        type: 'object',
        properties: {
          id: { type: 'string' },
        },
        required: ['id'],
      },
    }),
    makeTool({
      id: 'jira:searchJiraIssuesUsingJql',
      serverId: 'jira',
      name: 'searchJiraIssuesUsingJql',
      description: 'Search issues with JQL',
      defaultDomain: 'atlassian',
      inputSchema: {
        type: 'object',
        properties: {
          cloudId: { type: 'string' },
          jql: { type: 'string' },
        },
        required: ['cloudId', 'jql'],
      },
    }),
  ];

  const scored = scoreTools({
    query: 'get jira issue AIM2-890',
    tools,
    allowHighRisk: false,
    context: EMPTY_CONTEXT,
  });

  assert.equal(scored[0]?.id, 'jira:getJiraIssue');
  const getIssueScore = scored.find((e) => e.id === 'jira:getJiraIssue')!.score;
  const fetchScore = scored.find((e) => e.id === 'jira:fetch')!.score;
  assert.ok(
    getIssueScore > fetchScore,
    `getJiraIssue (${getIssueScore.toFixed(3)}) should outscore fetch (${fetchScore.toFixed(3)})`,
  );
});

test('Scenario B: Firebase — getRemoteConfig ranks first for remote config query', () => {
  const tools = [
    makeTool({
      id: 'firebase:getRemoteConfig',
      serverId: 'firebase',
      name: 'getRemoteConfig',
      description: 'Get Firebase Remote Config parameters',
      defaultDomain: 'firebase',
      inputSchema: {
        type: 'object',
        properties: {
          projectId: { type: 'string' },
        },
        required: ['projectId'],
      },
    }),
    makeTool({
      id: 'firebase:listProjects',
      serverId: 'firebase',
      name: 'listProjects',
      description: 'List all Firebase projects',
      defaultDomain: 'firebase',
      inputSchema: {
        type: 'object',
        properties: {},
      },
    }),
    makeTool({
      id: 'firebase:updateRemoteConfig',
      serverId: 'firebase',
      name: 'updateRemoteConfig',
      description: 'Update Firebase Remote Config parameters',
      defaultDomain: 'firebase',
      inputSchema: {
        type: 'object',
        properties: {
          projectId: { type: 'string' },
          parameters: { type: 'object' },
        },
        required: ['projectId', 'parameters'],
      },
    }),
  ];

  const scored = scoreTools({
    query: 'get firebase remote config values',
    tools,
    allowHighRisk: false,
    context: EMPTY_CONTEXT,
  });

  assert.equal(scored[0]?.id, 'firebase:getRemoteConfig');
  const getConfigScore = scored.find((e) => e.id === 'firebase:getRemoteConfig')!.score;
  const listScore = scored.find((e) => e.id === 'firebase:listProjects')!.score;
  assert.ok(
    getConfigScore > listScore,
    `getRemoteConfig (${getConfigScore.toFixed(3)}) should outscore listProjects (${listScore.toFixed(3)})`,
  );
});

test('Scenario C: Firebase — listCrashlyticsIssues ranks first for crashlytics query', () => {
  const tools = [
    makeTool({
      id: 'firebase:listCrashlyticsIssues',
      serverId: 'firebase',
      name: 'listCrashlyticsIssues',
      description: 'List Crashlytics issues for an app',
      defaultDomain: 'firebase',
      inputSchema: {
        type: 'object',
        properties: {
          projectId: { type: 'string' },
          appId: { type: 'string' },
        },
        required: ['projectId', 'appId'],
      },
    }),
    makeTool({
      id: 'firebase:getAnalyticsData',
      serverId: 'firebase',
      name: 'getAnalyticsData',
      description: 'Get analytics data for a Firebase project',
      defaultDomain: 'firebase',
      inputSchema: {
        type: 'object',
        properties: {
          projectId: { type: 'string' },
          dateRange: { type: 'object' },
        },
        required: ['projectId'],
      },
    }),
    makeTool({
      id: 'firebase:getRemoteConfig',
      serverId: 'firebase',
      name: 'getRemoteConfig',
      description: 'Get Firebase Remote Config parameters',
      defaultDomain: 'firebase',
      inputSchema: {
        type: 'object',
        properties: {
          projectId: { type: 'string' },
        },
        required: ['projectId'],
      },
    }),
  ];

  const scored = scoreTools({
    query: 'list crashlytics issues for my app',
    tools,
    allowHighRisk: false,
    context: EMPTY_CONTEXT,
  });

  assert.equal(scored[0]?.id, 'firebase:listCrashlyticsIssues');
});

test('Scenario D: Memory — save_memory ranks first for save query', () => {
  const tools = [
    makeTool({
      id: 'cccmemory:save_memory',
      serverId: 'cccmemory',
      name: 'save_memory',
      description: 'Save a note or memory for later retrieval',
      defaultDomain: 'memory',
      inputSchema: {
        type: 'object',
        properties: {
          content: { type: 'string' },
          tags: { type: 'array' },
        },
        required: ['content'],
      },
    }),
    makeTool({
      id: 'cccmemory:get_startup_context',
      serverId: 'cccmemory',
      name: 'get_startup_context',
      description: 'Get relevant context from memory',
      defaultDomain: 'memory',
      inputSchema: {
        type: 'object',
        properties: {
          query: { type: 'string' },
        },
      },
    }),
    makeTool({
      id: 'cccmemory:search_memories',
      serverId: 'cccmemory',
      name: 'search_memories',
      description: 'Search saved memories by keyword',
      defaultDomain: 'memory',
      inputSchema: {
        type: 'object',
        properties: {
          query: { type: 'string' },
        },
        required: ['query'],
      },
    }),
  ];

  const scored = scoreTools({
    query: 'save a memory note about deployment',
    tools,
    allowHighRisk: false,
    context: EMPTY_CONTEXT,
  });

  assert.equal(scored[0]?.id, 'cccmemory:save_memory');
  const saveScore = scored.find((e) => e.id === 'cccmemory:save_memory')!.score;
  const getScore = scored.find((e) => e.id === 'cccmemory:get_startup_context')!.score;
  assert.ok(
    saveScore > getScore,
    `save_memory (${saveScore.toFixed(3)}) should outscore get_startup_context (${getScore.toFixed(3)})`,
  );
});

test('Scenario E: Atlassian — getConfluencePage ranks above generic fetch', () => {
  const tools = [
    makeTool({
      id: 'jira:getConfluencePage',
      serverId: 'jira',
      name: 'getConfluencePage',
      description: 'Get a Confluence page by page ID, including body content',
      defaultDomain: 'atlassian',
      inputSchema: {
        type: 'object',
        properties: {
          cloudId: { type: 'string' },
          pageId: { type: 'string' },
        },
        required: ['cloudId', 'pageId'],
      },
    }),
    makeTool({
      id: 'jira:fetch',
      serverId: 'jira',
      name: 'fetch',
      description: 'Get details of a Jira issue or Confluence page by ARI',
      defaultDomain: 'atlassian',
      inputSchema: {
        type: 'object',
        properties: {
          id: { type: 'string' },
        },
        required: ['id'],
      },
    }),
    makeTool({
      id: 'jira:searchConfluenceUsingCql',
      serverId: 'jira',
      name: 'searchConfluenceUsingCql',
      description: 'Search content with CQL',
      defaultDomain: 'atlassian',
      inputSchema: {
        type: 'object',
        properties: {
          cloudId: { type: 'string' },
          cql: { type: 'string' },
        },
        required: ['cloudId', 'cql'],
      },
    }),
  ];

  const scored = scoreTools({
    query: 'get confluence page content by page ID',
    tools,
    allowHighRisk: false,
    context: EMPTY_CONTEXT,
  });

  assert.equal(scored[0]?.id, 'jira:getConfluencePage');
  const pageScore = scored.find((e) => e.id === 'jira:getConfluencePage')!.score;
  const fetchScore = scored.find((e) => e.id === 'jira:fetch')!.score;
  assert.ok(
    pageScore > fetchScore,
    `getConfluencePage (${pageScore.toFixed(3)}) should outscore fetch (${fetchScore.toFixed(3)})`,
  );
});

test('Scenario F: Cross-domain — firebase:listProjects ranks first when query targets firebase', () => {
  const tools = [
    makeTool({
      id: 'firebase:listProjects',
      serverId: 'firebase',
      name: 'listProjects',
      description: 'List all Firebase projects',
      defaultDomain: 'firebase',
      inputSchema: {
        type: 'object',
        properties: {},
      },
    }),
    makeTool({
      id: 'jira:getJiraProjectIssueTypesMetadata',
      serverId: 'jira',
      name: 'getJiraProjectIssueTypesMetadata',
      description: 'Get issue types for a project',
      defaultDomain: 'atlassian',
      inputSchema: {
        type: 'object',
        properties: {
          cloudId: { type: 'string' },
          projectIdOrKey: { type: 'string' },
        },
        required: ['cloudId', 'projectIdOrKey'],
      },
    }),
    makeTool({
      id: 'cccmemory:get_startup_context',
      serverId: 'cccmemory',
      name: 'get_startup_context',
      description: 'Get relevant context from memory',
      defaultDomain: 'memory',
      inputSchema: {
        type: 'object',
        properties: {
          query: { type: 'string' },
        },
      },
    }),
  ];

  const scored = scoreTools({
    query: 'list firebase projects',
    tools,
    allowHighRisk: false,
    context: EMPTY_CONTEXT,
  });

  assert.equal(scored[0]?.id, 'firebase:listProjects');
  const firebaseScore = scored.find((e) => e.id === 'firebase:listProjects')!.score;
  const jiraScore = scored.find((e) => e.id === 'jira:getJiraProjectIssueTypesMetadata')!.score;
  assert.ok(
    firebaseScore > jiraScore,
    `firebase:listProjects (${firebaseScore.toFixed(3)}) should outscore jira tool (${jiraScore.toFixed(3)})`,
  );
});
