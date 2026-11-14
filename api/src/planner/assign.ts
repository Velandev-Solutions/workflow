/**
 * Deterministic work assignment.
 *
 * Claude says what skill each task needs; this module decides WHO does it. Keeping it out of
 * the model makes assignment explainable, repeatable and testable — and means a hallucinated
 * user id can never reach the database.
 */

export interface Assignee {
  userId: string;
  name: string;
  skills: string[];
  capacityPoints: number; // story points per sprint
}

export interface Assignable {
  ref: string;
  requiredRole: string;
  storyPoints: number;
  sprintRef: string | null;
  priority: string;
}

export interface AssignResult {
  /** issue ref → userId, or null when nobody suitable exists */
  assignments: Record<string, string | null>;
  warnings: string[];
}

const byCodePoint = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

const PRIORITY_RANK: Record<string, number> = { critical: 0, high: 1, medium: 2, low: 3, none: 4 };

type Fit = 'specialist' | 'generalist' | 'none';

function fitFor(member: Assignee, role: string, anyoneTagged: boolean): Fit {
  if (member.capacityPoints <= 0) return 'none';
  if (role === 'other' || !anyoneTagged) return 'specialist';
  const s = new Set(member.skills);
  if (s.has(role)) return 'specialist';
  if ((role === 'frontend' || role === 'backend') && s.has('fullstack')) return 'specialist';
  if (role === 'fullstack' && s.has('frontend') && s.has('backend')) return 'specialist';
  // Untagged members are treated as generalists: used only when no specialist has room
  if (member.skills.length === 0) return 'generalist';
  return 'none';
}

export function assignIssues(issues: Assignable[], members: Assignee[], sprintOrder: string[]): AssignResult {
  const warnings: string[] = [];
  const assignments: Record<string, string | null> = {};

  if (members.length === 0) {
    for (const i of issues) assignments[i.ref] = null;
    warnings.push('No assignable members on this project (viewers cannot be assigned work) — all issues are unassigned');
    return { assignments, warnings };
  }

  const anyoneTagged = members.some((m) => m.skills.length > 0);
  if (!anyoneTagged) {
    warnings.push('No member has skills set, so work is spread evenly. Add skills on the Team page for role-based assignment');
  }

  const sprintIdx = new Map(sprintOrder.map((r, i) => [r, i]));
  const order = (ref: string | null) => (ref === null ? Number.MAX_SAFE_INTEGER : sprintIdx.get(ref) ?? Number.MAX_SAFE_INTEGER);

  const sorted = [...issues].sort(
    (a, b) =>
      order(a.sprintRef) - order(b.sprintRef) ||
      (PRIORITY_RANK[a.priority] ?? 9) - (PRIORITY_RANK[b.priority] ?? 9) ||
      b.storyPoints - a.storyPoints ||
      byCodePoint(a.ref, b.ref),
  );

  const sprintLoad = new Map<string, number>(); // `${userId}|${sprint}` → points
  const totalLoad = new Map<string, number>();
  const key = (userId: string, sprintRef: string | null) => `${userId}|${sprintRef ?? '~backlog'}`;
  const get = (m: Map<string, number>, k: string) => m.get(k) ?? 0;

  const overCapacity = new Set<string>();
  const unassignedRoles = new Map<string, number>();

  for (const issue of sorted) {
    const fits = members.map((m) => ({ m, fit: fitFor(m, issue.requiredRole, anyoneTagged) }));
    const specialists = fits.filter((f) => f.fit === 'specialist').map((f) => f.m);
    const generalists = fits.filter((f) => f.fit === 'generalist').map((f) => f.m);

    if (specialists.length === 0 && generalists.length === 0) {
      assignments[issue.ref] = null;
      unassignedRoles.set(issue.requiredRole, (unassignedRoles.get(issue.requiredRole) ?? 0) + 1);
      continue;
    }

    const hasRoom = (m: Assignee) =>
      issue.sprintRef === null || get(sprintLoad, key(m.userId, issue.sprintRef)) + issue.storyPoints <= m.capacityPoints;
    const ratio = (m: Assignee) => get(sprintLoad, key(m.userId, issue.sprintRef)) / m.capacityPoints;
    const pickLeastLoaded = (pool: Assignee[]) =>
      [...pool].sort(
        (a, b) =>
          ratio(a) - ratio(b) ||
          get(totalLoad, a.userId) - get(totalLoad, b.userId) ||
          byCodePoint(a.userId, b.userId),
      )[0];

    let chosen: Assignee;
    const specWithRoom = specialists.filter(hasRoom);
    const genWithRoom = generalists.filter(hasRoom);
    if (specWithRoom.length) chosen = pickLeastLoaded(specWithRoom);
    else if (genWithRoom.length) chosen = pickLeastLoaded(genWithRoom);
    else {
      chosen = pickLeastLoaded(specialists.length ? specialists : generalists);
      overCapacity.add(`${chosen.name} in ${issue.sprintRef ?? 'backlog'}`);
    }

    assignments[issue.ref] = chosen.userId;
    sprintLoad.set(key(chosen.userId, issue.sprintRef), get(sprintLoad, key(chosen.userId, issue.sprintRef)) + issue.storyPoints);
    totalLoad.set(chosen.userId, get(totalLoad, chosen.userId) + issue.storyPoints);
  }

  for (const [role, count] of unassignedRoles) {
    warnings.push(`${count} "${role}" issue(s) left unassigned — no project member has the ${role} skill`);
  }
  if (overCapacity.size) {
    warnings.push(`Over capacity: ${[...overCapacity].join('; ')}. Consider adding people or moving work to a later sprint`);
  }
  return { assignments, warnings };
}
