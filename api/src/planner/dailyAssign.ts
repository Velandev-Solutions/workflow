/**
 * Deterministic daily work assignment.
 *
 * Assigns open IT tasks for a single calendar day (YYYY-MM-DD) to available
 * project members using skill fit, project membership, remaining daily hours,
 * priority, and carry-over age. Pure function — zero DB/LLM dependencies so
 * it is fast, repeatable, explainable, and easy to unit-test.
 */

export type AvailabilityStatus = 'available' | 'wfh' | 'half_day' | 'leave';

export interface DailyAssignee {
  userId: string;
  name: string;
  projectIds: string[];
  skills: string[];
  status: AvailabilityStatus;
  availableHours: number;       // net hours usable today (0 when leave)
  alreadyAssignedHours: number; // hours already committed on this date outside this batch
}

export interface DailyAssignable {
  id: string;
  projectId: string;
  title: string;
  requiredSkill: string | null;
  estimatedHours: number;
  priority: string;
  carryOverCount: number;
  dueDate: string | null; // ISO or YYYY-MM-DD
  preferredAssigneeId?: string | null;
}

export interface DailyAssignDecision {
  issueId: string;
  userId: string | null;
  reason: string;
  overloaded: boolean;
}

export interface DailyAssignResult {
  assignments: DailyAssignDecision[];
  warnings: string[];
}

const PRIORITY_RANK: Record<string, number> = {
  critical: 0,
  high: 1,
  medium: 2,
  low: 3,
  none: 4,
};

const byCodePoint = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

type Fit = 'specialist' | 'generalist' | 'none';

function fitFor(member: DailyAssignee, requiredSkill: string | null, anyoneTagged: boolean): Fit {
  if (member.status === 'leave' || member.availableHours <= 0) return 'none';
  const role = (requiredSkill || '').trim().toLowerCase();
  if (!role || role === 'other' || !anyoneTagged) return 'specialist';
  const s = new Set(member.skills.map((x) => x.toLowerCase()));
  if (s.has(role)) return 'specialist';
  if ((role === 'frontend' || role === 'backend') && s.has('fullstack')) return 'specialist';
  if (role === 'fullstack' && s.has('frontend') && s.has('backend')) return 'specialist';
  // Untagged members act as generalists when no specialist has remaining capacity
  if (s.size === 0) return 'generalist';
  return 'none';
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

export function assignDailyWork(
  tasks: DailyAssignable[],
  members: DailyAssignee[],
  opts: { allowOverflow?: boolean; excludeUserIds?: string[] } = {},
): DailyAssignResult {
  const allowOverflow = opts.allowOverflow ?? true;
  const excluded = new Set(opts.excludeUserIds ?? []);
  const warnings: string[] = [];
  const assignments: DailyAssignDecision[] = [];

  const activePool = members.filter(
    (m) => !excluded.has(m.userId) && m.status !== 'leave' && m.availableHours > 0,
  );

  if (tasks.length === 0) {
    return { assignments: [], warnings: [] };
  }

  if (activePool.length === 0) {
    warnings.push('No available team members today — all tasks were left unassigned.');
    return {
      assignments: tasks.map((t) => ({
        issueId: t.id,
        userId: null,
        reason: 'No available team members today',
        overloaded: false,
      })),
      warnings,
    };
  }

  const anyoneTagged = activePool.some((m) => m.skills.length > 0);
  if (!anyoneTagged) {
    warnings.push('No team member has skills configured, so work is balanced by available hours.');
  }

  // Track running hours per member
  const usedHours = new Map<string, number>();
  for (const m of activePool) usedHours.set(m.userId, Math.max(0, m.alreadyAssignedHours));

  const sorted = [...tasks].sort((a, b) => {
    const pDiff = (PRIORITY_RANK[a.priority] ?? 9) - (PRIORITY_RANK[b.priority] ?? 9);
    if (pDiff !== 0) return pDiff;
    if (b.carryOverCount !== a.carryOverCount) return b.carryOverCount - a.carryOverCount;
    const da = a.dueDate ?? '9999-12-31';
    const db = b.dueDate ?? '9999-12-31';
    if (da !== db) return byCodePoint(da, db);
    if (b.estimatedHours !== a.estimatedHours) return b.estimatedHours - a.estimatedHours;
    return byCodePoint(a.id, b.id);
  });

  const overloadedMembers = new Set<string>();
  const noSkillCounts = new Map<string, number>();
  let noProjectMemberCount = 0;

  for (const task of sorted) {
    const est = Math.max(0.25, task.estimatedHours > 0 ? task.estimatedHours : 1);
    const projectMembers = activePool.filter((m) => m.projectIds.includes(task.projectId));

    if (projectMembers.length === 0) {
      noProjectMemberCount += 1;
      assignments.push({
        issueId: task.id,
        userId: null,
        reason: 'No available member belongs to this project',
        overloaded: false,
      });
      continue;
    }

    const ratio = (m: DailyAssignee) => (usedHours.get(m.userId) ?? 0) / m.availableHours;
    const hasRoom = (m: DailyAssignee) => (usedHours.get(m.userId) ?? 0) + est <= m.availableHours + 1e-6;
    const pickLeastLoaded = (pool: DailyAssignee[]) =>
      [...pool].sort(
        (a, b) =>
          ratio(a) - ratio(b) ||
          (usedHours.get(a.userId) ?? 0) - (usedHours.get(b.userId) ?? 0) ||
          byCodePoint(a.userId, b.userId),
      )[0];

    const fits = projectMembers.map((m) => ({ m, fit: fitFor(m, task.requiredSkill, anyoneTagged) }));
    const specialists = fits.filter((f) => f.fit === 'specialist').map((f) => f.m);
    const generalists = fits.filter((f) => f.fit === 'generalist').map((f) => f.m);

    if (specialists.length === 0 && generalists.length === 0) {
      const skill = task.requiredSkill || 'unspecified';
      noSkillCounts.set(skill, (noSkillCounts.get(skill) ?? 0) + 1);
      assignments.push({
        issueId: task.id,
        userId: null,
        reason: `No available project member has the "${skill}" skill`,
        overloaded: false,
      });
      continue;
    }

    let chosen: DailyAssignee | null = null;
    let fitLabel = 'generalist';
    let overloaded = false;

    // Honour preferred owner if eligible, has room, and matches skill
    if (task.preferredAssigneeId) {
      const prefSpec = specialists.find((m) => m.userId === task.preferredAssigneeId && hasRoom(m));
      const prefGen = generalists.find((m) => m.userId === task.preferredAssigneeId && hasRoom(m));
      if (prefSpec) {
        chosen = prefSpec;
        fitLabel = task.requiredSkill ? `preferred + ${task.requiredSkill}` : 'preferred owner';
      } else if (prefGen) {
        chosen = prefGen;
        fitLabel = 'preferred owner';
      }
    }

    if (!chosen) {
      const specWithRoom = specialists.filter(hasRoom);
      const genWithRoom = generalists.filter(hasRoom);
      if (specWithRoom.length) {
        chosen = pickLeastLoaded(specWithRoom);
        fitLabel = task.requiredSkill && task.requiredSkill !== 'other'
          ? `matched "${task.requiredSkill}"`
          : 'balanced capacity';
      } else if (genWithRoom.length) {
        chosen = pickLeastLoaded(genWithRoom);
        fitLabel = 'generalist fallback';
      } else if (allowOverflow) {
        chosen = pickLeastLoaded(specialists.length ? specialists : generalists);
        overloaded = true;
        overloadedMembers.add(chosen.name);
        fitLabel = specialists.length
          ? `matched "${task.requiredSkill || 'general'}" (over capacity)`
          : 'generalist fallback (over capacity)';
      }
    }

    if (!chosen) {
      assignments.push({
        issueId: task.id,
        userId: null,
        reason: 'All matching members are at full daily capacity',
        overloaded: false,
      });
      continue;
    }

    const before = usedHours.get(chosen.userId) ?? 0;
    const after = round1(before + est);
    usedHours.set(chosen.userId, after);

    assignments.push({
      issueId: task.id,
      userId: chosen.userId,
      reason: `${fitLabel} · ${after}/${round1(chosen.availableHours)}h`,
      overloaded,
    });
  }

  if (noProjectMemberCount > 0) {
    warnings.push(
      `${noProjectMemberCount} task(s) left unassigned — no available team member belongs to their project.`,
    );
  }
  for (const [skill, count] of noSkillCounts) {
    warnings.push(`${count} "${skill}" task(s) left unassigned — no available project member has that skill.`);
  }
  if (overloadedMembers.size > 0) {
    warnings.push(`Over daily capacity: ${[...overloadedMembers].join(', ')}. Consider shifting work to tomorrow.`);
  }

  return { assignments, warnings };
}

/** Redistribute an absent member's unfinished daily tasks among remaining available members. */
export function rebalanceAbsentTasks(
  absentUserId: string,
  tasksToReassign: DailyAssignable[],
  members: DailyAssignee[],
  opts: { allowOverflow?: boolean } = {},
): DailyAssignResult {
  return assignDailyWork(tasksToReassign, members, {
    allowOverflow: opts.allowOverflow ?? true,
    excludeUserIds: [absentUserId],
  });
}
