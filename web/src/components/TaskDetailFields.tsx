import { useId } from 'react';
import { Plus, X } from 'lucide-react';
import type { Draft, DraftField, Endpoint } from './taskDetails';

/** The form for what a task tells the person doing it. Used when creating a task and when editing one. */

const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];

export const inputCls =
  'w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-blue-500 focus:border-transparent text-sm';
export const labelCls = 'block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1';
const addCls = 'inline-flex items-center gap-1 text-sm font-medium text-blue-600 dark:text-blue-400 hover:underline';

function Text({ label, hint, value, onChange, rows, mono, placeholder, type }: {
  label: string; hint?: string; value: string; onChange: (v: string) => void;
  rows?: number; mono?: boolean; placeholder?: string; type?: string;
}) {
  const id = useId();
  const cls = `${inputCls} ${mono ? 'font-mono text-xs' : ''}`;
  return (
    <div>
      <label htmlFor={id} className={labelCls}>{label}</label>
      {rows
        ? <textarea id={id} rows={rows} value={value} placeholder={placeholder} onChange={e => onChange(e.target.value)} className={`${cls} resize-y`} />
        : <input id={id} type={type ?? 'text'} value={value} placeholder={placeholder} onChange={e => onChange(e.target.value)} className={cls} />}
      {hint && <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">{hint}</p>}
    </div>
  );
}

export function TaskDetailFields({ value, onChange, show }: { value: Draft; onChange: (d: Draft) => void; show: DraftField[] }) {
  const set = (patch: Partial<Draft>) => onChange({ ...value, ...patch });
  const setEndpoint = (i: number, patch: Partial<Endpoint>) =>
    set({ endpoints: value.endpoints.map((e, j) => (j === i ? { ...e, ...patch } : e)) });
  const setTest = (i: number, patch: object) => set({ tests: value.tests.map((t, j) => (j === i ? { ...t, ...patch } : t)) });

  const sections: Record<DraftField, () => React.ReactNode> = {
    userStory: () => (
      <Text label="User story" rows={2} value={value.userStory} onChange={userStory => set({ userStory })}
        placeholder="As a customer, I want to sign in, so that I can see my orders." />
    ),
    criteria: () => (
      <Text label="Done when" rows={3} value={value.criteria} onChange={criteria => set({ criteria })}
        hint="One check per line. Each becomes a tick box." placeholder={'Customer can sign in\nWrong password shows an error'} />
    ),
    screen: () => (
      <Text label="UI screen link" type="url" value={value.uiScreenUrl} onChange={uiScreenUrl => set({ uiScreenUrl })}
        placeholder="https://figma.com/…" />
    ),
    prompt: () => (
      <Text label="Prompt" rows={4} value={value.prompt} onChange={prompt => set({ prompt })}
        hint="The text to paste into Claude to do this task." />
    ),
    instructions: () => (
      <Text label="Instructions" rows={3} value={value.instructions} onChange={instructions => set({ instructions })}
        placeholder={'1. Read the user story\n2. …'} />
    ),
    git: () => (
      <div className="grid sm:grid-cols-2 gap-4">
        <Text label="Take the code from (Git link)" value={value.repoUrl} onChange={repoUrl => set({ repoUrl })}
          hint="Empty: the project's repository." placeholder="https://github.com/team/repo" />
        <Text label="Push the work to (Git link)" value={value.pushRepoUrl} onChange={pushRepoUrl => set({ pushRepoUrl })}
          hint="Empty: the same repository." placeholder="https://github.com/team/repo" />
      </div>
    ),
    endpoints: () => (
      <fieldset className="space-y-3">
        <legend className={labelCls}>Backend endpoints</legend>
        {value.endpoints.map((e, i) => (
          <div key={i} className="rounded-lg border border-gray-200 dark:border-gray-700 p-3 space-y-2">
            <div className="flex gap-2">
              <select aria-label="Method" value={e.method} onChange={ev => setEndpoint(i, { method: ev.target.value })} className={`${inputCls} !w-28`}>
                {METHODS.map(m => <option key={m}>{m}</option>)}
              </select>
              <input aria-label="Address" value={e.path} onChange={ev => setEndpoint(i, { path: ev.target.value })} placeholder="/api/login" className={`${inputCls} font-mono`} />
              <button type="button" aria-label={`Remove endpoint ${e.path}`} onClick={() => set({ endpoints: value.endpoints.filter((_, j) => j !== i) })}
                className="px-2 text-gray-400 hover:text-red-500"><X size={16} /></button>
            </div>
            <input aria-label="What it does" value={e.description} onChange={ev => setEndpoint(i, { description: ev.target.value })} placeholder="What it does" className={inputCls} />
            <div className="grid sm:grid-cols-2 gap-2">
              <textarea aria-label="Input" rows={3} value={e.request} onChange={ev => setEndpoint(i, { request: ev.target.value })} placeholder={'Input, e.g. { "email": "…" }'} className={`${inputCls} font-mono text-xs`} />
              <textarea aria-label="Output" rows={3} value={e.response} onChange={ev => setEndpoint(i, { response: ev.target.value })} placeholder={'Output, e.g. { "token": "…" }'} className={`${inputCls} font-mono text-xs`} />
            </div>
          </div>
        ))}
        <button type="button" className={addCls}
          onClick={() => set({ endpoints: [...value.endpoints, { method: 'GET', path: '', description: '', request: '', response: '' }] })}>
          <Plus size={14} /> Add endpoint
        </button>
      </fieldset>
    ),
    tests: () => (
      <fieldset className="space-y-2">
        <legend className={labelCls}>Test cases</legend>
        {value.tests.map((t, i) => (
          <div key={i} className="flex gap-2">
            <input aria-label="What to do" value={t.action} onChange={e => setTest(i, { action: e.target.value })} placeholder="Do this" className={inputCls} />
            <input aria-label="What should happen" value={t.expected} onChange={e => setTest(i, { expected: e.target.value })} placeholder="This should happen" className={inputCls} />
            <button type="button" aria-label="Remove test case" onClick={() => set({ tests: value.tests.filter((_, j) => j !== i) })}
              className="px-2 text-gray-400 hover:text-red-500"><X size={16} /></button>
          </div>
        ))}
        <button type="button" className={addCls} onClick={() => set({ tests: [...value.tests, { action: '', expected: '' }] })}>
          <Plus size={14} /> Add test case
        </button>
      </fieldset>
    ),
  };
  return <>{show.map(f => <div key={f}>{sections[f]()}</div>)}</>;
}
