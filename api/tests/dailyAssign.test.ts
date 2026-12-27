import { describe, it, expect } from 'vitest';
import { assignDailyWork, rebalanceAbsentTasks, DailyAssignee, DailyAssignable } from '../src/planner/dailyAssign';

const member = (over: Partial<DailyAssignee> = {}): DailyAssignee => ({
  userId: 'u1',
  name: 'Alice',
  projectIds: ['p1'],
  skills: ['backend'],
  status: 'available',
  availableHours: 8,
  alreadyAssignedHours: 0,
  ...over,
});

const task = (over: Partial<DailyAssignable> = {}): DailyAssignable => ({
  id: 't1',
  projectId: 'p1',
  title: 'Build endpoint',
  requiredSkill: 'backend',
  estimatedHours: 2,
  priority: 'medium',
  carryOverCount: 0,
  dueDate: null,
  ...over,
});

describe('assignDailyWork', () => {
  it('excludes members on leave and caps half-day capacity', () => {
    const members = [
      member({ userId: 'u-leave', name: 'Leave Dev', status: 'leave', availableHours: 8 }),
      member({ userId: 'u-half', name: 'Half Dev', status: 'half_day', availableHours: 4 }),
      member({ userId: 'u-full', name: 'Full Dev', status: 'wfh', availableHours: 8 }),
    ];
    const tasks = [
      task({ id: 't1', estimatedHours: 3, priority: 'high' }),
      task({ id: 't2', estimatedHours: 3, priority: 'medium' }),
    ];

    const res = assignDailyWork(tasks, members);
    const byId = Object.fromEntries(res.assignments.map((a) => [a.issueId, a.userId]));
    expect(Object.values(byId)).not.toContain('u-leave');
    expect(byId.t1).toBe('u-full'); // both at 0%, deterministic tie-break chooses u-full first
    expect(byId.t2).toBe('u-half'); // next task balances to u-half (still under 4h cap)
  });

  it('matches specialists before generalists and respects fullstack covering frontend/backend', () => {
    const members = [
      member({ userId: 'u-fs', name: 'Fullstack', skills: ['fullstack'] }),
      member({ userId: 'u-gen', name: 'Generalist', skills: [] }),
    ];
    const res = assignDailyWork([task({ id: 't1', requiredSkill: 'frontend', estimatedHours: 2 })], members);
    expect(res.assignments[0].userId).toBe('u-fs');
    expect(res.assignments[0].reason).toMatch(/matched "frontend"/);
  });

  it('enforces project membership so work never assigns to a non-member', () => {
    const members = [
      member({ userId: 'u-p1', name: 'P1 Only', projectIds: ['p1'] }),
    ];
    const res = assignDailyWork([task({ id: 't-p2', projectId: 'p2' })], members);
    expect(res.assignments[0].userId).toBeNull();
    expect(res.warnings.join(' ')).toMatch(/belongs to their project/);
  });

  it('prioritizes critical and carried-over tasks first when capacity is tight', () => {
    const members = [member({ userId: 'u1', availableHours: 4 })];
    const tasks = [
      task({ id: 'low', priority: 'low', estimatedHours: 3 }),
      task({ id: 'carry', priority: 'high', carryOverCount: 2, estimatedHours: 3 }),
      task({ id: 'fresh', priority: 'high', carryOverCount: 0, estimatedHours: 3 }),
    ];
    const res = assignDailyWork(tasks, members, { allowOverflow: false });
    const byId = Object.fromEntries(res.assignments.map((a) => [a.issueId, a.userId]));
    expect(byId.carry).toBe('u1');
    expect(byId.fresh).toBeNull();
    expect(byId.low).toBeNull();
  });

  it('flags overflow warning when allowOverflow is true', () => {
    const members = [member({ userId: 'u1', name: 'Solo', availableHours: 4, alreadyAssignedHours: 3 })];
    const res = assignDailyWork([task({ id: 'big', estimatedHours: 3 })], members, { allowOverflow: true });
    expect(res.assignments[0].userId).toBe('u1');
    expect(res.assignments[0].overloaded).toBe(true);
    expect(res.warnings.join(' ')).toMatch(/Over daily capacity: Solo/);
  });

  it('leaves tasks unassigned when no member has the required skill', () => {
    const members = [member({ userId: 'u1', skills: ['frontend'] })];
    const res = assignDailyWork([task({ id: 'ops', requiredSkill: 'devops' })], members);
    expect(res.assignments[0].userId).toBeNull();
    expect(res.warnings.join(' ')).toMatch(/devops/);
  });

  it('rebalanceAbsentTasks never reassigns back to the absent user', () => {
    const members = [
      member({ userId: 'u-sick', name: 'Sick Dev', skills: ['backend'], status: 'available' }),
      member({ userId: 'u-ok', name: 'Healthy Dev', skills: ['backend'], status: 'available' }),
    ];
    const res = rebalanceAbsentTasks('u-sick', [task({ id: 't1' }), task({ id: 't2' })], members);
    expect(res.assignments.every((a) => a.userId === 'u-ok')).toBe(true);
  });
});
