import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api/client';
import { useSocketStore } from '../store/socketStore';
import { toast } from '../components/Toast';
import { PriorityBadge } from '../components/PriorityBadge';
import {
  AlertTriangle, CheckCircle2, Clock, Home, Laptop, CalendarOff,
  Play, Ban, MessageSquare, ChevronLeft, ChevronRight, Sun,
} from 'lucide-react';

const STATUS_OPTIONS = [
  { key: 'available', label: 'In Office', icon: Laptop, cls: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-900/20 dark:text-emerald-300 dark:border-emerald-800' },
  { key: 'wfh', label: 'WFH', icon: Home, cls: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-900/20 dark:text-blue-300 dark:border-blue-800' },
  { key: 'half_day', label: 'Half Day', icon: Sun, cls: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-900/20 dark:text-amber-300 dark:border-amber-800' },
  { key: 'leave', label: 'Leave', icon: CalendarOff, cls: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-900/20 dark:text-rose-300 dark:border-rose-800' },
] as const;

function shiftDate(dateKey: string, delta: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + delta);
  return dt.toISOString().slice(0, 10);
}

function todayLocal(): string {
  const dt = new Date();
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export default function MyDay() {
  const qc = useQueryClient();
  const joinDispatch = useSocketStore(s => s.joinDispatch);
  const leaveDispatch = useSocketStore(s => s.leaveDispatch);
  const [date, setDate] = useState(todayLocal);
  const [logTarget, setLogTarget] = useState<any | null>(null);
  const [logHours, setLogHours] = useState('1');
  const [logNote, setLogNote] = useState('');
  const [blockTarget, setBlockTarget] = useState<any | null>(null);
  const [blockReason, setBlockReason] = useState('');
  const [doneNote, setDoneNote] = useState('');
  const [nextNote, setNextNote] = useState('');
  const [blockerNote, setBlockerNote] = useState('');

  useEffect(() => {
    joinDispatch();
    return () => leaveDispatch();
  }, [joinDispatch, leaveDispatch]);

  const { data, isLoading } = useQuery({
    queryKey: ['my-day', date],
    queryFn: () => api.get(`/daily/my-day?date=${date}`).then(r => r.data.data),
  });

  useEffect(() => {
    if (data?.standup) {
      setDoneNote(data.standup.doneNote ?? '');
      setNextNote(data.standup.nextNote ?? '');
      setBlockerNote(data.standup.blockerNote ?? '');
    } else if (data) {
      setDoneNote('');
      setNextNote('');
      setBlockerNote('');
    }
  }, [data?.date, data?.standup?.updatedAt]);

  const invalidate = () => qc.invalidateQueries({ queryKey: ['my-day', date] });

  const setAvail = useMutation({
    mutationFn: (status: string) => api.put('/daily/availability', { date, status }),
    onSuccess: () => { invalidate(); toast('success', 'Availability updated'); },
    onError: () => toast('error', 'Failed to update availability'),
  });

  const moveStatus = useMutation({
    mutationFn: async ({ issue, category }: { issue: any; category: 'in_progress' | 'done' }) => {
      const statuses: any[] = await api.get(`/projects/${issue.projectId}/statuses`).then(r => r.data.data || []);
      const target = statuses.find(s => s.category === category);
      if (!target) throw new Error('Status not found');
      return api.patch(`/issues/${issue.id}/status`, { statusId: target.id });
    },
    onSuccess: () => { invalidate(); toast('success', 'Task status updated'); },
    onError: () => toast('error', 'Could not update status'),
  });

  const submitHours = useMutation({
    mutationFn: () =>
      api.post(`/issues/${logTarget.id}/timelogs`, {
        hours: Number(logHours),
        description: logNote || 'Daily work log',
        loggedDate: `${date}T12:00:00.000Z`,
      }),
    onSuccess: () => {
      setLogTarget(null);
      setLogHours('1');
      setLogNote('');
      invalidate();
      toast('success', 'Hours logged');
    },
    onError: () => toast('error', 'Failed to log hours'),
  });

  const submitBlock = useMutation({
    mutationFn: ({ issueId, reason }: { issueId: string; reason: string | null }) =>
      api.post(`/daily/issues/${issueId}/block`, { reason }),
    onSuccess: () => {
      setBlockTarget(null);
      setBlockReason('');
      invalidate();
      toast('success', 'Blocker updated');
    },
    onError: () => toast('error', 'Failed to update blocker'),
  });

  const saveStandup = useMutation({
    mutationFn: () =>
      api.put('/daily/my-day/standup', { date, doneNote, nextNote, blockerNote }),
    onSuccess: () => { invalidate(); toast('success', 'Daily note saved'); },
    onError: () => toast('error', 'Could not save daily note'),
  });

  const m = data?.metrics;
  const pct = m && m.availableHours > 0 ? Math.min(100, Math.round((m.assignedHours / m.availableHours) * 100)) : 0;

  return (
    <div className="p-4 sm:p-6 max-w-5xl mx-auto space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white flex items-center gap-2">
            My Day
            {data?.planStatus === 'published' && (
              <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300">
                Published
              </span>
            )}
          </h1>
          <p className="text-sm text-gray-500 dark:text-gray-400">
            Your assigned tasks across all IT projects for {date}.
          </p>
        </div>

        <div className="flex items-center gap-1.5">
          <button onClick={() => setDate(d => shiftDate(d, -1))} className="p-2 rounded-lg border border-gray-200 dark:border-gray-700 hover:bg-gray-100 dark:hover:bg-gray-800">
            <ChevronLeft size={16} />
          </button>
          <input
            type="date"
            value={date}
            onChange={e => e.target.value && setDate(e.target.value)}
            className="px-3 py-1.5 text-sm border border-gray-200 dark:border-gray-700 rounded-lg bg-white dark:bg-gray-800 text-gray-900 dark:text-white"
          />
          <button onClick={() => setDate(d => shiftDate(d, 1))} className="p-2 rounded-lg border border-gray-200 dark:border-gray-700 hover:bg-gray-100 dark:hover:bg-gray-800">
            <ChevronRight size={16} />
          </button>
          <button onClick={() => setDate(todayLocal())} className="px-3 py-1.5 text-xs font-medium rounded-lg border border-gray-200 dark:border-gray-700 hover:bg-gray-100 dark:hover:bg-gray-800">
            Today
          </button>
        </div>
      </div>

      {/* Availability Toggle + Capacity */}
      <div className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold uppercase tracking-wider text-gray-400 mr-1">Status</span>
          {STATUS_OPTIONS.map(opt => {
            const Icon = opt.icon;
            const active = data?.availability?.status === opt.key;
            return (
              <button
                key={opt.key}
                onClick={() => setAvail.mutate(opt.key)}
                disabled={setAvail.isPending}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border transition-all ${
                  active ? `${opt.cls} ring-2 ring-offset-1 ring-blue-500/40` : 'border-gray-200 dark:border-gray-700 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700'
                }`}
              >
                <Icon size={13} />
                {opt.label}
              </button>
            );
          })}
        </div>

        {m && (
          <div className="min-w-[200px] flex-1 max-w-xs">
            <div className="flex items-center justify-between text-xs mb-1">
              <span className="text-gray-500 dark:text-gray-400">Daily Load</span>
              <span className={`font-semibold ${m.assignedHours > m.availableHours ? 'text-rose-600' : 'text-gray-800 dark:text-gray-200'}`}>
                {m.assignedHours}h / {m.availableHours}h · {m.loggedHoursToday}h logged
              </span>
            </div>
            <div className="h-2 bg-gray-100 dark:bg-gray-700 rounded-full overflow-hidden">
              <div
                className={`h-full rounded-full transition-all ${m.assignedHours > m.availableHours ? 'bg-rose-500' : 'bg-blue-600'}`}
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>
        )}
      </div>

      {/* KPI Strip */}
      {m && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[
            { label: 'Assigned', value: m.totalCount, color: 'text-gray-900 dark:text-white' },
            { label: 'In Progress', value: m.inProgressCount, color: 'text-blue-600 dark:text-blue-400' },
            { label: 'Completed', value: m.doneCount, color: 'text-emerald-600 dark:text-emerald-400' },
            { label: 'Blocked', value: m.blockedCount, color: m.blockedCount > 0 ? 'text-rose-600 dark:text-rose-400' : 'text-gray-400' },
          ].map(card => (
            <div key={card.label} className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl p-3.5">
              <div className={`text-2xl font-bold ${card.color}`}>{card.value}</div>
              <div className="text-xs text-gray-500 dark:text-gray-400">{card.label}</div>
            </div>
          ))}
        </div>
      )}

      {/* Carry-over warning */}
      {data?.carryOverTasks?.length > 0 && (
        <div className="bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 rounded-xl p-4">
          <div className="flex items-center gap-2 text-amber-800 dark:text-amber-300 font-semibold text-sm mb-2">
            <AlertTriangle size={16} />
            {data.carryOverTasks.length} unfinished task{data.carryOverTasks.length === 1 ? '' : 's'} from earlier dates
          </div>
          <div className="space-y-1.5">
            {data.carryOverTasks.map((t: any) => (
              <div key={t.id} className="flex items-center gap-2 text-xs">
                <span className="font-mono px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-900/40 text-amber-800 dark:text-amber-300">{t.scheduledDate}</span>
                <Link to={`/projects/${t.projectId}/issues/${t.id}`} className="font-medium text-gray-800 dark:text-gray-200 hover:underline truncate flex-1">
                  {t.project?.key}-{t.issueNumber} {t.title}
                </Link>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Task List */}
      <div className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-gray-200 dark:border-gray-700 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-gray-900 dark:text-white">Assigned Tasks ({data?.tasks?.length ?? 0})</h2>
        </div>

        {isLoading && <div className="p-8 text-center text-sm text-gray-400">Loading your day…</div>}
        {!isLoading && (!data?.tasks || data.tasks.length === 0) && (
          <div className="p-10 text-center text-sm text-gray-500 dark:text-gray-400">
            No tasks scheduled for {date}. Check back after your manager publishes today’s dispatch.
          </div>
        )}

        <div className="divide-y divide-gray-100 dark:divide-gray-700">
          {(data?.tasks ?? []).map((issue: any) => {
            const isDone = issue.status?.category === 'done';
            const isActive = issue.status?.category === 'in_progress';
            return (
              <div key={issue.id} className={`p-4 flex flex-col sm:flex-row sm:items-center gap-3 ${isDone ? 'opacity-65' : ''}`}>
                <div className="flex-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2 mb-1">
                    <span
                      className="text-[11px] font-bold text-white px-1.5 py-0.5 rounded"
                      style={{ backgroundColor: issue.project?.color || '#3B82F6' }}
                    >
                      {issue.project?.key}-{issue.issueNumber}
                    </span>
                    <PriorityBadge priority={issue.priority} showLabel={false} />
                    <span className="text-xs px-2 py-0.5 rounded-full bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300">
                      {issue.estimatedHours ?? 1}h
                    </span>
                    {issue.requiredSkill && (
                      <span className="text-xs px-2 py-0.5 rounded-full bg-indigo-50 text-indigo-700 dark:bg-indigo-900/30 dark:text-indigo-300">
                        {issue.requiredSkill}
                      </span>
                    )}
                    {issue.assignmentSource && issue.assignmentSource !== 'manual' && (
                      <span className="text-[10px] uppercase font-semibold px-1.5 py-0.5 rounded bg-purple-50 text-purple-700 dark:bg-purple-900/30 dark:text-purple-300">
                        {issue.assignmentSource.replace('_', ' ')}
                      </span>
                    )}
                  </div>
                  <Link
                    to={`/projects/${issue.projectId}/issues/${issue.id}`}
                    className={`text-sm font-medium hover:text-blue-600 dark:hover:text-blue-400 ${isDone ? 'line-through text-gray-500' : 'text-gray-900 dark:text-white'}`}
                  >
                    {issue.title}
                  </Link>
                  {issue.blockedReason && (
                    <p className="mt-1 text-xs text-rose-600 dark:text-rose-400 flex items-center gap-1">
                      <Ban size={12} /> Blocked: {issue.blockedReason}
                      <button
                        onClick={() => submitBlock.mutate({ issueId: issue.id, reason: null })}
                        className="underline ml-1"
                      >
                        Clear
                      </button>
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-1.5 flex-shrink-0">
                  {!isDone && !isActive && (
                    <button
                      onClick={() => moveStatus.mutate({ issue, category: 'in_progress' })}
                      className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-blue-50 text-blue-700 hover:bg-blue-100 dark:bg-blue-900/30 dark:text-blue-300"
                    >
                      <Play size={12} /> Start
                    </button>
                  )}
                  <button
                    onClick={() => setLogTarget(issue)}
                    className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-gray-200 dark:border-gray-600 text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700"
                  >
                    <Clock size={12} /> Log
                  </button>
                  {!isDone && (
                    <button
                      onClick={() => { setBlockTarget(issue); setBlockReason(issue.blockedReason || ''); }}
                      className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-900/20"
                    >
                      <Ban size={12} /> Block
                    </button>
                  )}
                  {!isDone && (
                    <button
                      onClick={() => moveStatus.mutate({ issue, category: 'done' })}
                      className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-emerald-600 text-white hover:bg-emerald-700"
                    >
                      <CheckCircle2 size={12} /> Done
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Daily Check-in / EOD Note */}
      <div className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl p-4 space-y-3">
        <div className="flex items-center gap-2 text-sm font-semibold text-gray-900 dark:text-white">
          <MessageSquare size={16} className="text-blue-600" />
          Daily Check-in & EOD Update
        </div>
        <div className="grid sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">Done Today</label>
            <textarea value={doneNote} onChange={e => setDoneNote(e.target.value)} rows={3} placeholder="Completed API refactor..."
              className="w-full px-3 py-2 text-xs rounded-lg border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-white" />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">Next Plan</label>
            <textarea value={nextNote} onChange={e => setNextNote(e.target.value)} rows={3} placeholder="Finish integration tests..."
              className="w-full px-3 py-2 text-xs rounded-lg border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-white" />
          </div>
          <div>
            <label className="block text-xs font-medium text-gray-500 mb-1">Blockers</label>
            <textarea value={blockerNote} onChange={e => setBlockerNote(e.target.value)} rows={3} placeholder="Waiting on staging env..."
              className="w-full px-3 py-2 text-xs rounded-lg border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-white" />
          </div>
        </div>
        <div className="flex justify-end">
          <button
            onClick={() => saveStandup.mutate()}
            disabled={saveStandup.isPending}
            className="px-4 py-1.5 text-xs font-medium rounded-lg bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-50"
          >
            {saveStandup.isPending ? 'Saving…' : 'Save Daily Update'}
          </button>
        </div>
      </div>

      {/* Log Hours Modal */}
      {logTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 w-full max-w-sm p-5 space-y-3">
            <h3 className="font-semibold text-sm text-gray-900 dark:text-white">Log hours — {logTarget.title}</h3>
            <input type="number" step="0.25" min="0.25" max="24" value={logHours} onChange={e => setLogHours(e.target.value)}
              className="w-full px-3 py-2 text-sm rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-white" />
            <input value={logNote} onChange={e => setLogNote(e.target.value)} placeholder="Short note (optional)"
              className="w-full px-3 py-2 text-sm rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-white" />
            <div className="flex justify-end gap-2">
              <button onClick={() => setLogTarget(null)} className="px-3 py-1.5 text-xs rounded-lg border border-gray-200 dark:border-gray-600">Cancel</button>
              <button onClick={() => submitHours.mutate()} disabled={submitHours.isPending} className="px-3 py-1.5 text-xs font-medium rounded-lg bg-blue-600 text-white">Save</button>
            </div>
          </div>
        </div>
      )}

      {/* Block Modal */}
      {blockTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 w-full max-w-sm p-5 space-y-3">
            <h3 className="font-semibold text-sm text-gray-900 dark:text-white">Flag blocker — {blockTarget.title}</h3>
            <textarea rows={3} value={blockReason} onChange={e => setBlockReason(e.target.value)} placeholder="Describe what is blocking progress..."
              className="w-full px-3 py-2 text-sm rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-white" />
            <div className="flex justify-end gap-2">
              <button onClick={() => setBlockTarget(null)} className="px-3 py-1.5 text-xs rounded-lg border border-gray-200 dark:border-gray-600">Cancel</button>
              <button
                onClick={() => submitBlock.mutate({ issueId: blockTarget.id, reason: blockReason.trim() || 'Blocked' })}
                className="px-3 py-1.5 text-xs font-medium rounded-lg bg-rose-600 text-white"
              >
                Flag Blocker
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
