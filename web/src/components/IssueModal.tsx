import { useState } from 'react';
import { X } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { api } from '../api/client';
import { usePermissions } from '../hooks/usePermissions';
import { useAuthStore } from '../store/authStore';
import { toast } from './Toast';
import { MemberRow, apiError } from './planner/types';
import { TaskDetailFields, inputCls, labelCls } from './TaskDetailFields';
import { type Draft, type DraftField, toDraft, toPayload } from './taskDetails';

interface Props {
  projectId: string;
  onClose: () => void;
  onCreated: () => void;
}

const STORY: DraftField[] = ['userStory', 'criteria', 'screen'];
const UI: DraftField[] = ['prompt', 'instructions', 'git'];
const BACKEND: DraftField[] = ['prompt', 'endpoints', 'tests', 'instructions', 'git'];
const SINGLE: DraftField[] = [...STORY, ...BACKEND];

interface Part { assigneeId: string; draft: Draft }
const emptyPart = (): Part => ({ assigneeId: '', draft: toDraft() });

function Assignee({ label, value, onChange, people }: { label: string; value: string; onChange: (v: string) => void; people: MemberRow[] }) {
  return (
    <label className="block">
      <span className={labelCls}>{label}</span>
      <select value={value} onChange={e => onChange(e.target.value)} className={inputCls}>
        <option value="">Unassigned</option>
        {people.map(m => <option key={m.userId} value={m.userId}>{m.user.name}{m.skills?.length ? ` (${m.skills.join(', ')})` : ''}</option>)}
      </select>
    </label>
  );
}

export function IssueModal({ projectId, onClose, onCreated }: Props) {
  const me = useAuthStore(s => s.user);
  const { canManageProject } = usePermissions({ projectId });
  const [mode, setMode] = useState<'feature' | 'single'>('single');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState('medium');
  const [type, setType] = useState('task');
  const [storyPoints, setStoryPoints] = useState('');
  const [main, setMain] = useState(emptyPart); // the single task, or the story
  const [ui, setUi] = useState(emptyPart);
  const [backend, setBackend] = useState(emptyPart);
  const [images, setImages] = useState<File[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const { data: members = [] } = useQuery({
    queryKey: ['project-members', projectId],
    queryFn: () => api.get(`/projects/${projectId}/members`).then(r => (r.data.data || []) as MemberRow[]),
    enabled: !!projectId
  });
  // Employees can only raise work for themselves
  const people = members.filter(m => m.role !== 'viewer' && (canManageProject || m.userId === me?.id));
  const feature = mode === 'feature';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    setLoading(true);
    setError('');
    const part = (p: Part, show: DraftField[]) => ({ assigneeId: p.assigneeId || null, ...toPayload(p.draft, show) });
    const base = { projectId, title: title.trim(), description, priority };
    try {
      const { data } = feature
        ? await api.post('/issues/feature', { ...base, ...toPayload(main.draft, STORY), ui: part(ui, UI), backend: part(backend, BACKEND) })
        : await api.post('/issues', { ...base, type, ...part(main, SINGLE), ...(storyPoints ? { storyPoints: parseInt(storyPoints) } : {}) });
      if (images.length) {
        const form = new FormData();
        images.forEach(f => form.append('files', f));
        await api.post(`/issues/${feature ? data.data.story.id : data.data.id}/screens`, form)
          .catch((err: unknown) => toast('error', `Task created, but the images were not added: ${apiError(err, 'upload failed')}`));
      }
      onCreated();
      onClose();
    } catch (err: unknown) {
      setError(apiError(err, 'Failed to create the task'));
    } finally {
      setLoading(false);
    }
  };

  const modeBtn = (m: typeof mode, name: string, hint: string) => (
    <label className={`flex-1 cursor-pointer rounded-lg border px-3 py-2 ${mode === m ? 'border-blue-500 bg-blue-50 dark:bg-blue-900/20' : 'border-gray-200 dark:border-gray-600'}`}>
      <input type="radio" name="mode" className="sr-only peer" checked={mode === m} onChange={() => setMode(m)} />
      <span className="block text-sm font-medium text-gray-900 dark:text-white peer-focus-visible:underline">{name}</span>
      <span className="block text-xs text-gray-500 dark:text-gray-400">{hint}</span>
    </label>
  );

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <div role="dialog" aria-modal="true" aria-labelledby="create-task-title" className="bg-white dark:bg-gray-800 rounded-xl shadow-2xl w-full max-w-2xl max-h-[92vh] flex flex-col">
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200 dark:border-gray-700">
          <h2 id="create-task-title" className="text-lg font-semibold text-gray-900 dark:text-white">Create task</h2>
          <button onClick={onClose} aria-label="Close" className="p-1 rounded hover:bg-gray-100 dark:hover:bg-gray-700 text-gray-500">
            <X size={18} />
          </button>
        </div>
        <form onSubmit={handleSubmit} className="flex flex-col min-h-0">
          <div className="p-6 space-y-4 overflow-y-auto">
            {canManageProject && (
              <div className="flex gap-3">
                {modeBtn('single', 'One task', 'For one person')}
                {modeBtn('feature', 'User story', 'Makes a UI task and a backend task, linked together')}
              </div>
            )}
            <label className="block">
              <span className={labelCls}>Title *</span>
              <input value={title} onChange={e => setTitle(e.target.value)} required autoFocus maxLength={200} className={inputCls} placeholder={feature ? 'Customer login' : 'Task title'} />
            </label>
            <label className="block">
              <span className={labelCls}>Description</span>
              <textarea value={description} onChange={e => setDescription(e.target.value)} rows={2} className={`${inputCls} resize-y`} />
            </label>
            <div className="grid grid-cols-2 gap-4">
              <label className="block">
                <span className={labelCls}>Priority</span>
                <select value={priority} onChange={e => setPriority(e.target.value)} className={inputCls}>
                  <option value="none">None</option>
                  <option value="low">Low</option>
                  <option value="medium">Medium</option>
                  <option value="high">High</option>
                  <option value="critical">Critical</option>
                </select>
              </label>
              {!feature && (
                <>
                  <label className="block">
                    <span className={labelCls}>Type</span>
                    <select value={type} onChange={e => setType(e.target.value)} className={inputCls}>
                      <option value="task">Task</option>
                      <option value="bug">Bug</option>
                      <option value="story">Story</option>
                      <option value="epic">Epic</option>
                    </select>
                  </label>
                  <Assignee label="Assign to" value={main.assigneeId} onChange={assigneeId => setMain({ ...main, assigneeId })} people={people} />
                  <label className="block">
                    <span className={labelCls}>Story points</span>
                    <input type="number" min="0" value={storyPoints} onChange={e => setStoryPoints(e.target.value)} className={inputCls} />
                  </label>
                </>
              )}
            </div>

            <TaskDetailFields value={main.draft} onChange={draft => setMain({ ...main, draft })} show={STORY} />
            <label className="block">
              <span className={labelCls}>UI screen images</span>
              <input type="file" multiple accept="image/png,image/jpeg,image/webp,image/gif" onChange={e => setImages([...(e.target.files ?? [])])}
                className="block w-full text-sm text-gray-500 file:mr-3 file:px-3 file:py-1.5 file:rounded-lg file:border-0 file:bg-gray-100 dark:file:bg-gray-700 file:text-gray-700 dark:file:text-gray-200" />
            </label>

            {!feature && <TaskDetailFields value={main.draft} onChange={draft => setMain({ ...main, draft })} show={BACKEND} />}
            {feature && ([['UI task', ui, setUi, UI], ['Backend task', backend, setBackend, BACKEND]] as const).map(([name, part, setPart, show]) => (
              <section key={name} aria-label={name} className="rounded-xl border border-gray-200 dark:border-gray-700 p-4 space-y-4">
                <h3 className="text-sm font-semibold text-gray-900 dark:text-white">{name}</h3>
                <Assignee label="Assign to" value={part.assigneeId} onChange={assigneeId => setPart({ ...part, assigneeId })} people={people} />
                <TaskDetailFields value={part.draft} onChange={draft => setPart({ ...part, draft })} show={[...show]} />
              </section>
            ))}
          </div>
          <div className="px-6 py-4 border-t border-gray-200 dark:border-gray-700">
            {error && <p role="alert" className="mb-3 text-sm text-red-700 dark:text-red-400">{error}</p>}
            <div className="flex justify-end gap-3">
              <button type="button" onClick={onClose} className="px-4 py-2 text-sm text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg">
                Cancel
              </button>
              <button type="submit" disabled={loading} className="px-4 py-2 text-sm bg-blue-600 hover:bg-blue-700 text-white rounded-lg disabled:opacity-50 font-medium">
                {loading ? 'Creating…' : feature ? 'Create story and tasks' : 'Create task'}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
