import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Clock, Copy, ExternalLink, ImagePlus, Pencil, X } from 'lucide-react';
import { api } from '../api/client';
import { toast } from './Toast';
import { AuthImage } from './AuthImage';
import { StatusBadge } from './StatusBadge';
import { STATUS_META } from './testCaseMeta';
import { apiError } from './planner/types';
import { TaskDetailFields } from './TaskDetailFields';
import { type Criterion, type DraftField, type Endpoint, type TaskDetails, toDraft, toPayload } from './taskDetails';

interface Screen { id: string; issueId: string; filename: string; uploaderId: string }
interface LinkedTask {
  id: string; issueNumber: number; title: string; backendReadyAt: string | null; endpoints: Endpoint[];
  status: { name: string; color: string }; assignee: { name: string } | null;
  testCases: Array<{ id: string; title: string; status: keyof typeof STATUS_META; expectedResult: string }>;
}
export interface TaskWithDetails extends TaskDetails {
  id: string; projectId: string; issueNumber: number; title: string; requiredSkill: string | null; backendReadyAt: string | null;
  project: { key: string };
  projectRepoUrl: string | null;
  attachments: Screen[];
  briefScreens: Array<{ id: string; filename: string; caption: string | null }>;
  parent: { id: string; title: string; type: string; userStory: string | null; acceptanceCriteria: Criterion[]; uiScreenUrl: string | null; attachments: Screen[] } | null;
  subtasks: LinkedTask[];
  waitingFor: LinkedTask[];
  neededBy: LinkedTask[];
}

const ALL_FIELDS: DraftField[] = ['userStory', 'criteria', 'screen', 'prompt', 'endpoints', 'instructions', 'git'];
const box = 'rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800';
const body = 'text-sm text-gray-700 dark:text-gray-300 whitespace-pre-wrap break-words';
const linkBtn = 'inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline disabled:opacity-50';

function Section({ title, action, children }: { title: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section>
      <div className="flex items-center justify-between gap-3 mb-1.5">
        <h3 className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}

function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }) {
  const copy = () => navigator.clipboard.writeText(text).then(() => toast('success', 'Copied'), () => toast('error', 'Could not copy'));
  return <button type="button" onClick={copy} className={linkBtn}><Copy size={12} /> {label}</button>;
}

function Endpoints({ list }: { list: Endpoint[] }) {
  return (
    <ul className="space-y-2">
      {list.map((e, i) => (
        <li key={i} className={`${box} p-3 space-y-2`}>
          <div className="flex items-center gap-2 text-sm font-mono">
            <span className="font-semibold text-blue-700 dark:text-blue-400">{e.method}</span>
            <span className="text-gray-900 dark:text-white break-all">{e.path}</span>
          </div>
          {e.description && <p className={body}>{e.description}</p>}
          <div className="grid sm:grid-cols-2 gap-2">
            {([['Input', e.request], ['Output', e.response]] as const).filter(([, v]) => v).map(([name, v]) => (
              <div key={name}>
                <p className="text-xs text-gray-500 dark:text-gray-400 mb-0.5">{name}</p>
                <pre className="text-xs bg-gray-50 dark:bg-gray-900 text-gray-800 dark:text-gray-200 rounded p-2 overflow-x-auto">{v}</pre>
              </div>
            ))}
          </div>
        </li>
      ))}
    </ul>
  );
}

function ReadyBadge({ at }: { at: string | null }) {
  return at ? (
    <span className="inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400">
      <CheckCircle2 size={12} /> Backend ready
    </span>
  ) : (
    <span className="inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400">
      <Clock size={12} /> Backend not confirmed yet
    </span>
  );
}

function TestResults({ tests }: { tests: LinkedTask['testCases'] }) {
  return (
    <ul className="space-y-1">
      {tests.map(t => {
        const m = STATUS_META[t.status];
        return (
          <li key={t.id} className="flex items-start gap-2 text-sm text-gray-700 dark:text-gray-300">
            <span className={`inline-flex items-center gap-1 text-xs px-1.5 py-0.5 rounded-full flex-shrink-0 ${m.cls}`}><m.Icon size={11} /> {m.label}</span>
            <span>{t.title} <span className="text-gray-500 dark:text-gray-400">→ {t.expectedResult}</span></span>
          </li>
        );
      })}
    </ul>
  );
}

/** Copy-paste steps: take the code from one Git link, push the work to another (or the same). */
function gitSteps(t: TaskWithDetails, from: string, to: string) {
  const slug = t.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40).replace(/-$/, '');
  const branch = [t.project.key.toLowerCase(), t.issueNumber, slug].filter(Boolean).join('-');
  const folder = from.replace(/\/+$/, '').split(/[/:]/).pop()!.replace(/\.git$/, '');
  return {
    take: `git clone ${from}\ncd ${folder}\ngit checkout -b ${branch}`,
    push: `git push -u ${to === from ? 'origin' : to} ${branch}`,
  };
}

const GitLink = ({ url }: { url: string }) =>
  /^https?:/i.test(url)
    ? <a href={url} target="_blank" rel="noreferrer" className="text-blue-600 dark:text-blue-400 hover:underline break-all">{url}</a>
    : <span className="break-all">{url}</span>;

interface Props {
  task: TaskWithDetails;
  userId?: string;
  /** may rewrite what the task asks for */
  canEdit: boolean;
  /** may work on it: tick the checklist, correct endpoints, confirm the backend, add images */
  canWork: boolean;
  canManage: boolean;
}

export function TaskDetailsPanel({ task, userId, canEdit, canWork, canManage }: Props) {
  const qc = useQueryClient();
  const [editing, setEditing] = useState<DraftField[] | null>(null);
  const [draft, setDraft] = useState(() => toDraft(task));
  const refresh = () => qc.invalidateQueries({ queryKey: ['issue'] });
  const url = `/issues/${task.id}`;

  const save = useMutation({
    mutationFn: (data: object) => api.put(url, data),
    onSuccess: () => { refresh(); setEditing(null); },
    onError: (e: unknown) => toast('error', apiError(e, 'Could not save')),
  });
  const ready = useMutation({
    mutationFn: (value: boolean) => api.post(`${url}/backend-ready`, { ready: value }),
    onSuccess: (_r, value) => { refresh(); toast('success', value ? 'Marked ready. The people waiting for it were told.' : 'Marked as not ready'); },
    onError: (e: unknown) => toast('error', apiError(e, 'Could not update')),
  });
  const upload = useMutation({
    mutationFn: (files: File[]) => {
      const form = new FormData();
      files.forEach(f => form.append('files', f));
      return api.post(`${url}/screens`, form);
    },
    onSuccess: refresh,
    onError: (e: unknown) => toast('error', apiError(e, 'Upload failed')),
  });
  const removeImage = useMutation({
    mutationFn: (id: string) => api.delete(`${url}/screens/${id}`),
    onSuccess: refresh,
    onError: (e: unknown) => toast('error', apiError(e, 'Could not remove the image')),
  });

  const edit = (fields: DraftField[]) => { setDraft(toDraft(task)); setEditing(fields); };

  if (editing) {
    return (
      <form className={`${box} p-4 mb-8 space-y-4`} onSubmit={e => { e.preventDefault(); save.mutate(toPayload(draft, editing, task.acceptanceCriteria)); }}>
        <TaskDetailFields value={draft} onChange={setDraft} show={editing} />
        <div className="flex gap-2">
          <button type="submit" disabled={save.isPending} className="px-3 py-1.5 text-sm bg-blue-600 hover:bg-blue-700 text-white rounded-lg disabled:opacity-50">{save.isPending ? 'Saving…' : 'Save'}</button>
          <button type="button" onClick={() => setEditing(null)} className="px-3 py-1.5 text-sm text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg">Cancel</button>
        </div>
      </form>
    );
  }

  const story = task.parent?.type === 'story' ? task.parent : null;
  const userStory = task.userStory || story?.userStory;
  const screenUrl = task.uiScreenUrl || story?.uiScreenUrl;
  const images = [...task.attachments, ...(story?.attachments ?? [])];
  const from = task.repoUrl || task.projectRepoUrl;
  const to = task.pushRepoUrl || from;
  const git = from && to ? gitSteps(task, from, to) : null;
  const isBackend = task.neededBy.length > 0 || task.requiredSkill === 'backend' || task.endpoints.length > 0;
  const isContainer = task.subtasks.length > 0;
  const missing = [
    !userStory && 'user story', !screenUrl && !images.length && !task.briefScreens.length && 'UI screen',
    !isContainer && !task.prompt && 'prompt', !isContainer && !task.endpoints.length && !task.waitingFor.length && 'endpoints',
    !isContainer && !task.instructions && 'instructions', !isContainer && !git && 'Git link',
  ].filter(Boolean);

  const tick = (i: number) => save.mutate({ acceptanceCriteria: task.acceptanceCriteria.map((c, j) => (j === i ? { ...c, done: !c.done } : c)) });

  return (
    <div className="mb-8 space-y-6">
      {isContainer && (
        <Section title="Tasks in this story">
          <ul className={`${box} divide-y divide-gray-100 dark:divide-gray-700`}>
            {task.subtasks.map(s => (
              <li key={s.id}>
                <Link to={`/projects/${task.projectId}/issues/${s.id}`} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2.5 hover:bg-gray-50 dark:hover:bg-gray-700/50">
                  <span className="flex-1 min-w-40 text-sm font-medium text-gray-900 dark:text-white">{s.title}</span>
                  <span className="text-xs text-gray-500 dark:text-gray-400">{s.assignee?.name ?? 'Unassigned'}</span>
                  {s.endpoints.length > 0 && <ReadyBadge at={s.backendReadyAt} />}
                  {s.testCases.length > 0 && (
                    <span className="text-xs text-gray-500 dark:text-gray-400">{s.testCases.filter(t => t.status === 'passed').length}/{s.testCases.length} tests passed</span>
                  )}
                  <StatusBadge name={s.status.name} color={s.status.color} size="sm" />
                </Link>
              </li>
            ))}
          </ul>
        </Section>
      )}

      {userStory && (
        <Section title="User story" action={story && <Link to={`/projects/${task.projectId}/issues/${story.id}`} className={linkBtn}>Open story</Link>}>
          <p className={body}>{userStory}</p>
        </Section>
      )}

      {task.acceptanceCriteria.length > 0 && (
        <Section title="Done when">
          <ul className="space-y-1.5">
            {task.acceptanceCriteria.map((c, i) => (
              <li key={i}>
                <label className="flex items-start gap-2 text-sm text-gray-700 dark:text-gray-300">
                  <input type="checkbox" checked={c.done} disabled={!canWork || save.isPending} onChange={() => tick(i)} className="mt-0.5 rounded border-gray-300" />
                  <span className={c.done ? 'line-through text-gray-400' : ''}>{c.text}</span>
                </label>
              </li>
            ))}
          </ul>
        </Section>
      )}
      {!task.acceptanceCriteria.length && !!story?.acceptanceCriteria.length && (
        <Section title="The story is done when">
          <ul className="list-disc list-inside text-sm text-gray-700 dark:text-gray-300">{story.acceptanceCriteria.map((c, i) => <li key={i}>{c.text}</li>)}</ul>
        </Section>
      )}

      {(screenUrl || images.length > 0 || task.briefScreens.length > 0 || canWork) && (
        <Section title="UI screen" action={canWork && (
          <label className={`${linkBtn} cursor-pointer focus-within:underline`}>
            <ImagePlus size={12} /> {upload.isPending ? 'Uploading…' : 'Add image'}
            <input type="file" multiple accept="image/png,image/jpeg,image/webp,image/gif" className="sr-only" disabled={upload.isPending}
              onChange={e => { const files = [...(e.target.files ?? [])]; e.target.value = ''; if (files.length) upload.mutate(files); }} />
          </label>
        )}>
          {screenUrl && (
            <a href={screenUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm text-blue-600 dark:text-blue-400 hover:underline break-all mb-2">
              {screenUrl} <ExternalLink size={12} />
            </a>
          )}
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {images.map(s => (
              <div key={s.id} className="relative">
                <AuthImage src={`/issues/${s.issueId}/screens/${s.id}/file`} alt={s.filename} />
                {s.issueId === task.id && canWork && (canManage || s.uploaderId === userId) && (
                  <button onClick={() => removeImage.mutate(s.id)} aria-label={`Remove ${s.filename}`} className="absolute top-1 right-1 p-1 rounded-full bg-black/60 text-white hover:bg-black/80">
                    <X size={12} />
                  </button>
                )}
              </div>
            ))}
            {task.briefScreens.map(s => (
              <AuthImage key={s.id} src={`/projects/${task.projectId}/planner/brief/screenshots/${s.id}/file`} alt={s.caption || s.filename} />
            ))}
          </div>
        </Section>
      )}

      {task.prompt && (
        <Section title="Prompt" action={<CopyButton text={task.prompt} label="Copy prompt" />}>
          <pre className={`${box} p-3 text-xs font-mono text-gray-800 dark:text-gray-200 whitespace-pre-wrap break-words max-h-80 overflow-y-auto`}>{task.prompt}</pre>
        </Section>
      )}

      {task.waitingFor.filter(b => b.endpoints.length > 0 || b.backendReadyAt).map(b => (
        <Section key={b.id} title="From the backend team" action={<ReadyBadge at={b.backendReadyAt} />}>
          <p className="text-sm text-gray-500 dark:text-gray-400 mb-2">
            <Link to={`/projects/${task.projectId}/issues/${b.id}`} className="text-blue-600 dark:text-blue-400 hover:underline">{b.title}</Link>
            {' · '}{b.assignee?.name ?? 'Unassigned'}
            {!b.backendReadyAt && ' · This is a draft and may still change.'}
          </p>
          <Endpoints list={b.endpoints} />
          {b.testCases.length > 0 && <div className="mt-3"><TestResults tests={b.testCases} /></div>}
        </Section>
      ))}

      {!isContainer && isBackend && (
        <Section title="Backend endpoints" action={canWork && <button onClick={() => edit(['endpoints'])} className={linkBtn}><Pencil size={12} /> Edit endpoints</button>}>
          {task.endpoints.length > 0 ? <Endpoints list={task.endpoints} /> : <p className="text-sm text-gray-500 dark:text-gray-400">No endpoints yet.</p>}
          <div className="flex flex-wrap items-center gap-3 mt-3">
            <ReadyBadge at={task.backendReadyAt} />
            {canWork && (task.backendReadyAt
              ? <button onClick={() => ready.mutate(false)} disabled={ready.isPending} className={linkBtn}>Undo</button>
              : (
                <button onClick={() => ready.mutate(true)} disabled={ready.isPending} className="px-3 py-1.5 text-sm font-medium bg-green-600 hover:bg-green-700 text-white rounded-lg disabled:opacity-50">
                  Endpoints and test cases are ready
                </button>
              ))}
          </div>
        </Section>
      )}

      {task.instructions && <Section title="Instructions"><p className={body}>{task.instructions}</p></Section>}

      {!isContainer && git && (
        <Section title="Code">
          <div className={`${box} divide-y divide-gray-100 dark:divide-gray-700 text-sm text-gray-700 dark:text-gray-300`}>
            {([['Take the code from', from!, git.take], ['When finished, push to', to!, git.push]] as const).map(([name, link, commands]) => (
              <div key={name} className="p-3">
                <div className="flex items-start justify-between gap-3">
                  <p>{name}: <GitLink url={link} /></p>
                  <CopyButton text={commands} />
                </div>
                <pre className="mt-2 text-xs bg-gray-50 dark:bg-gray-900 text-gray-800 dark:text-gray-200 rounded p-2 overflow-x-auto">{commands}</pre>
              </div>
            ))}
          </div>
        </Section>
      )}

      {canEdit && (
        <p className="text-sm text-gray-500 dark:text-gray-400">
          {missing.length > 0 && <>Not added yet: {missing.join(', ')}. </>}
          <button onClick={() => edit(isContainer ? ['userStory', 'criteria', 'screen'] : ALL_FIELDS)} className={linkBtn}><Pencil size={12} /> Edit task details</button>
        </p>
      )}
    </div>
  );
}
