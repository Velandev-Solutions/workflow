import { z } from 'zod';

/**
 * What a task tells the person doing it: user story, "done when" checklist, UI screen, prompt,
 * backend endpoints, instructions, and where the code comes from and goes to.
 * Shared by the task form, Claude's plans and the AI bridge.
 */
export const HTTP_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const;

const text = (max: number) => z.string().trim().max(max).nullish();
const blankable = <T extends z.ZodTypeAny>(schema: T) => z.union([z.literal(''), schema]).nullish();

// These end up in links and in copy-paste shell commands, so only plain URL characters are allowed.
const gitUrl = z
  .string()
  .trim()
  .max(300)
  .regex(/^(https?:\/\/|git@)[\w.@:/~+-]+$/i, 'Git link must look like https://github.com/team/repo or git@github.com:team/repo.git')
  .refine((u) => !/^https?:\/\/[^/]*@/i.test(u), 'Remove the username, password or token from the Git link');

const criterionSchema = z.union([
  z.string().trim().min(1).max(500).transform((t) => ({ text: t, done: false })),
  z.object({ text: z.string().trim().min(1).max(500), done: z.boolean().default(false) }),
]);

export const endpointSchema = z.object({
  method: z.enum(HTTP_METHODS),
  path: z.string().trim().min(1).max(300),
  description: z.string().trim().max(1000).default(''),
  request: z.string().trim().max(4000).default(''),
  response: z.string().trim().max(4000).default(''),
});

export const taskDetailFields = {
  userStory: text(4000),
  acceptanceCriteria: z.array(criterionSchema).max(30).optional(),
  uiScreenUrl: blankable(z.string().trim().max(500).regex(/^https?:\/\/\S+$/i, 'UI screen link must start with http:// or https://')),
  prompt: text(20000),
  endpoints: z.array(endpointSchema).max(30).optional(),
  instructions: text(8000),
  repoUrl: blankable(gitUrl),
  pushRepoUrl: blankable(gitUrl),
};

const detailsSchema = z.object(taskDetailFields);
const JSON_FIELDS = new Set(['acceptanceCriteria', 'endpoints']);

/** Database columns for whichever detail fields are present in the input. */
export function toDetailColumns(input: unknown): Record<string, string | null> {
  const out: Record<string, string | null> = {};
  for (const [key, value] of Object.entries(detailsSchema.parse(input))) {
    if (value === undefined) continue;
    out[key] = JSON_FIELDS.has(key) ? JSON.stringify(value) : (value as string | null) || null;
  }
  return out;
}

export interface Criterion { text: string; done: boolean }
export type Endpoint = z.infer<typeof endpointSchema>;

export function parseList<T>(stored: string | null | undefined): T[] {
  try {
    const v = JSON.parse(stored || '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}
