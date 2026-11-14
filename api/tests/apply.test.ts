import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { execSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { PrismaClient } from '@prisma/client';
import { applyPlan, ApplyError, ApplyOptions } from '../src/planner/apply';
import { makePlan, makeIssue } from './fixtures';

/**
 * Integration test: runs against a real SQLite database created from schema.prisma in a temp
 * directory, so the committed dev.db is never touched.
 */
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'flowdesk-apply-'));
const dbUrl = `file:${path.join(dir, 'test.db').replace(/\\/g, '/')}`;
let db: PrismaClient;

beforeAll(() => {
  execSync('npx prisma db push --skip-generate --force-reset', {
    cwd: path.resolve(__dirname, '..'),
    env: { ...process.env, DATABASE_URL: dbUrl },
    stdio: 'pipe',
  });
  db = new PrismaClient({ datasources: { db: { url: dbUrl } } });
});

afterAll(async () => {
  await db?.$disconnect();
  fs.rmSync(dir, { recursive: true, force: true });
});

interface World { projectId: string; runId: string; owner: string; dev: string; viewer: string; outsider: string }

async function seed(): Promise<World> {
  // Fully reset between tests
  for (const t of [
    'testExecution', 'testCase', 'issueLink', 'issue', 'sprint', 'issueStatus', 'planRun', 'briefScreenshot',
    'projectBrief', 'projectMember', 'project', 'orgMember', 'organization', 'user',
  ] as const) {
    await (db as any)[t].deleteMany();
  }
  const mkUser = (n: string) =>
    db.user.create({ data: { email: `${n}@x.test`, passwordHash: 'x', name: n } });
  const [owner, dev, viewer, outsider] = await Promise.all(['owner', 'dev', 'viewer', 'outsider'].map(mkUser));
  const org = await db.organization.create({ data: { name: 'Org', slug: 'org' } });
  const project = await db.project.create({
    data: { orgId: org.id, name: 'P', key: 'P', createdBy: owner.id },
  });
  await db.projectMember.createMany({
    data: [
      { projectId: project.id, userId: owner.id, role: 'owner' },
      { projectId: project.id, userId: dev.id, role: 'member' },
      { projectId: project.id, userId: viewer.id, role: 'viewer' },
    ],
  });
  await db.issueStatus.create({
    data: { projectId: project.id, name: 'To Do', color: '#000', category: 'todo', position: 0, isDefault: true },
  });
  const brief = await db.projectBrief.create({
    data: { projectId: project.id, prompt: 'Build it', createdBy: owner.id },
  });
  const run = await db.planRun.create({
    data: { projectId: project.id, briefId: brief.id, model: 'm', status: 'ready', createdBy: owner.id },
  });
  return { projectId: project.id, runId: run.id, owner: owner.id, dev: dev.id, viewer: viewer.id, outsider: outsider.id };
}

let w: World;
beforeEach(async () => { w = await seed(); });

const opts = (over: Partial<ApplyOptions> = {}): ApplyOptions => ({
  runId: w.runId,
  projectId: w.projectId,
  actorId: w.owner,
  startDate: new Date('2026-01-05T00:00:00Z'),
  sprintLengthDays: 14,
  assignments: {},
  excludedRefs: [],
  ...over,
});

describe('applyPlan', () => {
  it('creates sprints, epics, issues, links and test cases', async () => {
    const plan = makePlan();
    const result = await applyPlan(db, plan, opts({ assignments: { T1: w.dev, T2: w.owner } }));

    expect(result).toMatchObject({ sprints: 2, epics: 1, issues: 2, testCases: 2, links: 1 });

    const issues = await db.issue.findMany({ where: { projectId: w.projectId }, orderBy: { issueNumber: 'asc' } });
    expect(issues.map((i) => i.type)).toEqual(['epic', 'story', 'story']);
    // numbers are contiguous, epic first
    expect(issues.map((i) => i.issueNumber)).toEqual([1, 2, 3]);

    const [epic, t1, t2] = issues;
    expect(t1.parentId).toBe(epic.id);
    expect(t2.parentId).toBe(epic.id);
    expect(t1.assigneeId).toBe(w.dev);
    expect(t2.assigneeId).toBe(w.owner);
    expect(t1.reporterId).toBe(w.owner);
    expect(t1.storyPoints).toBe(3);

    // description carries acceptance criteria as a checklist
    expect(t1.description).toContain('## Acceptance criteria');
    expect(t1.description).toContain('- [ ] User can sign in with email and password');

    // counter advanced so the next manually created issue gets #4
    const project = await db.project.findUniqueOrThrow({ where: { id: w.projectId } });
    expect(project.issueCounter).toBe(3);

    // dependency: T1 blocks T2
    const link = await db.issueLink.findFirstOrThrow({ where: {} });
    expect(link).toMatchObject({ sourceIssueId: t1.id, targetIssueId: t2.id, linkType: 'blocks' });

    // test cases are attached with parsed steps
    const cases = await db.testCase.findMany({ where: { issueId: t1.id } });
    expect(cases).toHaveLength(1);
    expect(cases[0]).toMatchObject({ source: 'ai', status: 'not_run', createdBy: w.owner });
    expect(JSON.parse(cases[0].steps)).toEqual([
      { action: 'Enter valid email and password and submit', expected: 'User lands on the dashboard' },
    ]);

    // run is marked applied
    const run = await db.planRun.findUniqueOrThrow({ where: { id: w.runId } });
    expect(run.status).toBe('applied');
    expect(run.appliedAt).not.toBeNull();
  });

  it('lays sprints out back to back from the start date', async () => {
    await applyPlan(db, makePlan(), opts());
    const sprints = await db.sprint.findMany({ where: { projectId: w.projectId }, orderBy: { startDate: 'asc' } });
    expect(sprints.map((s) => s.name)).toEqual(['Sprint 1', 'Sprint 2']);
    expect(sprints[0].startDate!.toISOString()).toBe('2026-01-05T00:00:00.000Z');
    expect(sprints[0].endDate!.toISOString()).toBe('2026-01-18T00:00:00.000Z');
    expect(sprints[1].startDate!.toISOString()).toBe('2026-01-19T00:00:00.000Z');
    expect(sprints.every((s) => s.status === 'planning')).toBe(true);
  });

  it('reports a per-assignee summary for notifications', async () => {
    const result = await applyPlan(db, makePlan(), opts({ assignments: { T1: w.dev, T2: w.dev } }));
    expect(result.perAssignee).toEqual({ [w.dev]: { issues: 2, points: 6 } });
  });

  it('refuses to apply the same plan twice and creates no duplicates', async () => {
    await applyPlan(db, makePlan(), opts());
    const before = await db.issue.count();
    await expect(applyPlan(db, makePlan(), opts())).rejects.toMatchObject({ code: 'NOT_READY' });
    expect(await db.issue.count()).toBe(before);
  });

  it('refuses a plan that is not in the ready state', async () => {
    await db.planRun.update({ where: { id: w.runId }, data: { status: 'discarded' } });
    await expect(applyPlan(db, makePlan(), opts())).rejects.toBeInstanceOf(ApplyError);
    expect(await db.issue.count()).toBe(0);
  });

  it('rolls everything back when an assignee is a viewer', async () => {
    await expect(applyPlan(db, makePlan(), opts({ assignments: { T1: w.viewer } }))).rejects.toMatchObject({
      code: 'INVALID_ASSIGNEE',
    });
    expect(await db.issue.count()).toBe(0);
    expect(await db.sprint.count()).toBe(0);
    expect(await db.testCase.count()).toBe(0);
    // the claim was rolled back too, so the manager can fix the assignee and retry
    expect((await db.planRun.findUniqueOrThrow({ where: { id: w.runId } })).status).toBe('ready');
    await expect(applyPlan(db, makePlan(), opts({ assignments: { T1: w.dev } }))).resolves.toBeTruthy();
  });

  it('rejects an assignee who is not on the project', async () => {
    await expect(applyPlan(db, makePlan(), opts({ assignments: { T1: w.outsider } }))).rejects.toMatchObject({
      code: 'INVALID_ASSIGNEE',
    });
    expect(await db.issue.count()).toBe(0);
  });

  it('skips excluded issues, their links, and empty epics and sprints', async () => {
    const plan = makePlan({
      epics: [
        { ref: 'E1', title: 'Auth', description: '' },
        { ref: 'E2', title: 'Profile', description: '' },
      ],
      issues: [
        makeIssue({ ref: 'T1', sprintRef: 'S1', epicRef: 'E1' }),
        makeIssue({ ref: 'T2', sprintRef: 'S2', epicRef: 'E2', dependsOn: ['T1'] }),
      ],
    });
    const result = await applyPlan(db, plan, opts({ excludedRefs: ['T2'] }));
    expect(result).toMatchObject({ sprints: 1, epics: 1, issues: 1, links: 0 });
    expect((await db.sprint.findMany()).map((s) => s.name)).toEqual(['Sprint 1']);
    expect((await db.issue.findMany({ where: { type: 'epic' } })).map((e) => e.title)).toEqual(['Auth']);
  });

  it('closes sprint gaps: the remaining sprints start immediately after each other', async () => {
    const plan = makePlan({
      sprints: [
        { ref: 'S1', name: 'One', goal: 'g' },
        { ref: 'S2', name: 'Two', goal: 'g' },
        { ref: 'S3', name: 'Three', goal: 'g' },
      ],
      issues: [
        makeIssue({ ref: 'A', sprintRef: 'S1' }),
        makeIssue({ ref: 'B', sprintRef: 'S2' }),
        makeIssue({ ref: 'C', sprintRef: 'S3' }),
      ],
    });
    await applyPlan(db, plan, opts({ excludedRefs: ['B'] }));
    const sprints = await db.sprint.findMany({ orderBy: { startDate: 'asc' } });
    expect(sprints.map((s) => s.name)).toEqual(['One', 'Three']);
    expect(sprints[1].startDate!.toISOString()).toBe('2026-01-19T00:00:00.000Z');
  });

  it('puts unscheduled issues in the backlog', async () => {
    const plan = makePlan({ issues: [makeIssue({ ref: 'A', sprintRef: null })] });
    await applyPlan(db, plan, opts());
    const issue = await db.issue.findFirstOrThrow({ where: { type: 'story' } });
    expect(issue.sprintId).toBeNull();
  });

  it('never reuses an issue number when the project counter is stale', async () => {
    const todo = await db.issueStatus.findFirstOrThrow({ where: { projectId: w.projectId } });
    await db.issue.create({
      data: { projectId: w.projectId, issueNumber: 7, title: 'old', statusId: todo.id, reporterId: w.owner },
    });
    // counter still says 0
    await applyPlan(db, makePlan(), opts());
    const numbers = (await db.issue.findMany({ orderBy: { issueNumber: 'asc' } })).map((i) => i.issueNumber);
    expect(numbers).toEqual([7, 8, 9, 10]);
  });

  it('fails clearly when every issue is excluded', async () => {
    await expect(applyPlan(db, makePlan(), opts({ excludedRefs: ['T1', 'T2'] }))).rejects.toMatchObject({
      code: 'NOTHING_TO_APPLY',
    });
    expect((await db.planRun.findUniqueOrThrow({ where: { id: w.runId } })).status).toBe('ready');
  });

  it('creates a To Do status if the project has none', async () => {
    await db.issueStatus.deleteMany();
    await applyPlan(db, makePlan(), opts());
    expect(await db.issueStatus.count({ where: { category: 'todo' } })).toBe(1);
  });

  it('applies a large plan within the transaction window', async () => {
    const issues = Array.from({ length: 100 }, (_, i) => makeIssue({ ref: `T${i}`, sprintRef: 'S1' }));
    const started = Date.now();
    const result = await applyPlan(db, makePlan({ issues }), opts());
    expect(result.issues).toBe(100);
    expect(result.testCases).toBe(100);
    expect(Date.now() - started).toBeLessThan(15_000);
  });
});
