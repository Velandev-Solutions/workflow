import { useEffect, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { api } from '../../api/client';
import { toast } from '../Toast';
import { ConfirmDialog } from '../ConfirmDialog';
import { AuthImage } from '../AuthImage';
import { BriefResponse, ReferenceUiUrl, ScreenshotData, apiError } from './types';
import { Copy, Check, FolderGit2, ImagePlus, Link2, Loader2, Plus, Sparkles, Trash2, TriangleAlert, Upload } from 'lucide-react';

const input =
  'w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg text-sm bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-blue-500 focus:border-transparent';
const label = 'block text-xs font-semibold text-gray-500 dark:text-gray-400 mb-1';
const card = 'bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 p-5';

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
  const [functionality, setFunctionality] = useState(brief?.functionality ?? '');
  const [planningMode, setPlanningMode] = useState<'sprint' | 'daily' | 'both'>(
    (brief?.planningMode as 'sprint' | 'daily' | 'both') ?? 'both',
  );
  const [refUrls, setRefUrls] = useState<ReferenceUiUrl[]>(brief?.referenceUiUrls ?? []);
  const [newUrlLabel, setNewUrlLabel] = useState('');
  const [newUrl, setNewUrl] = useState('');
  const [sprintLengthDays, setSprintLengthDays] = useState(brief?.sprintLengthDays ?? 14);
  const [maxSprints, setMaxSprints] = useState(brief?.maxSprints ?? 4);
  const [removing, setRemoving] = useState<ScreenshotData | null>(null);
  const [copiedPack, setCopiedPack] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [importJson, setImportJson] = useState('');
  const [importLabel, setImportLabel] = useState('External AI');

  const dirty =
    !brief ||
    repoUrl.trim() !== (brief.repoUrl ?? '') ||
    prompt.trim() !== brief.prompt ||
    workDescription.trim() !== (brief.workDescription ?? '') ||
    functionality.trim() !== (brief.functionality ?? '') ||
    planningMode !== (brief.planningMode ?? 'both') ||
    JSON.stringify(refUrls) !== JSON.stringify(brief.referenceUiUrls ?? []) ||
    sprintLengthDays !== brief.sprintLengthDays ||
    maxSprints !== brief.maxSprints;

  const refresh = () => qc.invalidateQueries({ queryKey: ['planner-brief', projectId] });

  const saveBrief = async () =>
    api.put(`/projects/${projectId}/planner/brief`, {
      repoUrl: repoUrl.trim() || null,
      prompt: prompt.trim(),
      workDescription: workDescription.trim() || null,
      functionality: functionality.trim() || null,
      referenceUiUrls: refUrls,
      planningMode,
      sprintLengthDays,
      maxSprints,
    });

  const copyPromptPack = async () => {
    try {
      if (dirty && prompt.trim().length >= 10) await saveBrief();
      const res = await api.get(`/projects/${projectId}/planner/prompt-pack`);
      await navigator.clipboard.writeText(res.data.data.promptText);
      setCopiedPack(true);
      setTimeout(() => setCopiedPack(false), 2000);
      toast('success', 'Prompt pack + JSON schema copied — paste into any AI');
    } catch (e: unknown) {
      toast('error', apiError(e, 'Could not build prompt pack'));
    }
  };

  const importPlan = useMutation({
    mutationFn: () => {
      const parsed = JSON.parse(importJson.trim());
      return api.post(`/projects/${projectId}/planner/import`, { plan: parsed, sourceLabel: importLabel.trim() || 'External AI' });
    },
    onSuccess: () => {
      setShowImport(false);
      setImportJson('');
      qc.invalidateQueries({ queryKey: ['planner-runs', projectId] });
      onGenerated();
      toast('success', 'AI plan imported for review');
    },
    onError: (e: unknown) => {
      if (e instanceof SyntaxError) return toast('error', 'Invalid JSON — paste only the JSON object.');
      toast('error', apiError(e, 'Plan failed validation'));
    },
  });

  const addRefUrl = () => {
    if (!newUrlLabel.trim() || !/^https?:\/\//i.test(newUrl.trim())) {
      return toast('error', 'Enter a label and a valid http(s):// URL');
    }
    setRefUrls(prev => [...prev, { label: newUrlLabel.trim(), url: newUrl.trim() }]);
    setNewUrlLabel('');
    setNewUrl('');
  };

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
        <div className="flex gap-3 p-4 rounded-xl border border-purple-200 bg-purple-50 dark:bg-purple-900/20 dark:border-purple-800 text-sm text-purple-900 dark:text-purple-200">
          <Sparkles size={18} className="flex-shrink-0 mt-0.5" />
          <p>Save the brief here, then ask Claude to plan this project. Claude sends the plan here through <Link to="/ai-connect" className="font-medium underline">AI Connect</Link>, and you approve it below. No API key is needed.</p>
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

          <div>
            <label className={label} htmlFor="func">Functionality & features of project</label>
            <textarea id="func" value={functionality} onChange={e => setFunctionality(e.target.value)} rows={3} maxLength={8000} className={input}
              placeholder="List key modules, user flows, API integrations, roles, validations…" />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className={label} htmlFor="mode">Planning mode</label>
              <select id="mode" value={planningMode} onChange={e => setPlanningMode(e.target.value as 'sprint' | 'daily' | 'both')} className={input}>
                <option value="both">Sprints + Daily Work</option>
                <option value="daily">Daily Work Dispatch</option>
                <option value="sprint">Sprints Only</option>
              </select>
            </div>
            <div>
              <label className={label} htmlFor="len">Sprint length (days)</label>
              <input id="len" type="number" min={1} max={42} value={sprintLengthDays} onChange={e => setSprintLengthDays(Math.min(42, Math.max(1, Number(e.target.value) || 1)))} className={input} />
            </div>
            <div>
              <label className={label} htmlFor="max">Max sprints</label>
              <input id="max" type="number" min={1} max={12} value={maxSprints} onChange={e => setMaxSprints(Math.min(12, Math.max(1, Number(e.target.value) || 1)))} className={input} />
            </div>
          </div>

          <div>
            <label className={label}>Reference UI links (Figma / Prototype / Live site)</label>
            {refUrls.length > 0 && (
              <div className="space-y-1.5 mb-2">
                {refUrls.map((u, idx) => (
                  <div key={idx} className="flex items-center gap-2 text-xs px-2.5 py-1.5 rounded-lg bg-gray-50 dark:bg-gray-900/40 border border-gray-200 dark:border-gray-700">
                    <Link2 size={12} className="text-blue-500 flex-shrink-0" />
                    <span className="font-medium text-gray-800 dark:text-gray-200">{u.label}</span>
                    <a href={u.url} target="_blank" rel="noreferrer" className="text-blue-600 truncate flex-1 hover:underline">{u.url}</a>
                    <button onClick={() => setRefUrls(prev => prev.filter((_, i) => i !== idx))} className="text-gray-400 hover:text-rose-500">
                      <Trash2 size={12} />
                    </button>
                  </div>
                ))}
              </div>
            )}
            <div className="flex flex-wrap sm:flex-nowrap gap-2">
              <input value={newUrlLabel} onChange={e => setNewUrlLabel(e.target.value)} placeholder="Label (e.g. Figma Dashboard)" className={`${input} sm:w-48`} />
              <input value={newUrl} onChange={e => setNewUrl(e.target.value)} placeholder="https://www.figma.com/..." className={`${input} flex-1`} />
              <button type="button" onClick={addRefUrl} className="px-3 py-2 text-xs font-medium rounded-lg border border-gray-300 dark:border-gray-600 hover:bg-gray-50 dark:hover:bg-gray-700 flex items-center gap-1">
                <Plus size={13} /> Add
              </button>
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
                  <AuthImage src={`/projects/${projectId}/planner/brief/screenshots/${s.id}/file`} alt={s.caption || s.filename} />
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

      <div className="flex flex-wrap items-center justify-end gap-2.5">
        <button
          onClick={copyPromptPack}
          className="px-3.5 py-2 text-sm font-medium border border-purple-300 dark:border-purple-700 rounded-lg text-purple-700 dark:text-purple-300 hover:bg-purple-50 dark:hover:bg-purple-900/20 flex items-center gap-1.5 mr-auto"
          title="Copy project brief, team roster, and JSON schema to use in any external AI"
        >
          {copiedPack ? <Check size={14} /> : <Copy size={14} />}
          {copiedPack ? 'Copied!' : 'Copy AI Prompt Pack'}
        </button>
        <button
          onClick={() => setShowImport(v => !v)}
          className="px-3.5 py-2 text-sm font-medium border border-gray-300 dark:border-gray-600 rounded-lg text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700 flex items-center gap-1.5"
        >
          <Upload size={14} /> Import AI JSON
        </button>
        <button
          onClick={() => save.mutate()}
          disabled={!dirty || prompt.trim().length < 10 || save.isPending}
          className="px-4 py-2 text-sm font-medium border border-gray-300 dark:border-gray-600 rounded-lg text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700 disabled:opacity-50"
        >
          {save.isPending ? 'Saving…' : 'Save brief'}
        </button>
        {aiConfigured && <button
          onClick={() => generate.mutate()}
          disabled={!canGenerate}
          className="px-4 py-2 text-sm font-medium bg-purple-600 hover:bg-purple-700 text-white rounded-lg disabled:opacity-50 flex items-center gap-1.5"
        >
          {generating || generate.isPending ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
          {generating ? 'Generating…' : 'Generate plan with Claude'}
        </button>}
      </div>

      {showImport && (
        <div className={`${card} space-y-3 border-purple-200 dark:border-purple-800`}>
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-gray-900 dark:text-white">Import External AI Plan JSON</h3>
            <input
              value={importLabel}
              onChange={e => setImportLabel(e.target.value)}
              placeholder="Source label (e.g. ChatGPT / Claude)"
              className="px-2.5 py-1 text-xs rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-white w-48"
            />
          </div>
          <textarea
            value={importJson}
            onChange={e => setImportJson(e.target.value)}
            rows={7}
            placeholder='{"summary":"...","assumptions":[],"risks":[],"epics":[...],"sprints":[...],"issues":[...]}'
            className={`${input} font-mono text-xs`}
          />
          <div className="flex justify-end gap-2">
            <button onClick={() => setShowImport(false)} className="px-3 py-1.5 text-xs rounded-lg border border-gray-300 dark:border-gray-600">Cancel</button>
            <button
              onClick={() => importPlan.mutate()}
              disabled={!importJson.trim() || importPlan.isPending}
              className="px-4 py-1.5 text-xs font-medium rounded-lg bg-purple-600 hover:bg-purple-700 text-white disabled:opacity-50"
            >
              {importPlan.isPending ? 'Validating…' : 'Validate & Review Plan'}
            </button>
          </div>
        </div>
      )}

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
