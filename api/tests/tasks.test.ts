import { describe, it, expect, beforeAll } from 'vitest';
import { call, callWithToken, id, srv } from './apiHarness';
import { makeIssue, makePlan } from './fixtures';

/** One feature, start to finish, as the MD (owner), a project manager (pm) and employees (dev = backend, ui). */

const ENDPOINT = { method: 'POST', path: '/api/login', description: 'Sign in', request: '{ "email": "" }', response: '{ "token": "" }' };
const TEST = { title: 'Wrong password', steps: [{ action: 'Send a wrong password', expected: '401' }], expectedResult: 'Refused' };
let story: string, uiTask: string, backendTask: string;
let statuses: Record<string, string>;

const db = () => srv.prisma;
const notes = (who: string, type: string) => db().notification.findMany({ where: { userId: id[who], type } });
const code = (r: { status: number; body: any }) => [r.status, r.body.error?.code];

beforeAll(async () => {
  for (const [name, role] of [['pm', 'manager'], ['ui', 'member']]) {
    id[name] = (await db().user.create({ data: { name, email: `${name}@example.test`, passwordHash: 'x' } })).id;
    await db().orgMember.create({ data: { orgId: id.ours, userId: id[name], role: 'member' } });
    await db().projectMember.create({ data: { projectId: id.OUR, userId: id[name], role } });
  }
  await db().issueStatus.create({ data: { projectId: id.OUR, name: 'Done', color: '#0f0', category: 'done', position: 1 } });
  statuses = Object.fromEntries((await db().issueStatus.findMany({ where: { projectId: id.OUR } })).map((s) => [s.name, s.id]));
  await db().projectBrief.create({ data: { projectId: id.OUR, prompt: 'x', repoUrl: 'https://github.com/our/app', createdBy: id.owner } });
}, 60_000);

const feature = (over: object = {}) => ({
  projectId: id.OUR, title: 'Login', userStory: 'As a user I want to sign in', acceptanceCriteria: ['Signs in', 'Shows an error'],
  uiScreenUrl: 'https://figma.com/x',
  ui: { assigneeId: id.ui, prompt: 'Build the login screen', instructions: '1. Do it' },
  backend: {
    assigneeId: id.dev, prompt: 'Build the login API', endpoints: [ENDPOINT], testCases: [TEST],
    repoUrl: 'git@github.com:our/api.git', pushRepoUrl: 'https://github.com/our/api-work',
  },
  ...over,
});

describe('a feature with a UI task and a backend task', () => {
  it('is created by a manager, not by an employee, and a wrong person leaves nothing behind', async () => {
    expect((await call('ui', 'POST', '/issues/feature', feature())).status).toBe(403);
    const before = await db().issue.count();
    expect(code(await call('pm', 'POST', '/issues/feature', feature({ ui: { assigneeId: id.outsider } })))).toEqual([400, 'INVALID_ASSIGNEE']);
    expect(await db().issue.count()).toBe(before);

    const r = await call('pm', 'POST', '/issues/feature', feature());
    expect(r.status).toBe(201);
    story = r.body.data.story.id; uiTask = r.body.data.ui.id; backendTask = r.body.data.backend.id;
    expect(await notes('ui', 'issue_assigned')).toHaveLength(1);
    expect(await notes('dev', 'issue_assigned')).toHaveLength(1);
  });

  it('shows the UI person the story and the backend task they wait for', async () => {
    const { data } = (await call('ui', 'GET', `/issues/${uiTask}`)).body;
    expect(data).toMatchObject({ prompt: 'Build the login screen', projectRepoUrl: 'https://github.com/our/app' });
    expect(data.parent).toMatchObject({ id: story, userStory: 'As a user I want to sign in', uiScreenUrl: 'https://figma.com/x' });
    expect(data.parent.acceptanceCriteria).toEqual([{ text: 'Signs in', done: false }, { text: 'Shows an error', done: false }]);
    expect(data.waitingFor).toHaveLength(1);
    expect(data.waitingFor[0]).toMatchObject({ id: backendTask, backendReadyAt: null, endpoints: [ENDPOINT], testCases: [{ title: 'Wrong password' }] });
    const back = (await call('dev', 'GET', `/issues/${backendTask}`)).body.data;
    expect(back).toMatchObject({ repoUrl: 'git@github.com:our/api.git', pushRepoUrl: 'https://github.com/our/api-work' });
    expect((await call('owner', 'GET', `/issues/${story}`)).body.data.subtasks.map((s: any) => s.id).sort()).toEqual([uiTask, backendTask].sort());
  });

  it('backend confirms, and the UI person and manager are told', async () => {
    expect(code(await call('ui', 'POST', `/issues/${backendTask}/backend-ready`, {}))).toEqual([403, 'NOT_YOUR_TASK']);
    expect(code(await call('ui', 'POST', `/issues/${uiTask}/backend-ready`, {}))).toEqual([400, 'NOT_COMPLETE']);
    expect((await call('dev', 'POST', `/issues/${backendTask}/backend-ready`, {})).status).toBe(200);
    const [n] = await notes('ui', 'backend_ready');
    expect(JSON.parse(n.metadata).issueId).toBe(uiTask); // opens their own task
    expect(await notes('pm', 'backend_ready')).toHaveLength(1);
    expect(await notes('dev', 'backend_ready')).toHaveLength(0);

    // Same endpoints: still ready. Changed endpoints: must be confirmed again.
    await call('dev', 'PUT', `/issues/${backendTask}`, { endpoints: [ENDPOINT] });
    expect((await db().issue.findUniqueOrThrow({ where: { id: backendTask } })).backendReadyAt).not.toBeNull();
    expect((await call('dev', 'PUT', `/issues/${backendTask}`, { endpoints: [{ ...ENDPOINT, path: '/api/v2/login' }] })).status).toBe(200);
    expect((await db().issue.findUniqueOrThrow({ where: { id: backendTask } })).backendReadyAt).toBeNull();
  });
});

describe('employees keep to their own work', () => {
  it("cannot touch someone else's task", async () => {
    for (const [method, path, body] of [
      ['PUT', '', { endpoints: [] }], ['PATCH', '/status', { statusId: statuses.Done }],
      ['POST', '/labels', { labelId: id.OURlabel }], ['POST', '/screens', undefined],
    ] as const) {
      expect(code(await call('ui', method, `/issues/${backendTask}${path}`, body))).toEqual([403, 'NOT_YOUR_TASK']);
    }
    expect((await call('ui', 'POST', `/daily/issues/${backendTask}/block`, { reason: 'x' })).status).toBe(403);
    const tc = await db().testCase.findFirstOrThrow({ where: { issueId: backendTask } });
    expect(code(await call('ui', 'PUT', `/test-cases/${tc.id}`, { title: 'x' }))).toEqual([403, 'NOT_YOUR_TASK']);
    expect((await call('ui', 'POST', `/test-cases/${tc.id}/executions`, { status: 'passed' })).status).toBe(201); // anyone can run tests
  });

  it('can do their own task, but not hand it over or rewrite it', async () => {
    const put = (body: object) => call('ui', 'PUT', `/issues/${uiTask}`, body);
    for (const body of [{ assigneeId: id.dev }, { assigneeId: null }, { sprintId: id.OURsprint }, { title: 'x' }, { prompt: 'x' }, { acceptanceCriteria: ['Easier'] }]) {
      expect(code(await put(body))).toEqual([403, 'MANAGER_ONLY']);
    }
    await call('pm', 'PUT', `/issues/${uiTask}`, { acceptanceCriteria: ['Looks right'] });
    expect((await put({ acceptanceCriteria: [{ text: 'Looks right', done: true }] })).status).toBe(200);
    expect((await call('ui', 'PATCH', `/issues/${uiTask}/status`, { statusId: statuses.Done })).status).toBe(200);
    expect((await call('ui', 'PUT', `/issues/${uiTask}/sprint`, { sprintId: null })).status).toBe(403);
  });

  it('can raise a task for themselves, not for others', async () => {
    const raise = (assigneeId?: string) => call('ui', 'POST', '/issues', { projectId: id.OUR, title: 'Found a bug', assigneeId });
    expect(code(await raise(id.dev))).toEqual([403, 'MANAGER_ONLY']);
    expect((await raise(id.ui)).status).toBe(201);
    const open = (await raise()).body.data.id;
    expect((await call('ui', 'PUT', `/issues/${open}`, { title: 'Better title' })).status).toBe(200);
    await call('pm', 'PUT', `/issues/${open}`, { assigneeId: id.dev });
    expect(code(await call('ui', 'PUT', `/issues/${open}`, { title: 'Mine again' }))).toEqual([403, 'NOT_YOUR_TASK']);
  });

  it('cannot close a story; the manager does', async () => {
    await call('pm', 'PUT', `/issues/${story}`, { assigneeId: id.dev });
    expect(code(await call('dev', 'PATCH', `/issues/${story}/status`, { statusId: statuses.Done }))).toEqual([403, 'MANAGER_ONLY']);
    expect((await call('pm', 'PATCH', `/issues/${story}/status`, { statusId: statuses.Done })).status).toBe(200);
  });
});

describe('the MD', () => {
  it('sees every project of the company, and no other company', async () => {
    const other = await db().project.create({ data: { orgId: id.ours, name: 'PM only', key: 'PMO', createdBy: id.pm } });
    const seen = async (who: string) => (await call(who, 'GET', '/projects')).body.data.map((p: any) => p.key).sort();
    expect(await seen('owner')).toEqual(['OUR', 'PMO']);
    expect(await seen('ui')).toEqual(['OUR']);
    expect(await seen('stranger')).toEqual(['THR']);
    await db().projectMember.create({ data: { projectId: other.id, userId: id.owner, role: 'member' } });
    expect((await call('owner', 'PUT', `/projects/${other.id}`, { description: 'still in charge' })).status).toBe(200);
  });

  it('is only made or changed by another MD', async () => {
    // a second MD, so the "never remove the last MD" rule is not what refuses this
    await db().orgMember.updateMany({ where: { userId: id.pm }, data: { role: 'owner' } });
    expect((await call('admin', 'PUT', `/users/${id.admin}/role`, { role: 'owner' })).status).toBe(403);
    expect((await call('admin', 'PUT', `/users/${id.owner}/role`, { role: 'member' })).status).toBe(403);
    expect((await call('owner', 'PUT', `/users/${id.pm}/role`, { role: 'member' })).status).toBe(200);
    expect((await call('admin', 'POST', '/users', { name: 'x', email: 'x@example.test', role: 'owner', sendInvite: false })).status).toBe(403);
    expect((await call('admin', 'POST', '/invitations', { email: 'y@example.test', role: 'owner' })).status).toBe(403);
  });

  it('cannot add someone from another company to a project', async () => {
    expect((await call('owner', 'POST', `/projects/${id.OUR}/members`, { email: 'stranger@example.test' })).status).toBe(404);
  });
});

describe('links and images', () => {
  it.each([
    ['repoUrl', 'javascript:alert(1)'], ['repoUrl', 'https://github.com/a/b; rm -rf /'], ['repoUrl', 'https://me:secret@github.com/a/b'],
    ['pushRepoUrl', '--upload-pack=x'], ['uiScreenUrl', 'javascript:alert(1)'],
  ])('refuses %s = %s', async (field, value) => {
    expect((await call('pm', 'PUT', `/issues/${uiTask}`, { [field]: value })).status).toBe(400);
  });

  it('stores a screen image and serves it only to the project', async () => {
    const jwt = (await import('jsonwebtoken')).default;
    const { config } = await import('../src/config');
    const { port } = srv.server.address() as { port: number };
    const url = `http://127.0.0.1:${port}/api/v1/issues/${uiTask}/screens`;
    const headers = (who: string) => ({ Authorization: `Bearer ${jwt.sign({ userId: id[who] }, config.jwtSecret)}` });
    const send = (who: string, bytes: Buffer) => {
      const form = new FormData();
      form.append('files', new Blob([new Uint8Array(bytes)], { type: 'image/png' }), 'login.png');
      return fetch(url, { method: 'POST', headers: headers(who), body: form });
    };
    const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(16)]);
    expect((await send('pm', Buffer.from('<script>not an image</script>'))).status).toBe(400);
    const r = await send('pm', png);
    expect(r.status).toBe(201);
    const [shot] = ((await r.json()) as any).data;
    const file = await fetch(`${url}/${shot.id}/file`, { headers: headers('ui') });
    expect([file.status, file.headers.get('content-type')]).toEqual([200, 'image/png']);
    expect((await fetch(`${url}/${shot.id}/file`, { headers: headers('stranger') })).status).toBe(403);
    expect((await call('ui', 'DELETE', `/issues/${uiTask}/screens/${shot.id}`)).status).toBe(403);
    expect((await call('pm', 'DELETE', `/issues/${uiTask}/screens/${shot.id}`)).status).toBe(200);
  });
});

describe('everyone works on the board through their own AI', () => {
  let as: (who: string, method: string, url: string, body?: unknown) => ReturnType<typeof call>;
  let mine: string, theirs: string;

  beforeAll(async () => {
    const tokens: Record<string, string> = {};
    for (const who of ['ui', 'pm', 'outsider', 'viewer']) {
      const r = await call(who, 'POST', '/tokens', { name: 'My AI', scopes: ['tasks:read', 'tasks:write'] });
      expect(r.status).toBe(201);
      tokens[who] = r.body.data.token;
    }
    as = (who, method, url, body) => callWithToken(tokens[who], method, `/ai-bridge${url}`, body);
    const make = async (assigneeId: string) => {
      const r = await call('pm', 'POST', '/issues', { projectId: id.OUR, title: 'Job', assigneeId, acceptanceCriteria: ['Works'], testCases: [TEST] });
      return `OUR-${r.body.data.issueNumber}`;
    };
    mine = await make(id.ui);
    theirs = await make(id.dev);
  });

  it('shows an employee the board of their projects only', async () => {
    const board = (await as('ui', 'GET', '/tasks')).body.data;
    expect(board.projects.map((p: any) => p.key)).toEqual(['OUR']);
    expect(board.tasks.map((t: any) => t.task)).toEqual(expect.arrayContaining([mine, theirs]));
    const own = (await as('ui', 'GET', '/tasks?mine=true')).body.data.tasks;
    expect(own.length).toBeGreaterThan(0);
    expect(own.every((t: any) => t.mine)).toBe(true);
    expect((await as('outsider', 'GET', '/tasks')).body.data).toMatchObject({ projects: [], tasks: [] });
    expect((await as('outsider', 'GET', `/tasks/${mine}`)).status).toBe(404);
    expect((await as('ui', 'GET', '/tasks?project=THR')).status).toBe(404);
  });

  it('gets the details, records the test and closes their own task', async () => {
    expect((await as('ui', 'GET', `/tasks/${mine.toLowerCase()}`)).body.data.acceptanceCriteria).toEqual([{ text: 'Works', done: false }]);
    const [test] = (await as('ui', 'GET', `/tasks/${mine}/test-cases`)).body.data;
    expect((await as('ui', 'POST', `/test-cases/${test.id}/executions`, { status: 'passed' })).status).toBe(201);
    expect((await as('ui', 'PUT', `/tasks/${mine}`, { acceptanceCriteria: [{ text: 'Works', done: true }] })).status).toBe(200);
    expect((await as('ui', 'POST', `/tasks/${mine}/timelogs`, { hours: 1.5 })).status).toBe(201);
    expect((await as('ui', 'POST', `/tasks/${mine}/comments`, { content: 'Finished' })).status).toBe(201);
    expect((await as('ui', 'POST', `/tasks/${mine}/status`, { status: 'nowhere' })).body.error.message).toContain('To Do, Done');
    expect((await as('ui', 'POST', `/tasks/${mine}/status`, { status: 'close' })).status).toBe(200);
    expect((await as('ui', 'GET', `/tasks/${mine}`)).body.data).toMatchObject({ status: { name: 'Done' }, loggedHours: 1.5 });
  });

  it("cannot change someone else's task, hand out work, or go past the person's own role", async () => {
    expect(code(await as('ui', 'POST', `/tasks/${theirs}/status`, { status: 'Done' }))).toEqual([403, 'NOT_YOUR_TASK']);
    expect((await as('viewer', 'POST', `/tasks/${theirs}/status`, { status: 'Done' })).status).toBe(403);
    expect((await as('pm', 'PUT', `/tasks/${theirs}`, { assigneeId: id.ui })).status).toBe(400);
    expect((await as('ui', 'GET', '/context')).status).toBe(403);
    expect((await call('ui', 'POST', '/tokens', { name: 'More', scopes: ['tasks:read', 'plans:import'] })).status).toBe(403);
    // read-only connection
    const read = (await call('ui', 'POST', '/tokens', { name: 'Reader', scopes: ['tasks:read'] })).body.data.token;
    expect((await callWithToken(read, 'POST', `/ai-bridge/tasks/${mine}/status`, { status: 'To Do' })).status).toBe(403);
  });
});

describe('Claude plans, the manager approves', () => {
  const plan = () => makePlan({
    issues: [
      // tasks listed before their story, and one issue without any of the newer fields
      makeIssue({ ref: 'UI', type: 'task', title: 'UI', storyRef: 'ST', dependsOn: ['BE'], prompt: 'Build UI' }),
      makeIssue({ ref: 'BE', type: 'task', title: 'BE', storyRef: 'ST', requiredRole: 'backend', endpoints: [ENDPOINT as any], instructions: '1. Go', repoUrl: '' }),
      makeIssue({ ref: 'ST', type: 'story', title: 'ST', userStory: 'As a user…', dayOffset: 0 }),
      makeIssue({ ref: 'OLD', type: 'task', title: 'OLD' }),
    ],
  });

  it('adds staff, drafts everything, and assigns nobody until approval', async () => {
    const people = { members: [{ userId: id.outsider }] };
    expect((await call('ui', 'POST', `/ai-bridge/projects/${id.OUR}/members`, people)).status).toBe(403);
    expect((await call('owner', 'POST', `/ai-bridge/projects/${id.OUR}/members`, { members: [{ userId: id.stranger }] })).status).toBe(400);
    const add = await call('owner', 'POST', `/ai-bridge/projects/${id.OUR}/members`, { members: [{ userId: id.outsider }, { userId: id.pm }] });
    expect(add.body.data).toMatchObject({ added: [{ userId: id.outsider, role: 'member' }], alreadyOnProject: [{ userId: id.pm }] });

    const send = (assignments: object) => call('owner', 'POST', `/ai-bridge/projects/${id.OUR}/plans/import`, { plan: plan(), assignments });
    expect(code(await send({ UI: id.stranger }))).toEqual([400, 'INVALID_ASSIGNEE']);
    const before = await db().issue.count();
    const run = await send({ UI: id.outsider, BE: id.dev });
    expect(run.status).toBe(201);
    expect(await db().issue.count()).toBe(before);

    const runUrl = `/projects/${id.OUR}/planner/runs/${run.body.data.id}`;
    expect((await call('owner', 'GET', runUrl)).body.data.assignments).toMatchObject({ UI: id.outsider, BE: id.dev });
    expect((await call('dev', 'POST', `${runUrl}/apply`, {})).status).toBe(403);
    expect((await call('owner', 'POST', `${runUrl}/apply`, { scheduleDaily: true })).status).toBe(200);

    const by = Object.fromEntries((await db().issue.findMany({ where: { title: { in: ['UI', 'BE', 'ST', 'OLD'] } } })).map((i) => [i.title, i]));
    expect([by.UI.parentId, by.BE.parentId, by.OLD.parentId === by.ST.parentId]).toEqual([by.ST.id, by.ST.id, true]);
    expect([by.UI.assigneeId, by.BE.assigneeId, by.ST.assigneeId]).toEqual([id.outsider, id.dev, null]);
    expect(by.ST).toMatchObject({ userStory: 'As a user…', storyPoints: null, estimatedHours: null, scheduledDate: null });
    expect(by.UI.prompt).toBe('Build UI');
    expect(by.BE).toMatchObject({ instructions: '1. Go', repoUrl: null });
    expect(JSON.parse(by.BE.endpoints)).toEqual([ENDPOINT]);
    const seen = (await call('outsider', 'GET', `/issues/${by.UI.id}`)).body.data;
    expect(seen.waitingFor[0].endpoints).toEqual([ENDPOINT]);
  });
});
