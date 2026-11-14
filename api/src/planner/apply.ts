import { randomUUID } from 'crypto';
import type { PrismaClient } from '@prisma/client';
import type { Plan, PlanIssue } from './schema';

/**
 * Writes an approved plan into the project: sprints, epics, issues, dependency links and
 * test cases, all in one transaction. Takes the Prisma client as a parameter (no import of
 * the server module) so it can be exercised against a throwaway database in tests.
 */

export type ApplyErrorCode = 'NOT_READY' | 'INVALID_ASSIGNEE' | 'NOTHING_TO_APPLY';

export class ApplyError extends Error {
  constructor(public code: ApplyErrorCode, message: string) {
    super(message);
    this.name = 'ApplyError';
  }
}

export interface ApplyOptions {
  runId: string;
  projectId: string;
  actorId: string;
  startDate: Date;
  sprintLengthDays: number;
  /** issue ref → userId | null (already merged: Claude-suggested + manager overrides) */
  assignments: Record<string, string | null>;
  excludedRefs: string[];
}

export interface ApplyResult {
  sprints: number;
  epics: number;
  issues: number;
  testCases: number;
  links: number;
  /** userId → what they were given, used for one summary notification each */
  perAssignee: Record<string, { issues: number; points: number }>;
}

const ASSIGNABLE_ROLES = new Set(['owner', 'manager', 'member']);
const PRIORITY_RANK: Record<string, number> = { critical: 0, high: 1, medium: 2, low: 3 };
const DAY_MS = 86_400_000;

export function composeDescription(issue: PlanIssue): string {
  const parts = [issue.description.trim()];
  if (issue.acceptanceCriteria.length) {
    parts.push('## Acceptance criteria', issue.acceptanceCriteria.map((c) => `- [ ] ${c}`).join('\n'));
  }
  if (issue.designNotes.trim()) parts.push('## Design notes', issue.designNotes.trim());
  return parts.join('\n\n');
}

export async function applyPlan(db: PrismaClient, plan: Plan, opts: ApplyOptions): Promise<ApplyResult> {
  const excluded = new Set(opts.excludedRefs);
  const issues = plan.issues.filter((i) => !excluded.has(i.ref));
  if (issues.length === 0) throw new ApplyError('NOTHING_TO_APPLY', 'Every issue was excluded — nothing to create.');

  // Keep only sprints/epics that still have work, preserving plan order
  const usedSprintRefs = new Set(issues.map((i) => i.sprintRef).filter((r): r is string => r !== null));
  const sprints = plan.sprints.filter((s) => usedSprintRefs.has(s.ref));
  const usedEpicRefs = new Set(issues.map((i) => i.epicRef).filter((r): r is string => r !== null));
  const epics = plan.epics.filter((e) => usedEpicRefs.has(e.ref));
  const keptRefs = new Set(issues.map((i) => i.ref));

  return db.$transaction(
    async (tx) => {
      // Claim the run first: if two managers click Apply, exactly one wins
      const claimed = await tx.planRun.updateMany({
        where: { id: opts.runId, projectId: opts.projectId, status: 'ready' },
        data: { status: 'applied', appliedAt: new Date() },
      });
      if (claimed.count !== 1) throw new ApplyError('NOT_READY', 'This plan has already been applied or is no longer available.');

      // Every assignee must still be a non-viewer member of this project
      const assigneeIds = [...new Set(issues.map((i) => opts.assignments[i.ref]).filter((v): v is string => !!v))];
      if (assigneeIds.length) {
        const members = await tx.projectMember.findMany({
          where: { projectId: opts.projectId, userId: { in: assigneeIds } },
          select: { userId: true, role: true },
        });
        const ok = new Set(members.filter((m) => ASSIGNABLE_ROLES.has(m.role)).map((m) => m.userId));
        const bad = assigneeIds.filter((id) => !ok.has(id));
        if (bad.length) throw new ApplyError('INVALID_ASSIGNEE', 'One or more assignees are not members of this project.');
      }

      // Default "To Do" status, as IssueService does
      let todo = await tx.issueStatus.findFirst({
        where: { projectId: opts.projectId, category: 'todo' },
        orderBy: { position: 'asc' },
      });
      if (!todo) {
        const count = await tx.issueStatus.count({ where: { projectId: opts.projectId } });
        todo = await tx.issueStatus.create({
          data: { projectId: opts.projectId, name: 'To Do', color: '#6B7280', category: 'todo', position: count, isDefault: true },
        });
      }

      // Never reuse an issue number, even if the counter is stale
      const [project, maxIssue] = await Promise.all([
        tx.project.findUniqueOrThrow({ where: { id: opts.projectId }, select: { issueCounter: true } }),
        tx.issue.findFirst({ where: { projectId: opts.projectId }, orderBy: { issueNumber: 'desc' }, select: { issueNumber: true } }),
      ]);
      let counter = Math.max(project.issueCounter, maxIssue?.issueNumber ?? 0);

      // Sprints, laid out back to back from the chosen start date
      const sprintIds = new Map<string, string>();
      const sprintRows = sprints.map((s, idx) => {
        const id = randomUUID();
        sprintIds.set(s.ref, id);
        const start = new Date(opts.startDate.getTime() + idx * opts.sprintLengthDays * DAY_MS);
        const end = new Date(start.getTime() + (opts.sprintLengthDays - 1) * DAY_MS);
        return {
          id, projectId: opts.projectId, name: s.name, goal: s.goal, status: 'planning',
          startDate: start, endDate: end, createdBy: opts.actorId,
        };
      });
      if (sprintRows.length) await tx.sprint.createMany({ data: sprintRows });

      // Epics (as issues of type "epic"), numbered before their children
      const epicIds = new Map<string, string>();
      const epicRows = epics.map((e) => {
        const id = randomUUID();
        epicIds.set(e.ref, id);
        const childPriorities = issues.filter((i) => i.epicRef === e.ref).map((i) => PRIORITY_RANK[i.priority] ?? 3);
        const best = Object.entries(PRIORITY_RANK).find(([, rank]) => rank === Math.min(...childPriorities))?.[0] ?? 'medium';
        return {
          id, projectId: opts.projectId, issueNumber: ++counter, title: e.title,
          description: e.description || null, type: 'epic', priority: best, statusId: todo!.id, reporterId: opts.actorId,
        };
      });
      if (epicRows.length) await tx.issue.createMany({ data: epicRows });

      // Issues
      const issueIds = new Map<string, string>();
      const perAssignee: ApplyResult['perAssignee'] = {};
      const issueRows = issues.map((i) => {
        const id = randomUUID();
        issueIds.set(i.ref, id);
        const assigneeId = opts.assignments[i.ref] ?? null;
        if (assigneeId) {
          const a = (perAssignee[assigneeId] ??= { issues: 0, points: 0 });
          a.issues += 1;
          a.points += i.storyPoints;
        }
        return {
          id, projectId: opts.projectId, issueNumber: ++counter, title: i.title,
          description: composeDescription(i), type: i.type, priority: i.priority, statusId: todo!.id,
          assigneeId, reporterId: opts.actorId,
          sprintId: i.sprintRef ? sprintIds.get(i.sprintRef) ?? null : null,
          parentId: i.epicRef ? epicIds.get(i.epicRef) ?? null : null,
          storyPoints: i.storyPoints,
        };
      });
      await tx.issue.createMany({ data: issueRows });

      // Dependencies: the prerequisite "blocks" the dependent issue
      const linkRows = issues.flatMap((i) =>
        i.dependsOn
          .filter((dep) => keptRefs.has(dep))
          .map((dep) => ({
            sourceIssueId: issueIds.get(dep)!, targetIssueId: issueIds.get(i.ref)!, linkType: 'blocks', createdBy: opts.actorId,
          })),
      );
      if (linkRows.length) await tx.issueLink.createMany({ data: linkRows });

      // Test cases attached to their issues
      const testRows = issues.flatMap((i) =>
        i.testCases.map((t) => ({
          projectId: opts.projectId, issueId: issueIds.get(i.ref)!, title: t.title, type: t.type, priority: t.priority,
          preconditions: t.preconditions.trim() || null, steps: JSON.stringify(t.steps), expectedResult: t.expectedResult,
          source: 'ai', createdBy: opts.actorId,
        })),
      );
      if (testRows.length) await tx.testCase.createMany({ data: testRows });

      await tx.project.update({ where: { id: opts.projectId }, data: { issueCounter: counter } });

      return {
        sprints: sprintRows.length, epics: epicRows.length, issues: issueRows.length,
        testCases: testRows.length, links: linkRows.length, perAssignee,
      };
    },
    { timeout: 60_000, maxWait: 10_000 },
  );
}
