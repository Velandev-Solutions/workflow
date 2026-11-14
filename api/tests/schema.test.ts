import { describe, it, expect } from 'vitest';
import { parsePlan, PLAN_JSON_SCHEMA, parseSkills, normalizeSkills } from '../src/planner/schema';
import { makePlan, makeIssue } from './fixtures';

const errorsOf = (plan: unknown) => {
  const r = parsePlan(plan);
  return r.ok ? [] : r.errors;
};

describe('parsePlan', () => {
  it('accepts a well-formed plan', () => {
    expect(parsePlan(makePlan()).ok).toBe(true);
  });

  it('rejects an unknown epicRef', () => {
    const plan = makePlan({ issues: [makeIssue({ epicRef: 'NOPE' })] });
    expect(errorsOf(plan).join()).toMatch(/unknown epicRef "NOPE"/);
  });

  it('rejects an unknown sprintRef', () => {
    const plan = makePlan({ issues: [makeIssue({ sprintRef: 'S9' })] });
    expect(errorsOf(plan).join()).toMatch(/unknown sprintRef "S9"/);
  });

  it('rejects duplicate refs', () => {
    const plan = makePlan({ issues: [makeIssue({ ref: 'T1' }), makeIssue({ ref: 'T1' })] });
    expect(errorsOf(plan).join()).toMatch(/Duplicate issue ref "T1"/);
  });

  it('rejects a self dependency and unknown dependency', () => {
    const plan = makePlan({ issues: [makeIssue({ ref: 'T1', dependsOn: ['T1', 'GHOST'] })] });
    const e = errorsOf(plan).join();
    expect(e).toMatch(/depends on itself/);
    expect(e).toMatch(/unknown issue "GHOST"/);
  });

  it('rejects dependency cycles', () => {
    const plan = makePlan({
      issues: [
        makeIssue({ ref: 'A', dependsOn: ['B'] }),
        makeIssue({ ref: 'B', dependsOn: ['C'] }),
        makeIssue({ ref: 'C', dependsOn: ['A'] }),
      ],
    });
    expect(errorsOf(plan).join()).toMatch(/Circular dependency/);
  });

  it('rejects depending on work scheduled in a later sprint', () => {
    const plan = makePlan({
      issues: [makeIssue({ ref: 'A', sprintRef: 'S1', dependsOn: ['B'] }), makeIssue({ ref: 'B', sprintRef: 'S2' })],
    });
    expect(errorsOf(plan).join()).toMatch(/later sprint/);
  });

  it('rejects scheduled work that depends on a backlog item', () => {
    const plan = makePlan({
      issues: [makeIssue({ ref: 'A', sprintRef: 'S1', dependsOn: ['B'] }), makeIssue({ ref: 'B', sprintRef: null })],
    });
    expect(errorsOf(plan).join()).toMatch(/later sprint/);
  });

  it('allows a backlog item to depend on scheduled work', () => {
    const plan = makePlan({
      issues: [makeIssue({ ref: 'A', sprintRef: 'S1' }), makeIssue({ ref: 'B', sprintRef: null, dependsOn: ['A'] })],
    });
    expect(parsePlan(plan).ok).toBe(true);
  });

  it('requires at least one test case and acceptance criterion per issue', () => {
    expect(errorsOf(makePlan({ issues: [makeIssue({ testCases: [] })] })).join()).toMatch(/testCases/);
    expect(errorsOf(makePlan({ issues: [makeIssue({ acceptanceCriteria: [] })] })).join()).toMatch(/acceptanceCriteria/);
  });

  it('rejects story points outside the allowed scale', () => {
    expect(errorsOf(makePlan({ issues: [makeIssue({ storyPoints: 4 })] })).join()).toMatch(/storyPoints/);
  });

  it('rejects test cases with no steps', () => {
    const bad = makeIssue();
    bad.testCases[0].steps = [];
    expect(errorsOf(makePlan({ issues: [bad] })).join()).toMatch(/steps/);
  });

  it('rejects non-objects and missing fields without throwing', () => {
    expect(parsePlan(null).ok).toBe(false);
    expect(parsePlan({}).ok).toBe(false);
    expect(parsePlan('plan').ok).toBe(false);
  });

  it('warns about empty sprints, empty epics and backlog items', () => {
    const plan = makePlan({
      epics: [
        { ref: 'E1', title: 'Auth', description: '' },
        { ref: 'E2', title: 'Unused', description: '' },
      ],
      issues: [makeIssue({ ref: 'A', sprintRef: 'S1' }), makeIssue({ ref: 'B', sprintRef: null })],
    });
    const r = parsePlan(plan);
    expect(r.ok).toBe(true);
    if (r.ok) {
      const w = r.warnings.join('\n');
      expect(w).toMatch(/Sprint "Sprint 2" has no issues/);
      expect(w).toMatch(/Epic "Unused" has no issues/);
      expect(w).toMatch(/1 issue\(s\) are not scheduled/);
    }
  });
});

describe('PLAN_JSON_SCHEMA (structured-output contract)', () => {
  // Structured outputs require closed objects with every property required.
  function checkObjects(node: any, path = 'root'): string[] {
    const problems: string[] = [];
    if (node && typeof node === 'object') {
      if (node.type === 'object') {
        if (node.additionalProperties !== false) problems.push(`${path}: additionalProperties must be false`);
        const props = Object.keys(node.properties ?? {});
        const required: string[] = node.required ?? [];
        for (const p of props) if (!required.includes(p)) problems.push(`${path}.${p}: not in required`);
      }
      for (const [k, v] of Object.entries(node)) problems.push(...checkObjects(v, `${path}.${k}`));
    }
    return problems;
  }

  it('closes every object and requires every property', () => {
    expect(checkObjects(PLAN_JSON_SCHEMA)).toEqual([]);
  });

  it('uses no keywords the structured-output subset rejects', () => {
    const text = JSON.stringify(PLAN_JSON_SCHEMA);
    for (const kw of ['minItems', 'maxItems', 'minLength', 'maxLength', 'minimum', 'maximum', 'pattern']) {
      expect(text).not.toContain(`"${kw}"`);
    }
  });

  it('describes the same top-level fields the zod schema requires', () => {
    expect(Object.keys((PLAN_JSON_SCHEMA as any).properties).sort()).toEqual([
      'assumptions', 'epics', 'issues', 'risks', 'sprints', 'summary',
    ]);
  });
});

describe('skills helpers', () => {
  it('parses stored JSON and drops unknown or malformed values', () => {
    expect(parseSkills('["backend","frontend","wizard"]')).toEqual(['backend', 'frontend']);
    expect(parseSkills('not json')).toEqual([]);
    expect(parseSkills('{"a":1}')).toEqual([]);
    expect(parseSkills(null)).toEqual([]);
    expect(normalizeSkills(['qa', 'qa', 3, 'design'])).toEqual(['qa', 'design']);
  });
});
