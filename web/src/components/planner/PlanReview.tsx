import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../../api/client';
import { toast } from '../Toast';
import { ConfirmDialog } from '../ConfirmDialog';
import { PriorityBadge } from '../PriorityBadge';
import { MemberRow, PlanIssue, RunDetail, apiError } from './types';
import { CheckCircle2, ChevronDown, ChevronRight, FlaskConical, GitBranch, TriangleAlert } from 'lucide-react';

const card = 'bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700';
const DAY = 86_400_000;

function IssueRow({
  issue, storyTitle, hasTasks, members, assigneeId, included, readOnly, onAssign, onToggle,
}: {
  issue: PlanIssue;
  /** the user story this task belongs to */
  storyTitle?: string;
  /** a story whose work is in its UI and backend tasks */
  hasTasks: boolean;
  members: MemberRow[];
  assigneeId: string | null;
  included: boolean;
  readOnly: boolean;
  onAssign: (userId: string | null) => void;
  onToggle: () => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className={`border-t border-gray-100 dark:border-gray-700 ${included ? '' : 'opacity-50'}`}>
      <div className="flex items-center gap-3 px-4 py-2.5">
        {!readOnly && (
          <input type="checkbox" checked={included} onChange={onToggle} aria-label={`Include ${issue.title}`} className="rounded border-gray-300" />
        )}
        <button onClick={() => setOpen(o => !o)} className="text-gray-400 hover:text-gray-600" aria-label={open ? 'Collapse' : 'Expand'}>
          {open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
        </button>
        <span className="text-[10px] uppercase font-semibold tracking-wide px-1.5 py-0.5 rounded bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300">{issue.type}</span>
        <div className="flex-1 min-w-0">
          <p className={`text-sm text-gray-900 dark:text-white truncate ${included ? '' : 'line-through'}`}>{issue.title}</p>
          <p className="text-xs text-gray-400 flex items-center gap-2">
            {storyTitle && <span className="truncate">Part of “{storyTitle}”</span>}
            <span>{hasTasks ? 'done through its tasks' : `needs ${issue.requiredRole}`}</span>
            {!hasTasks && issue.estimatedHours != null && <span>{issue.estimatedHours}h</span>}
            {issue.dayOffset != null && <span>Day {issue.dayOffset + 1}</span>}
            {issue.dependsOn.length > 0 && (
              <span className="inline-flex items-center gap-0.5"><GitBranch size={10} /> after {issue.dependsOn.join(', ')}</span>
            )}
            <span className="inline-flex items-center gap-0.5"><FlaskConical size={10} /> {issue.testCases.length}</span>
          </p>
        </div>
        <PriorityBadge priority={issue.priority} showLabel={false} />
        <span className="text-xs font-semibold text-gray-600 dark:text-gray-300 w-10 text-center bg-gray-100 dark:bg-gray-700 rounded-full py-0.5" title="Story points">
          {hasTasks ? '–' : issue.storyPoints}
        </span>
        {hasTasks ? <span className="w-40" /> : <select
          value={assigneeId ?? ''}
          onChange={e => onAssign(e.target.value || null)}
          disabled={readOnly || !included}
          aria-label={`Assignee for ${issue.title}`}
          className="w-40 text-xs border border-gray-200 dark:border-gray-600 rounded-lg px-2 py-1 bg-white dark:bg-gray-700 text-gray-700 dark:text-gray-300 disabled:opacity-60"
        >
          <option value="">Unassigned</option>
          {members.map(m => <option key={m.userId} value={m.userId}>{m.user.name}</option>)}
        </select>}
      </div>

      {open && (
        <div className="px-12 pb-4 space-y-3 text-sm">
          <p className="text-gray-700 dark:text-gray-300 whitespace-pre-wrap">{issue.description}</p>
          {([
            ['User story', issue.userStory], ['UI screen', issue.uiScreenUrl], ['Prompt', issue.prompt], ['Instructions', issue.instructions],
            ['Take the code from', issue.repoUrl], ['Push the work to', issue.pushRepoUrl],
          ] as const).filter(([, v]) => v).map(([name, v]) => (
            <div key={name}>
              <h4 className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-1">{name}</h4>
              <p className="text-gray-700 dark:text-gray-300 whitespace-pre-wrap break-words">{v}</p>
            </div>
          ))}
          {!!issue.endpoints?.length && (
            <div>
              <h4 className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-1">Backend endpoints (draft)</h4>
              <ul className="space-y-1 text-gray-700 dark:text-gray-300">
                {issue.endpoints.map((e, i) => (
                  <li key={i}>
                    <code className="font-mono text-xs">{e.method} {e.path}</code> {e.description}
                    {e.request && <pre className="text-xs whitespace-pre-wrap text-gray-500 dark:text-gray-400">Input: {e.request}</pre>}
                    {e.response && <pre className="text-xs whitespace-pre-wrap text-gray-500 dark:text-gray-400">Output: {e.response}</pre>}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div>
            <h4 className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-1">Acceptance criteria</h4>
            <ul className="list-disc list-inside space-y-0.5 text-gray-700 dark:text-gray-300">
              {issue.acceptanceCriteria.map((c, i) => <li key={i}>{c}</li>)}
            </ul>
          </div>
          {issue.designNotes && (
            <div>
              <h4 className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-1">Design notes</h4>
              <p className="text-gray-700 dark:text-gray-300 whitespace-pre-wrap">{issue.designNotes}</p>
            </div>
          )}
          <div>
            <h4 className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-1">Test cases ({issue.testCases.length})</h4>
            <div className="space-y-2">
              {issue.testCases.map((t, i) => (
                <div key={i} className="rounded-lg border border-gray-200 dark:border-gray-700 px-3 py-2">
                  <p className="text-gray-900 dark:text-white font-medium">
                    {t.title} <span className="text-xs font-normal text-gray-400 capitalize">· {t.type} · {t.priority}</span>
                  </p>
                  {t.preconditions && <p className="text-xs text-gray-500 mt-0.5">Given: {t.preconditions}</p>}
                  <ol className="mt-1 space-y-0.5 text-xs text-gray-600 dark:text-gray-400 list-decimal list-inside">
                    {t.steps.map((s, j) => <li key={j}>{s.action} <span className="text-gray-400">→ {s.expected}</span></li>)}
                  </ol>
                  <p className="text-xs text-gray-700 dark:text-gray-300 mt-1"><span className="font-medium">Expected:</span> {t.expectedResult}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

interface Props {
  projectId: string;
  run: RunDetail;
  members: MemberRow[]; // assignable members only
  sprintLengthDays: number;
}

export function PlanReview({ projectId, run, members, sprintLengthDays }: Props) {
  const qc = useQueryClient();
  const plan = run.plan!;
  const readOnly = run.status !== 'ready';

  const [assignments, setAssignments] = useState<Record<string, string | null>>(run.assignments);
  const [excluded, setExcluded] = useState<Set<string>>(new Set());
  const [startDate, setStartDate] = useState(new Date().toISOString().slice(0, 10));
  const [scheduleDaily, setScheduleDaily] = useState(true);
  const [confirmApply, setConfirmApply] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  const included = useMemo(() => plan.issues.filter(i => !excluded.has(i.ref)), [plan, excluded]);
  const sprintsInUse = plan.sprints.filter(s => included.some(i => i.sprintRef === s.ref));
  // Stories with their own UI and backend tasks carry no points or assignee
  const storyRefs = new Set(plan.issues.map(i => i.storyRef).filter(Boolean));
  const points = (i: PlanIssue) => (storyRefs.has(i.ref) ? 0 : i.storyPoints);
  const rowProps = (i: PlanIssue) => ({ hasTasks: storyRefs.has(i.ref), storyTitle: plan.issues.find(s => s.ref === i.storyRef)?.title });
  const epicTitle = (ref: string | null) => plan.epics.find(e => e.ref === ref)?.title;

  // Points per member per sprint, against their capacity — the thing a manager actually checks
  const load = useMemo(() => {
    const m = new Map<string, Map<string, number>>();
    for (const i of included) {
      const u = assignments[i.ref];
      if (!u) continue;
      const bySprint = m.get(u) ?? new Map<string, number>();
      const key = i.sprintRef ?? '~backlog';
      bySprint.set(key, (bySprint.get(key) ?? 0) + i.storyPoints);
      m.set(u, bySprint);
    }
    return m;
  }, [included, assignments]);

  const unassigned = included.filter(i => !storyRefs.has(i.ref) && !assignments[i.ref]).length;
  const totalPoints = included.reduce((s, i) => s + points(i), 0);
  const totalTests = included.reduce((s, i) => s + i.testCases.length, 0);

  const invalidate = () => {
    for (const key of ['board', 'backlog-issues', 'sprints', 'test-cases', 'test-summary', 'project', 'planner-runs', 'planner-run']) {
      qc.invalidateQueries({ queryKey: [key] });
    }
  };

  const apply = useMutation({
    mutationFn: () =>
      api.post(`/projects/${projectId}/planner/runs/${run.id}/apply`, {
        assignments, excludedRefs: [...excluded], startDate, scheduleDaily,
      }),
    onSuccess: res => {
      const d = res.data.data;
      toast('success', `Created ${d.issues} issues, ${d.sprints} sprints and ${d.testCases} test cases`);
      setConfirmApply(false);
      invalidate();
    },
    onError: (e: unknown) => { setConfirmApply(false); toast('error', apiError(e, 'Could not apply the plan')); invalidate(); },
  });

  const discard = useMutation({
    mutationFn: () => api.post(`/projects/${projectId}/planner/runs/${run.id}/discard`),
    onSuccess: () => { setConfirmDiscard(false); invalidate(); },
    onError: (e: unknown) => { setConfirmDiscard(false); toast('error', apiError(e, 'Could not discard the plan')); },
  });

  const toggle = (ref: string) =>
    setExcluded(prev => {
      const next = new Set(prev);
      if (next.has(ref)) next.delete(ref);
      else next.add(ref);
      return next;
    });

  const sprintBlock = (key: string | null, title: string, goal: string | null, dates: string | null) => {
    const rows = plan.issues.filter(i => i.sprintRef === key);
    if (rows.length === 0) return null;
    const pts = rows.filter(i => !excluded.has(i.ref)).reduce((s, i) => s + points(i), 0);
    return (
      <section key={key ?? 'backlog'} className={`${card} overflow-hidden`}>
        <div className="px-4 py-3 bg-gray-50 dark:bg-gray-800/60">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-gray-900 dark:text-white">{title}</h3>
            <span className="text-xs text-gray-500">{pts} pts · {rows.length} issues{dates ? ` · ${dates}` : ''}</span>
          </div>
          {goal && <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">{goal}</p>}
        </div>
        {plan.epics.map(e => {
          const inEpic = rows.filter(i => i.epicRef === e.ref);
          if (inEpic.length === 0) return null;
          return (
            <div key={e.ref}>
              <p className="px-4 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-purple-600 dark:text-purple-400 border-t border-gray-100 dark:border-gray-700">Epic · {e.title}</p>
              {inEpic.map(i => (
                <IssueRow key={i.ref} issue={i} {...rowProps(i)} members={members} assigneeId={assignments[i.ref] ?? null}
                  included={!excluded.has(i.ref)} readOnly={readOnly}
                  onAssign={u => setAssignments(a => ({ ...a, [i.ref]: u }))} onToggle={() => toggle(i.ref)} />
              ))}
            </div>
          );
        })}
        {rows.filter(i => !i.epicRef || !epicTitle(i.epicRef)).map(i => (
          <IssueRow key={i.ref} issue={i} {...rowProps(i)} members={members} assigneeId={assignments[i.ref] ?? null}
            included={!excluded.has(i.ref)} readOnly={readOnly}
            onAssign={u => setAssignments(a => ({ ...a, [i.ref]: u }))} onToggle={() => toggle(i.ref)} />
        ))}
      </section>
    );
  };

  const start = new Date(startDate);
  const sprintDates = (idx: number) => {
    if (Number.isNaN(start.getTime())) return null;
    const s = new Date(start.getTime() + idx * sprintLengthDays * DAY);
    const e = new Date(s.getTime() + (sprintLengthDays - 1) * DAY);
    const f = (d: Date) => d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' });
    return `${f(s)} – ${f(e)}`;
  };

  return (
    <div className="space-y-4">
      {run.status === 'applied' && (
        <div className="flex items-center gap-3 p-4 rounded-xl border border-green-300 bg-green-50 dark:bg-green-900/20 dark:border-green-700 text-sm text-green-800 dark:text-green-300">
          <CheckCircle2 size={18} />
          <p className="flex-1">This plan was applied{run.appliedAt ? ` on ${new Date(run.appliedAt).toLocaleString()}` : ''}.</p>
          <Link to={`/projects/${projectId}/backlog`} className="font-medium underline">Backlog</Link>
          <Link to={`/projects/${projectId}/board`} className="font-medium underline">Board</Link>
          <Link to="/daily-dispatch" className="font-medium underline">Daily Dispatch</Link>
          <Link to={`/projects/${projectId}/test-cases`} className="font-medium underline">Test cases</Link>
        </div>
      )}

      <div className={`${card} p-5`}>
        <h2 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">Plan summary</h2>
        <p className="text-sm text-gray-700 dark:text-gray-300 whitespace-pre-wrap">{plan.summary}</p>
        <p className="text-xs text-gray-400 mt-2">
          {plan.epics.length} epics · {sprintsInUse.length} sprints · {included.length} issues · {totalPoints} points · {totalTests} test cases
          {run.repo && <> · read {run.repo.files.length} files from {run.repo.fullName}@{run.repo.branch}</>}
          {' · '}{run.sourceLabel || run.model}
          {run.source && run.source !== 'builtin_claude' && ` (${run.source.replace('_', ' ')})`}
          {run.usage.outputTokens ? ` · ${(run.usage.inputTokens ?? 0).toLocaleString()} in / ${run.usage.outputTokens.toLocaleString()} out tokens` : ''}
        </p>

        {(plan.assumptions.length > 0 || plan.risks.length > 0) && (
          <div className="grid sm:grid-cols-2 gap-4 mt-4">
            {plan.assumptions.length > 0 && (
              <div>
                <h4 className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-1">Assumptions</h4>
                <ul className="list-disc list-inside text-sm text-gray-700 dark:text-gray-300 space-y-0.5">{plan.assumptions.map((a, i) => <li key={i}>{a}</li>)}</ul>
              </div>
            )}
            {plan.risks.length > 0 && (
              <div>
                <h4 className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-1">Risks</h4>
                <ul className="list-disc list-inside text-sm text-gray-700 dark:text-gray-300 space-y-0.5">{plan.risks.map((r, i) => <li key={i}>{r}</li>)}</ul>
              </div>
            )}
          </div>
        )}
      </div>

      {run.warnings.length > 0 && (
        <div className="flex gap-3 p-4 rounded-xl border border-amber-300 bg-amber-50 dark:bg-amber-900/20 dark:border-amber-700 text-sm text-amber-800 dark:text-amber-300">
          <TriangleAlert size={18} className="flex-shrink-0 mt-0.5" />
          <ul className="space-y-0.5">{run.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>
        </div>
      )}

      {members.length > 0 && sprintsInUse.length > 0 && (
        <div className={`${card} p-4 overflow-x-auto`}>
          <h2 className="text-sm font-semibold text-gray-900 dark:text-white mb-2">Workload (points / capacity per sprint)</h2>
          <table className="text-xs w-full">
            <thead>
              <tr className="text-left text-gray-400">
                <th className="font-medium pb-1 pr-4">Member</th>
                {sprintsInUse.map(s => <th key={s.ref} className="font-medium pb-1 pr-4">{s.name}</th>)}
              </tr>
            </thead>
            <tbody>
              {members.map(m => (
                <tr key={m.userId} className="border-t border-gray-100 dark:border-gray-700">
                  <td className="py-1.5 pr-4 text-gray-800 dark:text-gray-200">
                    {m.user.name} <span className="text-gray-400">{m.skills.join(', ')}</span>
                  </td>
                  {sprintsInUse.map(s => {
                    const pts = load.get(m.userId)?.get(s.ref) ?? 0;
                    const over = pts > m.capacityPoints;
                    return (
                      <td key={s.ref} className={`py-1.5 pr-4 ${over ? 'text-red-600 font-semibold' : 'text-gray-600 dark:text-gray-300'}`}>
                        {pts} / {m.capacityPoints}{over ? ' ⚠' : ''}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {plan.sprints.map((s) => {
        const idx = sprintsInUse.findIndex(x => x.ref === s.ref);
        return sprintBlock(s.ref, s.name, s.goal, idx >= 0 ? sprintDates(idx) : null);
      })}
      {sprintBlock(null, 'Backlog (not scheduled)', null, null)}

      {!readOnly && (
        <div className={`${card} p-4 flex items-center gap-4 flex-wrap sticky bottom-0 shadow-lg`}>
          <div className="text-sm text-gray-600 dark:text-gray-300">
            <strong>{included.length}</strong> issues
            {unassigned > 0 && <span className="text-amber-600"> · {unassigned} unassigned</span>}
          </div>
          <label className="flex items-center gap-1.5 text-xs text-gray-600 dark:text-gray-300 ml-auto cursor-pointer">
            <input type="checkbox" checked={scheduleDaily} onChange={e => setScheduleDaily(e.target.checked)} className="rounded" />
            Also schedule in Daily Dispatch
          </label>
          <label className="flex items-center gap-2 text-sm text-gray-600 dark:text-gray-300">
            Start date
            <input type="date" value={startDate} onChange={e => setStartDate(e.target.value)}
              className="px-2 py-1 border border-gray-300 dark:border-gray-600 rounded-lg text-sm bg-white dark:bg-gray-700 text-gray-900 dark:text-white" />
          </label>
          <button onClick={() => setConfirmDiscard(true)} className="px-4 py-2 text-sm text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg">
            Discard
          </button>
          <button
            onClick={() => setConfirmApply(true)}
            disabled={included.length === 0 || Number.isNaN(start.getTime()) || apply.isPending}
            className="px-4 py-2 text-sm font-medium bg-blue-600 hover:bg-blue-700 text-white rounded-lg disabled:opacity-50"
          >
            {apply.isPending ? 'Creating…' : 'Create sprints & issues'}
          </button>
        </div>
      )}

      {confirmApply && (
        <ConfirmDialog
          title="Create from plan"
          message={`This creates ${sprintsInUse.length} sprint${sprintsInUse.length === 1 ? '' : 's'}, ${included.length} issue${included.length === 1 ? '' : 's'} and ${totalTests} test cases, and notifies the assigned people. It can't be applied twice.`}
          confirmLabel="Create"
          onConfirm={() => apply.mutate()}
          onCancel={() => setConfirmApply(false)}
        />
      )}
      {confirmDiscard && (
        <ConfirmDialog
          title="Discard plan"
          message="Discard this generated plan? Nothing has been created yet. You can generate a new one at any time."
          confirmLabel="Discard"
          danger
          onConfirm={() => discard.mutate()}
          onCancel={() => setConfirmDiscard(false)}
        />
      )}
    </div>
  );
}
