import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { DragDropContext, Droppable, Draggable, DropResult } from '@hello-pangea/dnd';
import { api } from '../api/client';
import { useSocketStore } from '../store/socketStore';
import { toast } from '../components/Toast';
import { PriorityBadge } from '../components/PriorityBadge';
import { SKILL_OPTIONS, apiError } from '../components/planner/types';
import {
  Sparkles, Send, Plus, ArrowRightCircle, ChevronLeft, ChevronRight,
  TriangleAlert, Ban, Repeat, RefreshCw, CheckCircle2, X,
} from 'lucide-react';

function todayLocal(): string {
  const dt = new Date();
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

function shiftDate(dateKey: string, delta: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + delta);
  return dt.toISOString().slice(0, 10);
}

const AVAIL_BADGE: Record<string, string> = {
  available: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300',
  wfh: 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-300',
  half_day: 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300',
  leave: 'bg-rose-100 text-rose-700 dark:bg-rose-900/30 dark:text-rose-300',
};

export default function DailyDispatch() {
  const qc = useQueryClient();
  const joinDispatch = useSocketStore(s => s.joinDispatch);
  const leaveDispatch = useSocketStore(s => s.leaveDispatch);

  const [date, setDate] = useState(todayLocal);
  const [projectFilter, setProjectFilter] = useState('');
  const [showAdd, setShowAdd] = useState(false);
  const [newTask, setNewTask] = useState({
    projectId: '',
    title: '',
    priority: 'medium',
    requiredSkill: '',
    estimatedHours: '2',
  });
  const [preview, setPreview] = useState<{
    mode: 'auto' | 'rebalance' | 'claude';
    label: string;
    assignments: Array<{ issueId: string; userId: string | null; reason: string; overloaded: boolean }>;
    warnings: string[];
  } | null>(null);

  useEffect(() => {
    joinDispatch();
    return () => leaveDispatch();
  }, [joinDispatch, leaveDispatch]);

  const { data, isLoading, error } = useQuery({
    queryKey: ['daily-dispatch', date, projectFilter],
    queryFn: () => {
      const params = new URLSearchParams({ date });
      if (projectFilter) params.set('projectId', projectFilter);
      return api.get(`/daily/dispatch?${params.toString()}`).then(r => r.data.data);
    },
  });

  useEffect(() => {
    if (!newTask.projectId && data?.projects?.[0]?.id) {
      setNewTask(prev => ({ ...prev, projectId: data.projects[0].id }));
    }
  }, [data?.projects, newTask.projectId]);

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ['daily-dispatch'] });
    qc.invalidateQueries({ queryKey: ['my-day'] });
  };

  const applyChanges = useMutation({
    mutationFn: (changes: Array<{ issueId: string; assigneeId: string | null; scheduledDate?: string | null; source?: string }>) =>
      api.post('/daily/dispatch/apply', { date, changes }),
    onSuccess: () => { invalidate(); setPreview(null); toast('success', 'Assignments updated'); },
    onError: (e: unknown) => toast('error', apiError(e, 'Could not apply assignments')),
  });

  const runAutoAssign = useMutation({
    mutationFn: () =>
      api.post('/daily/dispatch/auto-assign', {
        date,
        ...(projectFilter ? { projectId: projectFilter } : {}),
      }),
    onSuccess: r => {
      const d = r.data.data;
      setPreview({
        mode: 'auto',
        label: `Auto-Assign preview (${d.assignments.length} task${d.assignments.length === 1 ? '' : 's'})`,
        assignments: d.assignments,
        warnings: d.warnings || [],
      });
    },
    onError: (e: unknown) => toast('error', apiError(e, 'Auto-assign failed')),
  });

  const runRebalance = useMutation({
    mutationFn: (absentUserId: string) =>
      api.post('/daily/dispatch/rebalance-absent', { absentUserId, date }),
    onSuccess: r => {
      const d = r.data.data;
      if (d.taskCount === 0) return toast('warning', 'That member has no unfinished tasks today.');
      setPreview({
        mode: 'rebalance',
        label: `Rebalance preview (${d.taskCount} task${d.taskCount === 1 ? '' : 's'})`,
        assignments: d.assignments,
        warnings: d.warnings || [],
      });
    },
    onError: (e: unknown) => toast('error', apiError(e, 'Rebalance failed')),
  });

  const publish = useMutation({
    mutationFn: () => api.post('/daily/dispatch/publish', { date }),
    onSuccess: r => {
      invalidate();
      toast('success', `Published ${r.data.data.totalTasks} tasks and notified ${r.data.data.notified} team member(s)`);
    },
    onError: (e: unknown) => toast('error', apiError(e, 'Publish failed')),
  });

  const carryOver = useMutation({
    mutationFn: () => api.post('/daily/dispatch/carry-over', { date }),
    onSuccess: r => {
      invalidate();
      toast('success', `Moved ${r.data.data.moved} unfinished task(s) to ${r.data.data.toDate}`);
    },
    onError: (e: unknown) => toast('error', apiError(e, 'Carry-over failed')),
  });

  const genRecurring = useMutation({
    mutationFn: () => api.post('/daily/templates/generate', { date }),
    onSuccess: r => {
      invalidate();
      toast('success', `Generated ${r.data.data.created} recurring task(s)`);
    },
    onError: (e: unknown) => toast('error', apiError(e, 'Could not generate recurring tasks')),
  });

  const createTask = useMutation({
    mutationFn: () =>
      api.post('/issues', {
        projectId: newTask.projectId,
        title: newTask.title.trim(),
        type: 'task',
        priority: newTask.priority,
        requiredSkill: newTask.requiredSkill || null,
        estimatedHours: Number(newTask.estimatedHours) || 1,
        scheduledDate: date,
      }),
    onSuccess: () => {
      setShowAdd(false);
      setNewTask(prev => ({ ...prev, title: '', requiredSkill: '', estimatedHours: '2' }));
      invalidate();
      toast('success', 'Daily task added to queue');
    },
    onError: (e: unknown) => toast('error', apiError(e, 'Could not create task')),
  });

  const setMemberAvail = useMutation({
    mutationFn: ({ userId, status }: { userId: string; status: string }) =>
      api.put('/daily/availability', { userId, date, status }),
    onSuccess: (_res, vars) => {
      invalidate();
      if (vars.status === 'leave') runRebalance.mutate(vars.userId);
    },
    onError: (e: unknown) => toast('error', apiError(e, 'Could not update availability')),
  });

  const onDragEnd = (result: DropResult) => {
    if (!result.destination) return;
    const issueId = result.draggableId;
    const destId = result.destination.droppableId;
    if (destId === result.source.droppableId) return;

    if (destId === 'unassigned') {
      applyChanges.mutate([{ issueId, assigneeId: null, scheduledDate: date, source: 'manual' }]);
    } else if (destId.startsWith('user:')) {
      const userId = destId.slice('user:'.length);
      applyChanges.mutate([{ issueId, assigneeId: userId, scheduledDate: date, source: 'manual' }]);
    }
  };

  if (error) {
    return (
      <div className="p-8 text-center text-sm text-rose-600">
        {(error as any)?.response?.data?.error?.message || 'Only admins and project managers can access Daily Dispatch.'}
      </div>
    );
  }

  const allTaskMap = new Map<string, any>();
  if (data) {
    for (const t of [...(data.unassignedToday || []), ...(data.backlogPool || [])]) allTaskMap.set(t.id, t);
    for (const l of data.lanes || []) for (const t of l.tasks || []) allTaskMap.set(t.id, t);
  }
  // Tasks Claude created: nobody has them until someone here approves
  const suggested = [...allTaskMap.values()].filter(t => t.suggestedAssigneeId && !t.assigneeId);
  const reviewSuggested = () => setPreview({
    mode: 'claude',
    label: `Claude suggests (${suggested.length} task${suggested.length === 1 ? '' : 's'})`,
    assignments: suggested.map(t => ({ issueId: t.id, userId: t.suggestedAssigneeId, reason: '', overloaded: false })),
    warnings: [],
  });
  const memberName = (uid: string | null) =>
    uid ? (data?.lanes?.find((l: any) => l.userId === uid)?.name || uid) : 'Unassigned';

  return (
    <div className="p-4 sm:p-6 h-full flex flex-col gap-4 overflow-y-auto">
      {/* Header */}
      <div className="flex flex-wrap items-center gap-3 justify-between">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-bold text-gray-900 dark:text-white">Daily Dispatch</h1>
            <span className={`text-xs font-semibold px-2 py-0.5 rounded-full capitalize ${
              data?.plan?.status === 'published'
                ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300'
                : data?.plan?.status === 'closed'
                  ? 'bg-gray-200 text-gray-700 dark:bg-gray-700 dark:text-gray-300'
                  : 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300'
            }`}>
              {data?.plan?.status ?? 'draft'}
            </span>
          </div>
          {data?.summary && (
            <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
              {data.summary.presentCount} available · {data.summary.leaveCount} on leave · {data.summary.totalAssigned}/{data.summary.totalCapacity}h allocated · {data.summary.doneCount}/{data.summary.scheduledCount} done
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1">
            <button onClick={() => setDate(d => shiftDate(d, -1))} className="p-1.5 rounded-lg border border-gray-200 dark:border-gray-700 hover:bg-gray-100 dark:hover:bg-gray-800">
              <ChevronLeft size={15} />
            </button>
            <input type="date" value={date} onChange={e => e.target.value && setDate(e.target.value)}
              className="px-2.5 py-1.5 text-xs rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-900 dark:text-white" />
            <button onClick={() => setDate(d => shiftDate(d, 1))} className="p-1.5 rounded-lg border border-gray-200 dark:border-gray-700 hover:bg-gray-100 dark:hover:bg-gray-800">
              <ChevronRight size={15} />
            </button>
          </div>

          <select value={projectFilter} onChange={e => setProjectFilter(e.target.value)}
            className="px-2.5 py-1.5 text-xs rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-900 dark:text-white">
            <option value="">All IT Projects</option>
            {(data?.projects ?? []).map((p: any) => <option key={p.id} value={p.id}>{p.key} · {p.name}</option>)}
          </select>

          <button onClick={() => setShowAdd(true)} className="flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg border border-gray-200 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-800">
            <Plus size={14} /> Add Task
          </button>
          <button onClick={() => genRecurring.mutate()} disabled={genRecurring.isPending} className="flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg border border-gray-200 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-800" title="Generate recurring IT ops tasks due today">
            <Repeat size={13} /> Recurring
          </button>
          <button onClick={() => runAutoAssign.mutate()} disabled={runAutoAssign.isPending} className="flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg bg-purple-600 hover:bg-purple-700 text-white">
            <Sparkles size={13} /> Auto-Assign
          </button>
          {suggested.length > 0 && (
            <button onClick={reviewSuggested} className="flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg border border-purple-300 dark:border-purple-700 text-purple-700 dark:text-purple-300 hover:bg-purple-50 dark:hover:bg-purple-900/20">
              <Sparkles size={13} /> Review Claude's suggestions ({suggested.length})
            </button>
          )}
          <button onClick={() => carryOver.mutate()} disabled={carryOver.isPending} className="flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg border border-amber-300 dark:border-amber-700 text-amber-700 dark:text-amber-300 hover:bg-amber-50 dark:hover:bg-amber-900/20">
            <ArrowRightCircle size={13} /> Carry Over
          </button>
          <button onClick={() => publish.mutate()} disabled={publish.isPending} className="flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-lg bg-blue-600 hover:bg-blue-700 text-white">
            <Send size={13} /> Publish Day
          </button>
        </div>
      </div>

      {/* Auto-assign / Rebalance Preview Banner */}
      {preview && (
        <div className="bg-purple-50 dark:bg-purple-900/20 border border-purple-200 dark:border-purple-800 rounded-xl p-4 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-purple-900 dark:text-purple-200">{preview.label}</h3>
            <div className="flex items-center gap-2">
              <button onClick={() => setPreview(null)} className="px-3 py-1 text-xs rounded-lg border border-purple-300 dark:border-purple-700 text-purple-700 dark:text-purple-300">Cancel</button>
              <button
                onClick={() => applyChanges.mutate(preview.assignments.map(a => ({
                  issueId: a.issueId, assigneeId: a.userId, scheduledDate: date, source: preview.mode === 'claude' ? 'remote_ai' : 'auto',
                })))}
                disabled={applyChanges.isPending}
                className="px-3 py-1 text-xs font-medium rounded-lg bg-purple-600 text-white hover:bg-purple-700"
              >
                {preview.mode === 'claude' ? 'Approve and assign' : 'Apply Assignments'}
              </button>
            </div>
          </div>
          {preview.warnings.map((w, i) => (
            <p key={i} className="text-xs text-amber-700 dark:text-amber-300 flex items-center gap-1">
              <TriangleAlert size={13} /> {w}
            </p>
          ))}
          <div className="grid sm:grid-cols-2 gap-1.5 max-h-44 overflow-y-auto">
            {preview.assignments.map(a => {
              const t = allTaskMap.get(a.issueId);
              return (
                <div key={a.issueId} className="text-xs bg-white/80 dark:bg-gray-800/80 rounded-lg px-2.5 py-1.5 flex items-center gap-2">
                  <span className="font-medium truncate flex-1">{t?.title || a.issueId}</span>
                  <span className="text-purple-700 dark:text-purple-300 font-semibold">→ {memberName(a.userId)}</span>
                  <span className="text-[10px] text-gray-500 hidden md:inline">{a.reason}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Active Blockers */}
      {data?.blockers?.length > 0 && (
        <div className="bg-rose-50 dark:bg-rose-900/20 border border-rose-200 dark:border-rose-800 rounded-xl px-4 py-2.5 flex flex-wrap items-center gap-3 text-xs text-rose-800 dark:text-rose-300">
          <Ban size={15} className="flex-shrink-0" />
          <span className="font-semibold">{data.blockers.length} blocker{data.blockers.length === 1 ? '' : 's'}:</span>
          {data.blockers.slice(0, 4).map((b: any) => (
            <Link key={b.id} to={`/projects/${b.projectId}/issues/${b.id}`} className="underline">
              {b.project?.key}-{b.issueNumber} ({b.assignee?.name ?? 'Unassigned'}): {b.blockedReason}
            </Link>
          ))}
        </div>
      )}

      {isLoading && <div className="p-10 text-center text-sm text-gray-400">Loading dispatch board…</div>}

      {data && (
        <DragDropContext onDragEnd={onDragEnd}>
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 flex-1 min-h-0">
            {/* Left: Unassigned Today + Pull from Backlog */}
            <div className="lg:col-span-4 space-y-4">
              <Droppable droppableId="unassigned">
                {(provided, snap) => (
                  <div
                    ref={provided.innerRef}
                    {...provided.droppableProps}
                    className={`bg-white dark:bg-gray-800 rounded-xl border ${snap.isDraggingOver ? 'border-blue-500 bg-blue-50/40 dark:bg-blue-900/10' : 'border-gray-200 dark:border-gray-700'} p-3 min-h-[160px]`}
                  >
                    <h2 className="text-xs font-semibold uppercase tracking-wider text-gray-500 mb-2">
                      Unassigned Today ({data.unassignedToday.length})
                    </h2>
                    <div className="space-y-2">
                      {data.unassignedToday.map((t: any, idx: number) => (
                        <Draggable key={t.id} draggableId={t.id} index={idx}>
                          {(p) => (
                            <div
                              ref={p.innerRef}
                              {...p.draggableProps}
                              {...p.dragHandleProps}
                              className="p-2.5 rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-900/40 cursor-grab"
                            >
                              <div className="flex items-center gap-1.5 mb-1">
                                <span className="text-[10px] font-bold text-white px-1.5 py-0.5 rounded" style={{ backgroundColor: t.project?.color || '#3B82F6' }}>
                                  {t.project?.key}-{t.issueNumber}
                                </span>
                                <PriorityBadge priority={t.priority} showLabel={false} />
                                <span className="text-[10px] text-gray-500 ml-auto">{t.estimatedHours ?? 1}h</span>
                              </div>
                              <p className="text-xs font-medium text-gray-900 dark:text-white">{t.title}</p>
                              <div className="flex items-center gap-1.5 mt-1">
                                {t.requiredSkill && <span className="text-[10px] px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 dark:bg-indigo-900/30 dark:text-indigo-300">{t.requiredSkill}</span>}
                                {t.carryOverCount > 0 && <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-300">carry ×{t.carryOverCount}</span>}
                              </div>
                            </div>
                          )}
                        </Draggable>
                      ))}
                      {data.unassignedToday.length === 0 && (
                        <p className="text-xs text-gray-400 py-4 text-center">All today’s tasks are assigned.</p>
                      )}
                      {provided.placeholder}
                    </div>
                  </div>
                )}
              </Droppable>

              {/* Backlog pool to pull into today */}
              <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 p-3">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-gray-500 mb-2">
                  Backlog Pool ({data.backlogPool.length})
                </h2>
                <div className="space-y-1.5 max-h-72 overflow-y-auto pr-1">
                  {data.backlogPool.slice(0, 30).map((t: any) => (
                    <div key={t.id} className="p-2 rounded-lg border border-gray-100 dark:border-gray-700 flex items-center gap-2">
                      <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ backgroundColor: t.project?.color || '#3B82F6' }} />
                      <div className="flex-1 min-w-0">
                        <p className="text-xs text-gray-800 dark:text-gray-200 truncate">{t.title}</p>
                        <p className="text-[10px] text-gray-400">{t.project?.key}-{t.issueNumber} · {t.estimatedHours ?? 1}h</p>
                      </div>
                      <button
                        onClick={() => applyChanges.mutate([{ issueId: t.id, assigneeId: t.assigneeId || null, scheduledDate: date, source: 'manual' }])}
                        className="text-[10px] font-medium px-2 py-1 rounded bg-blue-50 text-blue-700 hover:bg-blue-100 dark:bg-blue-900/30 dark:text-blue-300 flex-shrink-0"
                      >
                        + Today
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Right: Team Capacity Lanes */}
            <div className="lg:col-span-8 grid grid-cols-1 md:grid-cols-2 gap-3 content-start">
              {data.lanes.map((lane: any) => {
                const pct = lane.availableHours > 0 ? Math.min(100, Math.round((lane.assignedHours / lane.availableHours) * 100)) : 0;
                return (
                  <Droppable key={lane.userId} droppableId={`user:${lane.userId}`}>
                    {(provided, snap) => (
                      <div
                        ref={provided.innerRef}
                        {...provided.droppableProps}
                        className={`bg-white dark:bg-gray-800 rounded-xl border p-3.5 transition-colors ${
                          snap.isDraggingOver ? 'border-blue-500 ring-2 ring-blue-500/20' : lane.overloaded ? 'border-rose-300 dark:border-rose-800' : 'border-gray-200 dark:border-gray-700'
                        } ${lane.status === 'leave' ? 'opacity-70' : ''}`}
                      >
                        <div className="flex items-start justify-between gap-2 mb-2">
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-gray-900 dark:text-white truncate">{lane.name}</p>
                            <p className="text-[11px] text-gray-400 truncate">
                              {lane.jobTitle || lane.department || 'Team member'}
                              {lane.skills.length > 0 ? ` · ${lane.skills.join(', ')}` : ''}
                            </p>
                          </div>
                          <select
                            value={lane.status}
                            onChange={e => setMemberAvail.mutate({ userId: lane.userId, status: e.target.value })}
                            className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border-0 cursor-pointer ${AVAIL_BADGE[lane.status] || AVAIL_BADGE.available}`}
                          >
                            <option value="available">In Office</option>
                            <option value="wfh">WFH</option>
                            <option value="half_day">Half Day</option>
                            <option value="leave">Leave</option>
                          </select>
                        </div>

                        {/* Capacity Bar */}
                        <div className="mb-2.5">
                          <div className="flex justify-between text-[11px] mb-1">
                            <span className={lane.overloaded ? 'text-rose-600 font-semibold' : 'text-gray-500'}>
                              {lane.assignedHours}h / {lane.availableHours}h
                            </span>
                            {lane.status === 'leave' && lane.tasks.length > 0 && (
                              <button onClick={() => runRebalance.mutate(lane.userId)} className="text-purple-600 hover:underline flex items-center gap-0.5 font-medium">
                                <RefreshCw size={10} /> Rebalance
                              </button>
                            )}
                          </div>
                          <div className="h-1.5 bg-gray-100 dark:bg-gray-700 rounded-full overflow-hidden">
                            <div className={`h-full rounded-full ${lane.overloaded ? 'bg-rose-500' : 'bg-blue-600'}`} style={{ width: `${pct}%` }} />
                          </div>
                        </div>

                        {/* Assigned tasks */}
                        <div className="space-y-1.5 min-h-[56px]">
                          {lane.tasks.map((t: any, idx: number) => (
                            <Draggable key={t.id} draggableId={t.id} index={idx}>
                              {(p) => (
                                <div
                                  ref={p.innerRef}
                                  {...p.draggableProps}
                                  {...p.dragHandleProps}
                                  className={`p-2 rounded-lg border text-xs cursor-grab ${
                                    t.blockedReason ? 'border-rose-300 bg-rose-50/50 dark:bg-rose-900/10 dark:border-rose-800' : 'border-gray-100 dark:border-gray-700 bg-gray-50/70 dark:bg-gray-900/30'
                                  }`}
                                >
                                  <div className="flex items-center gap-1.5">
                                    <span className="w-1.5 h-1.5 rounded-full flex-shrink-0" style={{ backgroundColor: t.project?.color || '#3B82F6' }} />
                                    <Link to={`/projects/${t.projectId}/issues/${t.id}`} className={`flex-1 truncate font-medium ${t.status?.category === 'done' ? 'line-through text-gray-400' : 'text-gray-800 dark:text-gray-200'}`}>
                                      {t.title}
                                    </Link>
                                    {t.status?.category === 'done' && <CheckCircle2 size={12} className="text-emerald-500 flex-shrink-0" />}
                                    <span className="text-[10px] text-gray-500 flex-shrink-0">{t.estimatedHours ?? 1}h</span>
                                  </div>
                                </div>
                              )}
                            </Draggable>
                          ))}
                          {lane.tasks.length === 0 && (
                            <p className="text-[11px] text-gray-400 text-center py-3">Drop tasks here</p>
                          )}
                          {provided.placeholder}
                        </div>
                      </div>
                    )}
                  </Droppable>
                );
              })}
            </div>
          </div>
        </DragDropContext>
      )}

      {/* Quick Add Daily Task Modal */}
      {showAdd && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 w-full max-w-md p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-sm text-gray-900 dark:text-white">Add Daily Task ({date})</h3>
              <button onClick={() => setShowAdd(false)} className="text-gray-400 hover:text-gray-600"><X size={16} /></button>
            </div>
            <select value={newTask.projectId} onChange={e => setNewTask(t => ({ ...t, projectId: e.target.value }))}
              className="w-full px-3 py-2 text-sm rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-white">
              {(data?.projects ?? []).map((p: any) => <option key={p.id} value={p.id}>{p.key} · {p.name}</option>)}
            </select>
            <input value={newTask.title} onChange={e => setNewTask(t => ({ ...t, title: e.target.value }))} placeholder="Task title..."
              className="w-full px-3 py-2 text-sm rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-white" />
            <div className="grid grid-cols-3 gap-2">
              <select value={newTask.priority} onChange={e => setNewTask(t => ({ ...t, priority: e.target.value }))}
                className="px-2 py-2 text-xs rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-white">
                <option value="critical">Critical</option>
                <option value="high">High</option>
                <option value="medium">Medium</option>
                <option value="low">Low</option>
              </select>
              <select value={newTask.requiredSkill} onChange={e => setNewTask(t => ({ ...t, requiredSkill: e.target.value }))}
                className="px-2 py-2 text-xs rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-white">
                <option value="">Any skill</option>
                {SKILL_OPTIONS.map(s => <option key={s} value={s}>{s}</option>)}
              </select>
              <input type="number" step="0.5" min="0.5" max="24" value={newTask.estimatedHours} onChange={e => setNewTask(t => ({ ...t, estimatedHours: e.target.value }))}
                placeholder="Hours" className="px-2 py-2 text-xs rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-white" />
            </div>
            <div className="flex justify-end gap-2">
              <button onClick={() => setShowAdd(false)} className="px-3 py-1.5 text-xs rounded-lg border border-gray-200 dark:border-gray-600">Cancel</button>
              <button onClick={() => createTask.mutate()} disabled={!newTask.title.trim() || !newTask.projectId || createTask.isPending}
                className="px-4 py-1.5 text-xs font-medium rounded-lg bg-blue-600 text-white disabled:opacity-50">
                Add to Queue
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
