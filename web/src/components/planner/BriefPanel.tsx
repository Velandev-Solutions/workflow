import { useEffect, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../../api/client';
import { toast } from '../Toast';
import { ConfirmDialog } from '../ConfirmDialog';
import { BriefResponse, ScreenshotData, apiError } from './types';
import { FolderGit2, ImagePlus, Loader2, Sparkles, Trash2, TriangleAlert } from 'lucide-react';

const input =
  'w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg text-sm bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-blue-500 focus:border-transparent';
const label = 'block text-xs font-semibold text-gray-500 dark:text-gray-400 mb-1';
const card = 'bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 p-5';

/** Screenshots live behind auth, so fetch as a blob instead of using a bare <img src>. */
function Thumb({ projectId, shot }: { projectId: string; shot: ScreenshotData }) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let revoked = false;
    let objectUrl: string | null = null;
    api
      .get(`/projects/${projectId}/planner/brief/screenshots/${shot.id}/file`, { responseType: 'blob' })
      .then(r => {
        if (revoked) return;
        objectUrl = URL.createObjectURL(r.data);
        setUrl(objectUrl);
      })
      .catch(() => !revoked && setFailed(true));
    return () => {
      revoked = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [projectId, shot.id]);

  if (failed) return <div className="w-full h-28 rounded-lg bg-gray-100 dark:bg-gray-700 flex items-center justify-center text-xs text-gray-400">Preview unavailable</div>;
  if (!url) return <div className="w-full h-28 rounded-lg bg-gray-100 dark:bg-gray-700 animate-pulse" />;
  return <img src={url} alt={shot.caption || shot.filename} className="w-full h-28 object-cover rounded-lg border border-gray-200 dark:border-gray-600" />;
}

interface Props {
  projectId: string;
  data: BriefResponse;
  generating: boolean;
  onGenerated: () => void;
}

export function BriefPanel({ projectId, data, generating, onGenerated }: Props) {
  const qc = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);
  const { brief, screenshots, aiConfigured, limits } = data;

  const [repoUrl, setRepoUrl] = useState(brief?.repoUrl ?? '');
  const [prompt, setPrompt] = useState(brief?.prompt ?? '');
  const [workDescription, setWorkDescription] = useState(brief?.workDescription ?? '');
  const [sprintLengthDays, setSprintLengthDays] = useState(brief?.sprintLengthDays ?? 14);
  const [maxSprints, setMaxSprints] = useState(brief?.maxSprints ?? 4);
  const [removing, setRemoving] = useState<ScreenshotData | null>(null);

  const dirty =
    !brief ||
    repoUrl.trim() !== (brief.repoUrl ?? '') ||
    prompt.trim() !== brief.prompt ||
    workDescription.trim() !== (brief.workDescription ?? '') ||
    sprintLengthDays !== brief.sprintLengthDays ||
    maxSprints !== brief.maxSprints;

  const refresh = () => qc.invalidateQueries({ queryKey: ['planner-brief', projectId] });

  const saveBrief = async () =>
    api.put(`/projects/${projectId}/planner/brief`, {
      repoUrl: repoUrl.trim() || null,
      prompt: prompt.trim(),
      workDescription: workDescription.trim() || null,
      sprintLengthDays,
      maxSprints,
    });

  const save = useMutation({
    mutationFn: saveBrief,
    onSuccess: () => { refresh(); toast('success', 'Brief saved'); },
    onError: (e: unknown) => toast('error', apiError(e, 'Could not save the brief')),
  });

  const generate = useMutation({
    mutationFn: async () => {
      if (dirty) await saveBrief();
      return api.post(`/projects/${projectId}/planner/generate`);
    },
    onSuccess: () => { refresh(); onGenerated(); },
    onError: (e: unknown) => toast('error', apiError(e, 'Could not start plan generation')),
  });

  const upload = useMutation({
    mutationFn: async (files: File[]) => {
      const form = new FormData();
      files.forEach(f => form.append('files', f));
      return api.post(`/projects/${projectId}/planner/brief/screenshots`, form);
    },
    onSuccess: () => { refresh(); toast('success', 'Screenshots added'); },
    onError: (e: unknown) => toast('error', apiError(e, 'Upload failed')),
  });

  const caption = useMutation({
    mutationFn: ({ id, value }: { id: string; value: string }) =>
      api.put(`/projects/${projectId}/planner/brief/screenshots/${id}`, { caption: value.trim() || null }),
    onSuccess: refresh,
    onError: (e: unknown) => toast('error', apiError(e, 'Could not save the caption')),
  });

  const removeShot = useMutation({
    mutationFn: (id: string) => api.delete(`/projects/${projectId}/planner/brief/screenshots/${id}`),
    onSuccess: () => { refresh(); setRemoving(null); },
    onError: (e: unknown) => toast('error', apiError(e, 'Could not remove the screenshot')),
  });

  const onPick = (list: FileList | null) => {
    if (!list || list.length === 0) return;
    const files = Array.from(list);
    const tooBig = files.find(f => f.size > limits.maxScreenshotMB * 1024 * 1024);
    if (tooBig) return toast('error', `"${tooBig.name}" is larger than ${limits.maxScreenshotMB} MB.`);
    if (screenshots.length + files.length > limits.maxScreenshots) {
      return toast('error', `A brief can have at most ${limits.maxScreenshots} screenshots.`);
    }
    upload.mutate(files);
    if (fileRef.current) fileRef.current.value = '';
  };

  const canGenerate = aiConfigured && prompt.trim().length >= 10 && !generating && !generate.isPending;

  return (
    <div className="space-y-4">
      {!aiConfigured && (
        <div className="flex gap-3 p-4 rounded-xl border border-amber-300 bg-amber-50 dark:bg-amber-900/20 dark:border-amber-700 text-sm text-amber-800 dark:text-amber-300">
          <TriangleAlert size={18} className="flex-shrink-0 mt-0.5" />
          <p>AI planning is not configured on this server. Ask an admin to set <code className="font-mono">ANTHROPIC_API_KEY</code> in the API environment. You can still save the brief.</p>
        </div>
      )}

      <div className={card}>
        <h2 className="text-sm font-semibold text-gray-900 dark:text-white mb-4">Project brief</h2>
        <div className="space-y-4">
          <div>
            <label className={label} htmlFor="repo">Codebase URL (optional)</label>
            <div className="relative">
              <FolderGit2 size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
              <input id="repo" value={repoUrl} onChange={e => setRepoUrl(e.target.value)} placeholder="https://github.com/owner/repo" className={`${input} pl-8`} />
            </div>
            <p className="text-xs text-gray-400 mt-1">Claude reads the file tree, README, manifests and key source files to ground the plan in what exists. Leave empty for a new project.</p>
          </div>

          <div>
            <label className={label} htmlFor="prompt">What needs to be built</label>
            <textarea id="prompt" value={prompt} onChange={e => setPrompt(e.target.value)} rows={4} maxLength={8000} className={input}
              placeholder="e.g. Add a customer-facing billing portal where users can view invoices, update their card, and download receipts." />
          </div>

          <div>
            <label className={label} htmlFor="work">Work description (optional)</label>
            <textarea id="work" value={workDescription} onChange={e => setWorkDescription(e.target.value)} rows={3} maxLength={8000} className={input}
              placeholder="Scope limits, deadlines, tech constraints, must-haves, things to avoid…" />
          </div>

          <div className="grid grid-cols-2 gap-3 max-w-md">
            <div>
              <label className={label} htmlFor="len">Sprint length (days)</label>
              <input id="len" type="number" min={1} max={42} value={sprintLengthDays} onChange={e => setSprintLengthDays(Math.min(42, Math.max(1, Number(e.target.value) || 1)))} className={input} />
            </div>
            <div>
              <label className={label} htmlFor="max">Max sprints</label>
              <input id="max" type="number" min={1} max={12} value={maxSprints} onChange={e => setMaxSprints(Math.min(12, Math.max(1, Number(e.target.value) || 1)))} className={input} />
            </div>
          </div>
        </div>
      </div>

      <div className={card}>
        <div className="flex items-center justify-between mb-3">
          <div>
            <h2 className="text-sm font-semibold text-gray-900 dark:text-white">Design screenshots</h2>
            <p className="text-xs text-gray-400 mt-0.5">PNG, JPEG, WebP or GIF · up to {limits.maxScreenshots} images · {limits.maxScreenshotMB} MB each. Claude reads them to describe the UI each task must build.</p>
          </div>
          <button
            onClick={() => fileRef.current?.click()}
            disabled={!brief || upload.isPending || screenshots.length >= limits.maxScreenshots}
            title={brief ? undefined : 'Save the brief first'}
            className="px-3 py-1.5 text-sm font-medium border border-gray-300 dark:border-gray-600 rounded-lg text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700 disabled:opacity-50 flex items-center gap-1.5"
          >
            {upload.isPending ? <Loader2 size={14} className="animate-spin" /> : <ImagePlus size={14} />} Add images
          </button>
          <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif" multiple hidden onChange={e => onPick(e.target.files)} />
        </div>

        {!brief && <p className="text-xs text-gray-400">Save the brief to start attaching screenshots.</p>}

        {screenshots.length > 0 && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {screenshots.map((s, i) => (
              <div key={s.id} className="space-y-1.5">
                <div className="relative group">
                  <Thumb projectId={projectId} shot={s} />
                  <span className="absolute top-1.5 left-1.5 text-[10px] font-semibold bg-black/60 text-white px-1.5 py-0.5 rounded">Screenshot {i + 1}</span>
                  <button
                    onClick={() => setRemoving(s)}
                    className="absolute top-1.5 right-1.5 p-1 rounded bg-black/60 text-white opacity-0 group-hover:opacity-100 focus:opacity-100"
                    aria-label={`Remove ${s.filename}`}
                  >
                    <Trash2 size={12} />
                  </button>
                </div>
                <input
                  defaultValue={s.caption ?? ''}
                  onBlur={e => e.target.value.trim() !== (s.caption ?? '') && caption.mutate({ id: s.id, value: e.target.value })}
                  placeholder="Caption, e.g. Login page"
                  maxLength={300}
                  className="w-full px-2 py-1 border border-gray-200 dark:border-gray-600 rounded text-xs bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
                />
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="flex items-center justify-end gap-3">
        <button
          onClick={() => save.mutate()}
          disabled={!dirty || prompt.trim().length < 10 || save.isPending}
          className="px-4 py-2 text-sm font-medium border border-gray-300 dark:border-gray-600 rounded-lg text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700 disabled:opacity-50"
        >
          {save.isPending ? 'Saving…' : 'Save brief'}
        </button>
        <button
          onClick={() => generate.mutate()}
          disabled={!canGenerate}
          className="px-4 py-2 text-sm font-medium bg-purple-600 hover:bg-purple-700 text-white rounded-lg disabled:opacity-50 flex items-center gap-1.5"
        >
          {generating || generate.isPending ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
          {generating ? 'Generating…' : 'Generate plan with Claude'}
        </button>
      </div>

      {removing && (
        <ConfirmDialog
          title="Remove screenshot"
          message={`Remove "${removing.filename}" from the brief?`}
          confirmLabel="Remove"
          danger
          onConfirm={() => removeShot.mutate(removing.id)}
          onCancel={() => setRemoving(null)}
        />
      )}
    </div>
  );
}
