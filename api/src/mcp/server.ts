/**
 * FlowDesk MCP Server (stdio JSON-RPC 2.0, zero extra dependencies).
 *
 * Lets admins & managers connect Claude Desktop, Antigravity, Cursor, or any
 * MCP-compatible AI tool remotely to create IT projects (with brief,
 * functionality, and reference UI links), import AI plans, check team
 * availability, and assign daily work.
 *
 * Environment variables:
 *   FLOWDESK_API_URL   e.g. http://localhost:3001/api/v1
 *   FLOWDESK_API_TOKEN scoped personal token starting with "fd_live_"
 */
import readline from 'readline';

const API_URL = (process.env.FLOWDESK_API_URL || 'http://localhost:3001/api/v1').replace(/\/$/, '');
const API_TOKEN = process.env.FLOWDESK_API_TOKEN || '';

const TOOLS = [
  {
    name: 'get_workspace_context',
    description: 'Fetch IT projects (with who is on each), all staff and their user ids, team members (skills, daily capacity, availability status), open blockers, and plan JSON schema.',
    inputSchema: {
      type: 'object',
      properties: { date: { type: 'string', description: 'Optional YYYY-MM-DD date' } },
    },
  },
  {
    name: 'create_project_with_brief',
    description: 'Create an IT project with prompt, work description, functionality, and reference UI URLs.',
    inputSchema: {
      type: 'object',
      required: ['name', 'key'],
      properties: {
        name: { type: 'string' },
        key: { type: 'string' },
        description: { type: 'string' },
        template: { type: 'string', enum: ['scrum', 'kanban', 'simple'] },
        brief: {
          type: 'object',
          required: ['prompt'],
          properties: {
            repoUrl: { type: 'string' },
            prompt: { type: 'string' },
            workDescription: { type: 'string' },
            functionality: { type: 'string' },
            planningMode: { type: 'string', enum: ['sprint', 'daily', 'both'] },
            referenceUiUrls: {
              type: 'array',
              items: {
                type: 'object',
                required: ['label', 'url'],
                properties: {
                  label: { type: 'string' },
                  url: { type: 'string' },
                  notes: { type: 'string' },
                },
              },
            },
          },
        },
      },
    },
  },
  {
    name: 'add_project_members',
    description: 'Put staff on a project so work can be suggested for them. Do this before importing a plan. Get user ids from get_workspace_context.',
    inputSchema: {
      type: 'object',
      required: ['projectId', 'members'],
      properties: {
        projectId: { type: 'string' },
        members: {
          type: 'array',
          items: {
            type: 'object',
            required: ['userId'],
            properties: {
              userId: { type: 'string' },
              role: { type: 'string', enum: ['manager', 'member'], description: 'manager = Project Manager, member = Employee (default)' },
            },
          },
        },
      },
    },
  },
  {
    name: 'import_project_plan',
    description:
      'Send a plan (epics, sprints, stories with their UI and backend tasks, prompts, endpoints, instructions, testCases) to FlowDesk as a draft, following planJsonSchema from get_workspace_context. Nothing is created or assigned until the MD or project manager approves it at the reviewUrl.',
    inputSchema: {
      type: 'object',
      required: ['projectId', 'plan'],
      properties: {
        projectId: { type: 'string' },
        plan: { type: 'object' },
        assignments: {
          type: 'object',
          description: 'Optional: who you suggest for each issue, as { "<issue ref>": "<userId>" }. People must be on the project. Anything left out is suggested by skill and capacity.',
          additionalProperties: { type: 'string' },
        },
        sourceLabel: { type: 'string' },
      },
    },
  },
  {
    name: 'assign_daily_tasks',
    description:
      'Create daily tasks with a suggested person for each, respecting availability, skills and daily hours. Nobody is assigned until the MD or project manager approves in Daily Dispatch.',
    inputSchema: {
      type: 'object',
      required: ['tasks'],
      properties: {
        date: { type: 'string', description: 'YYYY-MM-DD' },
        autoAssign: { type: 'boolean', default: true },
        publish: { type: 'boolean', default: false },
        tasks: {
          type: 'array',
          items: {
            type: 'object',
            required: ['projectId', 'title'],
            properties: {
              projectId: { type: 'string' },
              title: { type: 'string' },
              description: { type: 'string' },
              userStory: { type: 'string' },
              acceptanceCriteria: { type: 'array', items: { type: 'string' }, description: 'The "done when" checklist' },
              uiScreenUrl: { type: 'string', description: 'Link to the UI screen. Never invent one' },
              prompt: { type: 'string', description: 'Ready-to-paste prompt for doing the task with an AI assistant' },
              endpoints: {
                type: 'array',
                items: {
                  type: 'object',
                  required: ['method', 'path'],
                  properties: {
                    method: { type: 'string', enum: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] },
                    path: { type: 'string' },
                    description: { type: 'string' },
                    request: { type: 'string' },
                    response: { type: 'string' },
                  },
                },
              },
              instructions: { type: 'string' },
              repoUrl: { type: 'string', description: 'Git link to take the code from; the project repository when empty' },
              pushRepoUrl: { type: 'string', description: 'Git link to push the work to; the same repository when empty' },
              testCases: {
                type: 'array',
                items: {
                  type: 'object',
                  required: ['title', 'steps', 'expectedResult'],
                  properties: {
                    title: { type: 'string' },
                    steps: {
                      type: 'array',
                      items: {
                        type: 'object',
                        required: ['action', 'expected'],
                        properties: { action: { type: 'string' }, expected: { type: 'string' } },
                      },
                    },
                    expectedResult: { type: 'string' },
                  },
                },
              },
              priority: { type: 'string', enum: ['critical', 'high', 'medium', 'low'] },
              requiredSkill: { type: 'string' },
              estimatedHours: { type: 'number' },
              assigneeId: { type: 'string', description: 'The person you suggest' },
            },
          },
        },
      },
    },
  },
  {
    name: 'get_daily_summary',
    description: 'Get today’s Daily Dispatch status, completed work, overloaded team members, and active blockers.',
    inputSchema: {
      type: 'object',
      properties: {
        date: { type: 'string' },
        projectId: { type: 'string' },
      },
    },
  },
];

async function apiCall(method: string, path: string, body?: unknown) {
  if (!API_TOKEN) throw new Error('FLOWDESK_API_TOKEN env var is not set');
  const res = await fetch(`${API_URL}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${API_TOKEN}`,
      'Content-Type': 'application/json',
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = (json as any)?.error?.message || `HTTP ${res.status}`;
    throw new Error(msg);
  }
  return json;
}

async function callTool(name: string, args: Record<string, any>) {
  switch (name) {
    case 'get_workspace_context': {
      const q = args.date ? `?date=${encodeURIComponent(args.date)}` : '';
      return apiCall('GET', `/ai-bridge/context${q}`);
    }
    case 'create_project_with_brief':
      return apiCall('POST', '/ai-bridge/projects', args);
    case 'add_project_members':
      return apiCall('POST', `/ai-bridge/projects/${encodeURIComponent(args.projectId)}/members`, { members: args.members });
    case 'import_project_plan':
      return apiCall('POST', `/ai-bridge/projects/${encodeURIComponent(args.projectId)}/plans/import`, {
        plan: args.plan,
        assignments: args.assignments,
        sourceLabel: args.sourceLabel || 'MCP AI Client',
      });
    case 'assign_daily_tasks':
      return apiCall('POST', '/ai-bridge/daily/assign', args);
    case 'get_daily_summary': {
      const p = new URLSearchParams();
      if (args.date) p.set('date', String(args.date));
      if (args.projectId) p.set('projectId', String(args.projectId));
      const q = p.toString() ? `?${p.toString()}` : '';
      return apiCall('GET', `/ai-bridge/daily/status${q}`);
    }
    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}

function send(msg: unknown) {
  process.stdout.write(`${JSON.stringify(msg)}\n`);
}

const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('line', async (line) => {
  if (!line.trim()) return;
  let req: any;
  try {
    req = JSON.parse(line);
  } catch {
    return;
  }
  const { id, method, params } = req;

  if (method === 'initialize') {
    return send({
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: '2024-11-05',
        capabilities: { tools: {} },
        serverInfo: { name: 'flowdesk-mcp', version: '1.0.0' },
      },
    });
  }
  if (method === 'notifications/initialized') return;
  if (method === 'tools/list') {
    return send({ jsonrpc: '2.0', id, result: { tools: TOOLS } });
  }
  if (method === 'tools/call') {
    try {
      const result = await callTool(params?.name, params?.arguments ?? {});
      return send({
        jsonrpc: '2.0',
        id,
        result: { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] },
      });
    } catch (err: any) {
      return send({
        jsonrpc: '2.0',
        id,
        result: { isError: true, content: [{ type: 'text', text: err?.message || 'Tool call failed' }] },
      });
    }
  }
  if (id !== undefined) {
    send({ jsonrpc: '2.0', id, error: { code: -32601, message: `Method not found: ${method}` } });
  }
});
