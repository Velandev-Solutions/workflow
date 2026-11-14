import { z } from 'zod';
import { prisma } from '../server';
import { route, HttpError } from '../utils/http';
import { PRIORITIES, TEST_TYPES } from '../planner/schema';

const STATUSES = ['not_run', 'passed', 'failed', 'blocked'] as const;

const stepSchema = z.object({
  action: z.string().trim().min(1).max(1000),
  expected: z.string().trim().min(1).max(1000),
});

const baseFields = {
  title: z.string().trim().min(1).max(200),
  issueId: z.string().nullish(),
  type: z.enum(TEST_TYPES),
  priority: z.enum(PRIORITIES),
  preconditions: z.string().trim().max(2000).nullish(),
  steps: z.array(stepSchema).min(1).max(30),
  expectedResult: z.string().trim().min(1).max(2000),
};

export const createTestCaseSchema = z.object({
  ...baseFields,
  type: baseFields.type.default('functional'),
  priority: baseFields.priority.default('medium'),
});
export const updateTestCaseSchema = z.object(baseFields).partial();
export const executionSchema = z.object({
  status: z.enum(['passed', 'failed', 'blocked']),
  notes: z.string().trim().max(2000).nullish(),
});

type Row = Awaited<ReturnType<typeof prisma.testCase.findFirstOrThrow>>;

function view(tc: Row & { issue?: { id: string; issueNumber: number; title: string } | null }) {
  return {
    id: tc.id, projectId: tc.projectId, issueId: tc.issueId, issue: tc.issue ?? null, title: tc.title, type: tc.type,
    priority: tc.priority, preconditions: tc.preconditions, steps: safeSteps(tc.steps), expectedResult: tc.expectedResult,
    status: tc.status, source: tc.source, lastRunAt: tc.lastRunAt, lastRunBy: tc.lastRunBy, createdAt: tc.createdAt,
  };
}

function safeSteps(raw: string): Array<{ action: string; expected: string }> {
  try {
    const v = JSON.parse(raw);
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

async function assertIssueInProject(issueId: string | null | undefined, projectId: string) {
  if (!issueId) return;
  const issue = await prisma.issue.findFirst({ where: { id: issueId, projectId }, select: { id: true } });
  if (!issue) throw new HttpError(400, 'INVALID_ISSUE', 'That issue does not belong to this project.');
}

const ISSUE_SELECT = { select: { id: true, issueNumber: true, title: true } } as const;

export class TestCasesController {
  static list = route(async (req, res) => {
    const q = req.query;
    const where: any = { projectId: req.params.id };
    if (q.issueId) where.issueId = String(q.issueId);
    if (q.status && (STATUSES as readonly string[]).includes(String(q.status))) where.status = String(q.status);
    if (q.type && (TEST_TYPES as readonly string[]).includes(String(q.type))) where.type = String(q.type);
    if (q.search) where.title = { contains: String(q.search).slice(0, 100) };

    const rows = await prisma.testCase.findMany({
      where,
      include: { issue: ISSUE_SELECT },
      orderBy: [{ createdAt: 'asc' }],
      take: 1000,
    });
    res.json({ data: rows.map(view), meta: { total: rows.length } });
  });

  static summary = route(async (req, res) => {
    const grouped = await prisma.testCase.groupBy({
      by: ['status'],
      where: { projectId: req.params.id },
      _count: { _all: true },
    });
    const byStatus: Record<string, number> = { not_run: 0, passed: 0, failed: 0, blocked: 0 };
    for (const g of grouped) byStatus[g.status] = g._count._all;
    const total = Object.values(byStatus).reduce((a, b) => a + b, 0);
    const executed = total - byStatus.not_run;
    res.json({
      data: { total, byStatus, passRate: executed ? Math.round((byStatus.passed / executed) * 100) : null },
    });
  });

  static create = route(async (req, res) => {
    const input = createTestCaseSchema.parse(req.body);
    await assertIssueInProject(input.issueId, req.params.id);
    const tc = await prisma.testCase.create({
      data: {
        projectId: req.params.id, issueId: input.issueId || null, title: input.title, type: input.type,
        priority: input.priority, preconditions: input.preconditions || null, steps: JSON.stringify(input.steps),
        expectedResult: input.expectedResult, createdBy: req.user!.id,
      },
      include: { issue: ISSUE_SELECT },
    });
    res.status(201).json({ data: view(tc) });
  });

  static update = route(async (req, res) => {
    const input = updateTestCaseSchema.parse(req.body);
    const existing = await prisma.testCase.findUniqueOrThrow({ where: { id: req.params.id } });
    if ('issueId' in input) await assertIssueInProject(input.issueId, existing.projectId);

    const tc = await prisma.testCase.update({
      where: { id: req.params.id },
      data: {
        ...(input.title !== undefined && { title: input.title }),
        ...('issueId' in input && { issueId: input.issueId || null }),
        ...(input.type !== undefined && { type: input.type }),
        ...(input.priority !== undefined && { priority: input.priority }),
        ...('preconditions' in input && { preconditions: input.preconditions || null }),
        ...(input.steps !== undefined && { steps: JSON.stringify(input.steps) }),
        ...(input.expectedResult !== undefined && { expectedResult: input.expectedResult }),
      },
      include: { issue: ISSUE_SELECT },
    });
    res.json({ data: view(tc) });
  });

  static remove = route(async (req, res) => {
    await prisma.testCase.delete({ where: { id: req.params.id } });
    res.json({ data: { success: true } });
  });

  /** Record a run result: updates the case's current status and keeps the history. */
  static execute = route(async (req, res) => {
    const input = executionSchema.parse(req.body);
    const [execution, tc] = await prisma.$transaction([
      prisma.testExecution.create({
        data: { testCaseId: req.params.id, status: input.status, notes: input.notes || null, executedBy: req.user!.id },
      }),
      prisma.testCase.update({
        where: { id: req.params.id },
        data: { status: input.status, lastRunAt: new Date(), lastRunBy: req.user!.id },
        include: { issue: ISSUE_SELECT },
      }),
    ]);
    res.status(201).json({ data: { execution, testCase: view(tc) } });
  });

  static executions = route(async (req, res) => {
    const rows = await prisma.testExecution.findMany({
      where: { testCaseId: req.params.id },
      orderBy: { createdAt: 'desc' },
      take: 50,
      include: { executor: { select: { id: true, name: true } } },
    });
    res.json({ data: rows });
  });
}
