import { describe, it, expect } from 'vitest';
import { call, callWithToken, id, srv } from './apiHarness';

/** One company must never reach another company's project, and work can only go to people on the project. */

describe('Claude connection (MCP token)', () => {
  const use = (token: string, method: string, url: string, body?: unknown) => callWithToken(token, method, url, body).then(r => r.status);
  const create = async (who: string, scopes: string[]) => (await call(who, 'POST', '/tokens', { name: 'Claude', scopes })).body.data;

  it('needs a valid token', async () => {
    const t = await create('owner', ['context:read']);
    expect(await use(t.token, 'GET', '/ai-bridge/context')).toBe(200);
    expect(await use('', 'GET', '/ai-bridge/context')).toBe(401);
    expect(await use('fd_live_wrong', 'GET', '/ai-bridge/context')).toBe(401);
    // only what was ticked, and never the rest of the app
    expect(await use(t.token, 'POST', '/ai-bridge/daily/assign', {})).toBe(403);
    expect(await use(t.token, 'GET', '/projects')).toBe(401);

    await srv.prisma.apiToken.update({ where: { id: t.id }, data: { expiresAt: new Date(0) } });
    expect(await use(t.token, 'GET', '/ai-bridge/context')).toBe(401);
    await srv.prisma.apiToken.update({ where: { id: t.id }, data: { expiresAt: null } });
    expect((await call('owner', 'DELETE', `/tokens/${t.id}`)).status).toBe(200);
    expect(await use(t.token, 'GET', '/ai-bridge/context')).toBe(401);
  });

  it('lets only the MD and project managers plan, and stops when they lose the role', async () => {
    expect((await call('dev', 'POST', '/tokens', { name: 'Claude', scopes: ['context:read'] })).status).toBe(403);
    const membership = { projectId_userId: { projectId: id.OUR, userId: id.dev } };
    await srv.prisma.projectMember.update({ where: membership, data: { role: 'manager' } });
    const t = await create('dev', ['context:read']);
    expect(await use(t.token, 'GET', '/ai-bridge/context')).toBe(200);
    await srv.prisma.projectMember.update({ where: membership, data: { role: 'member' } });
    expect(await use(t.token, 'GET', '/ai-bridge/context')).toBe(403);
  });
});

describe('another company', () => {
  it.each([
    ['GET', () => `/projects/${id.OUR}`, undefined],
    ['PUT', () => `/projects/${id.OUR}`, { description: 'hacked' }],
    ['GET', () => `/projects/${id.OUR}/members`, undefined],
    ['GET', () => `/projects/${id.OUR}/test-cases`, undefined],
    ['GET', () => `/projects/${id.OUR}/planner/brief`, undefined],
    ['GET', () => `/issues/${id.issue}`, undefined],
    ['DELETE', () => `/issues/${id.issue}`, undefined],
    ['GET', () => `/issues?projectId=${id.OUR}`, undefined],
    ['GET', () => `/sprints?projectId=${id.OUR}`, undefined],
    ['GET', () => `/reports/summary?projectId=${id.OUR}`, undefined],
  ] as const)('is refused: %s (case %#)', async (method, url, body) => {
    expect((await call('stranger', method, url(), body)).status).toBe(403);
  });

  it('cannot invite someone into our project', async () => {
    const r = await call('stranger', 'POST', '/invitations', { email: 'x@example.test', projectId: id.OUR, projectRole: 'manager' });
    expect(r.status).toBe(404);
  });

  it('gets no access from an invitation that already points at our project', async () => {
    const { hashToken } = await import('../src/utils/tokens');
    await srv.prisma.invitation.create({
      data: {
        orgId: id.theirs, email: 'old@example.test', projectId: id.OUR, projectRole: 'manager',
        tokenHash: hashToken('old-invite'), invitedById: id.stranger, expiresAt: new Date(Date.now() + 60_000),
      },
    });
    const r = await call('stranger', 'POST', '/invitations/accept/old-invite', { name: 'Old', password: 'test-only-pw' });
    expect(r.status).toBeLessThan(300);
    expect(await srv.prisma.projectMember.count({ where: { projectId: id.OUR, user: { email: 'old@example.test' } } })).toBe(0);
  });

  it('cannot put recurring work, labels, sprints or subtasks across projects', async () => {
    const tpl = { projectId: id.OUR, title: 'Spam', recurrence: 'daily' };
    expect((await call('stranger', 'POST', '/daily/templates', tpl)).status).toBe(404);
    expect((await call('stranger', 'DELETE', `/projects/${id.THR}/labels/${id.OURlabel}`)).status).toBe(404);
    expect((await call('stranger', 'POST', `/issues/${id.theirIssue}/labels`, { labelId: id.OURlabel })).status).toBe(400);
    for (const ref of [{ sprintId: id.OURsprint }, { parentId: id.issue }]) {
      const r = await call('stranger', 'POST', '/issues', { projectId: id.THR, title: 'x', ...ref });
      expect(r.body.error.message).toMatch(/does not belong/);
    }
    expect((await call('stranger', 'PUT', `/issues/${id.theirIssue}`, { sprintId: id.OURsprint })).body.error.message).toMatch(/does not belong/);
    expect(await srv.prisma.label.count({ where: { id: id.OURlabel } })).toBe(1);
  });
});

describe('our own people keep their access', () => {
  it('org admin who is not a project member still manages the project', async () => {
    expect((await call('admin', 'PUT', `/projects/${id.OUR}`, { description: 'ok' })).status).toBe(200);
  });

  it('member reads but cannot edit project settings; non-member is refused', async () => {
    expect((await call('dev', 'GET', `/projects/${id.OUR}`)).status).toBe(200);
    expect((await call('dev', 'PUT', `/projects/${id.OUR}`, { description: 'no' })).status).toBe(403);
    expect((await call('outsider', 'GET', `/projects/${id.OUR}`)).status).toBe(403);
  });

  it('labels and sprints still work inside the project', async () => {
    expect((await call('owner', 'POST', `/issues/${id.issue}/labels`, { labelId: id.OURlabel })).status).toBe(201);
    expect((await call('owner', 'PUT', `/issues/${id.issue}`, { sprintId: id.OURsprint })).status).toBe(200);
  });
});

describe('assignees must be on the project', () => {
  const assign = (assigneeId: string, title: string) =>
    call('owner', 'POST', '/ai-bridge/daily/assign', {
      tasks: [{ projectId: id.OUR, title: `${title} first`, assigneeId: id.dev }, { projectId: id.OUR, title, assigneeId }],
    });

  it.each(['outsider', 'viewer', 'stranger'])('Claude cannot suggest %s, and nothing is created', async (who) => {
    const before = await srv.prisma.issue.count();
    const r = await assign(id[who], 'bad');
    expect([r.status, r.body.error.code]).toEqual([400, 'INVALID_ASSIGNEE']);
    expect(await srv.prisma.issue.count()).toBe(before);
  });

  it('Claude can suggest a project member, but nobody is assigned until it is approved', async () => {
    const r = await assign(id.dev, 'good');
    expect(r.status).toBe(201);
    const made = await srv.prisma.issue.findMany({ where: { id: { in: r.body.data.issues.map((i: any) => i.id) } } });
    expect(made.map((i) => [i.assigneeId, i.suggestedAssigneeId])).toEqual([[null, id.dev], [null, id.dev]]);

    const changes = made.map((i) => ({ issueId: i.id, assigneeId: i.suggestedAssigneeId }));
    expect((await call('dev', 'POST', '/daily/dispatch/apply', { changes })).status).toBe(403);
    expect((await call('owner', 'POST', '/daily/dispatch/apply', { changes })).status).toBe(200);
    expect(await srv.prisma.issue.count({ where: { id: { in: made.map((i) => i.id) }, assigneeId: id.dev } })).toBe(2);
  });

  it('recurring work refuses non-members, and goes unassigned if the person has left', async () => {
    const tpl = { projectId: id.OUR, title: 'Backup check', recurrence: 'daily' };
    expect((await call('owner', 'POST', '/daily/templates', { ...tpl, defaultUserId: id.outsider })).status).toBe(400);
    expect((await call('owner', 'POST', '/daily/templates', { ...tpl, defaultUserId: id.dev })).status).toBe(201);
    await srv.prisma.projectMember.deleteMany({ where: { projectId: id.OUR, userId: id.dev } });
    expect((await call('owner', 'POST', '/daily/templates/generate', {})).body.data.created).toBe(1);
    const made = await srv.prisma.issue.findFirstOrThrow({ where: { title: 'Backup check' } });
    expect(made.assigneeId).toBeNull();
  });
});

describe('login attempts', () => {
  it('are counted per visitor behind nginx, not shared by the whole company', async () => {
    const { port } = srv.server.address() as import('net').AddressInfo;
    const left = async (visitor: string) => (await fetch(`http://127.0.0.1:${port}/api/v1/auth/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Forwarded-For': visitor }, body: '{}',
    })).headers.get('ratelimit-remaining');
    expect([await left('203.0.113.1'), await left('203.0.113.1'), await left('203.0.113.2')]).toEqual(['49', '48', '49']);
    // A made-up address in front of the one nginx adds does not give a fresh limit
    expect(await left('198.51.100.9, 203.0.113.1')).toBe('47');
  });
});
