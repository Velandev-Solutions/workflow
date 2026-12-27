/** What a task tells the person doing it: types, and moving them between the form and the API. */

export interface Criterion { text: string; done: boolean }
export interface Endpoint { method: string; path: string; description: string; request: string; response: string }

export interface TaskDetails {
  userStory: string | null;
  acceptanceCriteria: Criterion[];
  uiScreenUrl: string | null;
  prompt: string | null;
  endpoints: Endpoint[];
  instructions: string | null;
  repoUrl: string | null;
  pushRepoUrl: string | null;
}

export interface Draft {
  userStory: string;
  criteria: string; // one per line
  uiScreenUrl: string;
  prompt: string;
  endpoints: Endpoint[];
  tests: Array<{ action: string; expected: string }>;
  instructions: string;
  repoUrl: string;
  pushRepoUrl: string;
}
export type DraftField = 'userStory' | 'criteria' | 'screen' | 'prompt' | 'endpoints' | 'tests' | 'instructions' | 'git';

export function toDraft(d?: Partial<TaskDetails>): Draft {
  return {
    userStory: d?.userStory ?? '',
    criteria: (d?.acceptanceCriteria ?? []).map(c => c.text).join('\n'),
    uiScreenUrl: d?.uiScreenUrl ?? '',
    prompt: d?.prompt ?? '',
    endpoints: d?.endpoints ?? [],
    tests: [],
    instructions: d?.instructions ?? '',
    repoUrl: d?.repoUrl ?? '',
    pushRepoUrl: d?.pushRepoUrl ?? '',
  };
}

/** The API body for the fields shown. Ticks survive on checklist lines whose text did not change. */
export function toPayload(d: Draft, show: DraftField[], before: Criterion[] = []) {
  const done = new Set(before.filter(c => c.done).map(c => c.text));
  const has = (f: DraftField) => show.includes(f);
  return {
    ...(has('userStory') && { userStory: d.userStory }),
    ...(has('criteria') && {
      acceptanceCriteria: d.criteria.split('\n').map(t => t.trim()).filter(Boolean).map(text => ({ text, done: done.has(text) })),
    }),
    ...(has('screen') && { uiScreenUrl: d.uiScreenUrl.trim() }),
    ...(has('prompt') && { prompt: d.prompt }),
    ...(has('endpoints') && { endpoints: d.endpoints.filter(e => e.path.trim()) }),
    ...(has('instructions') && { instructions: d.instructions }),
    ...(has('git') && { repoUrl: d.repoUrl.trim(), pushRepoUrl: d.pushRepoUrl.trim() }),
    ...(has('tests') && {
      testCases: d.tests
        .map(t => ({ action: t.action.trim(), expected: t.expected.trim() }))
        .filter(t => t.action && t.expected)
        .map(t => ({ title: t.action.slice(0, 200), steps: [t], expectedResult: t.expected })),
    }),
  };
}
