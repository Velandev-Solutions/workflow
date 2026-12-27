import { z } from 'zod';
import { HTTP_METHODS, taskDetailFields } from '../schemas/taskDetails';

/**
 * The plan Claude produces. This file is the single contract between the model,
 * the review UI and the apply step:
 *   - PLAN_JSON_SCHEMA is sent to Claude as the structured-output format
 *   - planSchema + validatePlanSemantics() re-check whatever comes back
 *     (structured outputs guarantee shape, not that refs resolve or sprints are ordered)
 */

export const SKILLS = ['frontend', 'backend', 'fullstack', 'design', 'qa', 'devops', 'mobile', 'data'] as const;
export type Skill = (typeof SKILLS)[number];

export const REQUIRED_ROLES = [...SKILLS, 'other'] as const;
export type RequiredRole = (typeof REQUIRED_ROLES)[number];

export const PRIORITIES = ['critical', 'high', 'medium', 'low'] as const;
export const ISSUE_TYPES = ['story', 'task', 'bug'] as const;
export const TEST_TYPES = [
  'functional', 'negative', 'edge', 'ui', 'security', 'performance', 'accessibility', 'regression',
] as const;
export const STORY_POINT_VALUES = [1, 2, 3, 5, 8, 13] as const;

export const LIMITS = { epics: 12, sprints: 12, issues: 120, testCasesPerIssue: 8 } as const;

const nonEmpty = z.string().trim().min(1);

export const testStepSchema = z.object({
  action: nonEmpty,
  expected: nonEmpty,
});

export const testCaseSchema = z.object({
  title: nonEmpty,
  type: z.enum(TEST_TYPES),
  priority: z.enum(PRIORITIES),
  preconditions: z.string(),
  steps: z.array(testStepSchema).min(1),
  expectedResult: nonEmpty,
});

export const epicSchema = z.object({
  ref: nonEmpty,
  title: nonEmpty,
  description: z.string(),
});

export const sprintSchema = z.object({
  ref: nonEmpty,
  name: nonEmpty,
  goal: nonEmpty,
});

// Optional, so plans saved before these fields existed still open
const { acceptanceCriteria: _own, ...planDetailFields } = taskDetailFields;

export const planIssueSchema = z.object({
  ...planDetailFields,
  ref: nonEmpty,
  epicRef: z.string().nullable(),
  /** The user story this UI or backend task belongs to */
  storyRef: z.string().nullish(),
  /** 1-based design screenshot numbers this issue implements */
  screenNumbers: z.array(z.number().int().positive()).max(16).optional(),
  sprintRef: z.string().nullable(),
  type: z.enum(ISSUE_TYPES),
  title: nonEmpty,
  description: nonEmpty,
  acceptanceCriteria: z.array(nonEmpty).min(1),
  designNotes: z.string(),
  priority: z.enum(PRIORITIES),
  storyPoints: z.number().refine((n) => (STORY_POINT_VALUES as readonly number[]).includes(n), {
    message: `storyPoints must be one of ${STORY_POINT_VALUES.join(', ')}`,
  }),
  estimatedHours: z.number().positive().max(80).optional(),
  dayOffset: z.number().int().min(0).max(90).nullable().optional(),
  requiredRole: z.enum(REQUIRED_ROLES),
  dependsOn: z.array(z.string()),
  testCases: z.array(testCaseSchema).min(1).max(LIMITS.testCasesPerIssue),
});

export const planSchema = z.object({
  summary: nonEmpty,
  assumptions: z.array(z.string()),
  risks: z.array(z.string()),
  epics: z.array(epicSchema).min(1).max(LIMITS.epics),
  sprints: z.array(sprintSchema).min(1).max(LIMITS.sprints),
  issues: z.array(planIssueSchema).min(1).max(LIMITS.issues),
});

export type Plan = z.infer<typeof planSchema>;
export type PlanIssue = z.infer<typeof planIssueSchema>;
export type PlanTestCase = z.infer<typeof testCaseSchema>;

// ─── JSON schema for structured outputs ─────────────────────────────────────
// Structured outputs support a subset of JSON Schema (no min/max/length keywords),
// so this only pins shape and enums; numeric/length rules live in the zod schema above.

const str = { type: 'string' } as const;
const nullableStr = { type: ['string', 'null'] } as const;
const strArray = { type: 'array', items: str } as const;

function obj(properties: Record<string, unknown>) {
  return { type: 'object', properties, required: Object.keys(properties), additionalProperties: false };
}

export const PLAN_JSON_SCHEMA = obj({
  summary: str,
  assumptions: strArray,
  risks: strArray,
  epics: { type: 'array', items: obj({ ref: str, title: str, description: str }) },
  sprints: { type: 'array', items: obj({ ref: str, name: str, goal: str }) },
  issues: {
    type: 'array',
    items: obj({
      ref: str,
      epicRef: nullableStr,
      storyRef: nullableStr,
      sprintRef: nullableStr,
      type: { type: 'string', enum: [...ISSUE_TYPES] },
      title: str,
      description: str,
      acceptanceCriteria: strArray,
      designNotes: str,
      userStory: str,
      uiScreenUrl: str,
      screenNumbers: { type: 'array', items: { type: 'integer' } },
      prompt: str,
      endpoints: {
        type: 'array',
        items: obj({
          method: { type: 'string', enum: [...HTTP_METHODS] }, path: str, description: str, request: str, response: str,
        }),
      },
      instructions: str,
      repoUrl: str,
      pushRepoUrl: str,
      priority: { type: 'string', enum: [...PRIORITIES] },
      storyPoints: { type: 'integer', enum: [...STORY_POINT_VALUES] },
      estimatedHours: { type: 'number' },
      dayOffset: { type: ['integer', 'null'] },
      requiredRole: { type: 'string', enum: [...REQUIRED_ROLES] },
      dependsOn: strArray,
      testCases: {
        type: 'array',
        items: obj({
          title: str,
          type: { type: 'string', enum: [...TEST_TYPES] },
          priority: { type: 'string', enum: [...PRIORITIES] },
          preconditions: str,
          steps: { type: 'array', items: obj({ action: str, expected: str }) },
          expectedResult: str,
        }),
      },
    }),
  },
});

// ─── Validation ─────────────────────────────────────────────────────────────

export type ParseResult =
  | { ok: true; plan: Plan; warnings: string[] }
  | { ok: false; errors: string[] };

function formatZodIssues(error: z.ZodError): string[] {
  return error.issues.slice(0, 20).map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`);
}

/** Stories whose work is done in their UI and backend tasks: they carry no points, hours or assignee of their own. */
export function storyRefsWithTasks(issues: Array<Pick<PlanIssue, 'storyRef'>>): Set<string> {
  return new Set(issues.map((i) => i.storyRef).filter((r): r is string => !!r));
}

/** Cross-reference checks that a JSON schema cannot express. */
export function validatePlanSemantics(plan: Plan): { errors: string[]; warnings: string[] } {
  const errors: string[] = [];
  const warnings: string[] = [];

  const dupes = (label: string, refs: string[]) => {
    const seen = new Set<string>();
    for (const r of refs) {
      if (seen.has(r)) errors.push(`Duplicate ${label} ref "${r}"`);
      seen.add(r);
    }
    return seen;
  };

  const epicRefs = dupes('epic', plan.epics.map((e) => e.ref));
  const sprintRefs = dupes('sprint', plan.sprints.map((s) => s.ref));
  const issueRefs = dupes('issue', plan.issues.map((i) => i.ref));

  const sprintOrder = new Map(plan.sprints.map((s, idx) => [s.ref, idx]));
  const orderOf = (ref: string | null) => (ref === null ? Number.POSITIVE_INFINITY : sprintOrder.get(ref) ?? NaN);
  const byRef = new Map(plan.issues.map((i) => [i.ref, i]));

  for (const issue of plan.issues) {
    if (issue.epicRef !== null && !epicRefs.has(issue.epicRef)) {
      errors.push(`Issue ${issue.ref}: unknown epicRef "${issue.epicRef}"`);
    }
    if (issue.storyRef) {
      const story = byRef.get(issue.storyRef);
      if (!story || story.type !== 'story' || story.storyRef || story === issue) {
        errors.push(`Issue ${issue.ref}: storyRef "${issue.storyRef}" must be the ref of a top-level story`);
      }
    }
    if (issue.sprintRef !== null && !sprintRefs.has(issue.sprintRef)) {
      errors.push(`Issue ${issue.ref}: unknown sprintRef "${issue.sprintRef}"`);
    }
    for (const dep of issue.dependsOn) {
      if (dep === issue.ref) {
        errors.push(`Issue ${issue.ref} depends on itself`);
      } else if (!issueRefs.has(dep)) {
        errors.push(`Issue ${issue.ref}: dependsOn unknown issue "${dep}"`);
      } else {
        // Unknown sprint refs are reported above (NaN here), so skip the order check for them
        const depOrder = orderOf(byRef.get(dep)!.sprintRef);
        const myOrder = orderOf(issue.sprintRef);
        if (!Number.isNaN(depOrder) && !Number.isNaN(myOrder) && depOrder > myOrder) {
          errors.push(
            `Issue ${issue.ref} (sprint ${issue.sprintRef}) depends on ${dep}, which is scheduled in a later sprint`,
          );
        }
      }
    }
  }

  // Dependency cycles (iterative DFS, colours: 0 unseen, 1 on stack, 2 done)
  const colour = new Map<string, 0 | 1 | 2>();
  const cyclic = new Set<string>();
  const visit = (start: string) => {
    const stack: Array<{ ref: string; i: number }> = [{ ref: start, i: 0 }];
    colour.set(start, 1);
    while (stack.length) {
      const top = stack[stack.length - 1];
      const deps = byRef.get(top.ref)?.dependsOn.filter((d) => byRef.has(d) && d !== top.ref) ?? [];
      if (top.i >= deps.length) {
        colour.set(top.ref, 2);
        stack.pop();
        continue;
      }
      const next = deps[top.i++];
      const c = colour.get(next) ?? 0;
      if (c === 1) cyclic.add(next);
      else if (c === 0) {
        colour.set(next, 1);
        stack.push({ ref: next, i: 0 });
      }
    }
  };
  for (const ref of byRef.keys()) if ((colour.get(ref) ?? 0) === 0) visit(ref);
  if (cyclic.size) errors.push(`Circular dependency involving: ${[...cyclic].join(', ')}`);

  // Soft checks → warnings shown in the review UI
  for (const sprint of plan.sprints) {
    if (!plan.issues.some((i) => i.sprintRef === sprint.ref)) warnings.push(`Sprint "${sprint.name}" has no issues`);
  }
  for (const epic of plan.epics) {
    if (!plan.issues.some((i) => i.epicRef === epic.ref)) warnings.push(`Epic "${epic.title}" has no issues`);
  }
  const unscheduled = plan.issues.filter((i) => i.sprintRef === null).length;
  if (unscheduled) warnings.push(`${unscheduled} issue(s) are not scheduled in any sprint and will go to the backlog`);

  return { errors, warnings };
}

export function parsePlan(raw: unknown): ParseResult {
  const parsed = planSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, errors: formatZodIssues(parsed.error) };
  const { errors, warnings } = validatePlanSemantics(parsed.data);
  if (errors.length) return { ok: false, errors };
  return { ok: true, plan: parsed.data, warnings };
}

// ─── Member skills (stored as a JSON string in SQLite) ──────────────────────

const SKILL_SET = new Set<string>(SKILLS);

/** Parse the stored JSON column; anything malformed or unknown is dropped, never thrown. */
export function parseSkills(stored: string | null | undefined): string[] {
  try {
    const v = JSON.parse(stored || '[]');
    return Array.isArray(v) ? normalizeSkills(v) : [];
  } catch {
    return [];
  }
}

export function normalizeSkills(input: unknown[]): string[] {
  return [...new Set(input.filter((s): s is string => typeof s === 'string' && SKILL_SET.has(s)))];
}

export interface ReferenceUiUrl {
  label: string;
  url: string;
  notes?: string;
}

export function parseReferenceUiUrls(stored: string | null | undefined): ReferenceUiUrl[] {
  try {
    const v = JSON.parse(stored || '[]');
    if (!Array.isArray(v)) return [];
    return v
      .filter((item): item is ReferenceUiUrl => !!item && typeof item.url === 'string' && typeof item.label === 'string')
      .map((item) => ({
        label: item.label.trim().slice(0, 120),
        url: item.url.trim().slice(0, 500),
        ...(typeof item.notes === 'string' && item.notes.trim() ? { notes: item.notes.trim().slice(0, 300) } : {}),
      }))
      .filter((item) => item.label && /^https?:\/\//i.test(item.url));
  } catch {
    return [];
  }
}
