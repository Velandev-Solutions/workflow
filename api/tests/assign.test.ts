import { describe, it, expect } from 'vitest';
import { assignIssues, Assignee, Assignable } from '../src/planner/assign';

const member = (userId: string, skills: string[], capacityPoints = 20): Assignee => ({
  userId, name: userId, skills, capacityPoints,
});
const issue = (
  ref: string, requiredRole: string, storyPoints = 3, sprintRef: string | null = 'S1', priority = 'medium',
): Assignable => ({ ref, requiredRole, storyPoints, sprintRef, priority });

describe('assignIssues', () => {
  it('routes work by skill', () => {
    const { assignments } = assignIssues(
      [issue('A', 'frontend'), issue('B', 'backend'), issue('C', 'qa')],
      [member('fe', ['frontend']), member('be', ['backend']), member('qa', ['qa'])],
      ['S1'],
    );
    expect(assignments).toEqual({ A: 'fe', B: 'be', C: 'qa' });
  });

  it('lets a fullstack member take frontend and backend work', () => {
    const { assignments } = assignIssues(
      [issue('A', 'frontend'), issue('B', 'backend')],
      [member('full', ['fullstack'])],
      ['S1'],
    );
    expect(assignments).toEqual({ A: 'full', B: 'full' });
  });

  it('gives fullstack work to someone with both frontend and backend', () => {
    const r = assignIssues(
      [issue('A', 'fullstack')],
      [member('x', ['frontend']), member('y', ['frontend', 'backend'])],
      ['S1'],
    );
    expect(r.assignments.A).toBe('y');
  });

  it('balances load across equally skilled members', () => {
    const issues = [issue('A', 'backend'), issue('B', 'backend'), issue('C', 'backend'), issue('D', 'backend')];
    const { assignments } = assignIssues(issues, [member('b1', ['backend']), member('b2', ['backend'])], ['S1']);
    const counts = Object.values(assignments).reduce<Record<string, number>>(
      (m, u) => ({ ...m, [u!]: (m[u!] ?? 0) + 1 }), {},
    );
    expect(counts).toEqual({ b1: 2, b2: 2 });
  });

  it('respects capacity by moving work to the member with room', () => {
    const { assignments, warnings } = assignIssues(
      [issue('A', 'backend', 8), issue('B', 'backend', 8)],
      [member('small', ['backend'], 8), member('big', ['backend'], 20)],
      ['S1'],
    );
    expect(new Set(Object.values(assignments))).toEqual(new Set(['small', 'big']));
    expect(warnings.join()).not.toMatch(/Over capacity/);
  });

  it('prefers a specialist but falls back to an untagged generalist when specialists are full', () => {
    const { assignments } = assignIssues(
      [issue('A', 'backend', 8), issue('B', 'backend', 8)],
      [member('spec', ['backend'], 8), member('gen', [], 20)],
      ['S1'],
    );
    expect(assignments.A).toBe('spec');
    expect(assignments.B).toBe('gen');
  });

  it('warns when everyone is over capacity but still assigns', () => {
    const { assignments, warnings } = assignIssues(
      [issue('A', 'backend', 13), issue('B', 'backend', 13)],
      [member('only', ['backend'], 10)],
      ['S1'],
    );
    expect(assignments).toEqual({ A: 'only', B: 'only' });
    expect(warnings.join()).toMatch(/Over capacity: only in S1/);
  });

  it('tracks capacity per sprint, not overall', () => {
    const { warnings } = assignIssues(
      [issue('A', 'backend', 8, 'S1'), issue('B', 'backend', 8, 'S2')],
      [member('only', ['backend'], 10)],
      ['S1', 'S2'],
    );
    expect(warnings.join()).not.toMatch(/Over capacity/);
  });

  it('leaves work unassigned with a warning when nobody has the skill', () => {
    const { assignments, warnings } = assignIssues(
      [issue('A', 'design'), issue('B', 'design')],
      [member('be', ['backend'])],
      ['S1'],
    );
    expect(assignments).toEqual({ A: null, B: null });
    expect(warnings.join()).toMatch(/2 "design" issue\(s\) left unassigned/);
  });

  it('spreads evenly and says so when nobody has skills set', () => {
    const { assignments, warnings } = assignIssues(
      [issue('A', 'frontend'), issue('B', 'backend')],
      [member('m1', []), member('m2', [])],
      ['S1'],
    );
    expect(new Set(Object.values(assignments)).size).toBe(2);
    expect(warnings.join()).toMatch(/No member has skills set/);
  });

  it('never assigns to a member with zero capacity', () => {
    const { assignments } = assignIssues(
      [issue('A', 'backend')],
      [member('off', ['backend'], 0), member('on', ['backend'], 10)],
      ['S1'],
    );
    expect(assignments.A).toBe('on');
  });

  it('handles an empty team', () => {
    const { assignments, warnings } = assignIssues([issue('A', 'backend')], [], ['S1']);
    expect(assignments).toEqual({ A: null });
    expect(warnings.join()).toMatch(/No assignable members/);
  });

  it('assigns "other" work to anyone', () => {
    const { assignments } = assignIssues([issue('A', 'other')], [member('be', ['backend'])], ['S1']);
    expect(assignments.A).toBe('be');
  });

  it('does not enforce capacity on backlog items', () => {
    const { warnings } = assignIssues(
      [issue('A', 'backend', 13, null), issue('B', 'backend', 13, null)],
      [member('only', ['backend'], 5)],
      [],
    );
    expect(warnings.join()).not.toMatch(/Over capacity/);
  });

  it('is deterministic regardless of input order', () => {
    const issues = [
      issue('A', 'backend', 5), issue('B', 'backend', 3), issue('C', 'frontend', 8),
      issue('D', 'backend', 2), issue('E', 'frontend', 5),
    ];
    const team = [member('b1', ['backend']), member('b2', ['backend']), member('f1', ['frontend'])];
    const first = assignIssues(issues, team, ['S1']).assignments;
    const shuffled = assignIssues([...issues].reverse(), [...team].reverse(), ['S1']).assignments;
    expect(shuffled).toEqual(first);
  });
});
