import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api/client';
import { toast } from '../components/Toast';
import { SKILL_OPTIONS, apiError } from '../components/planner/types';
import { ChevronLeft, ChevronRight, Edit3, X } from 'lucide-react';

function mondayOfWeek(ref: Date): string {
  const dt = new Date(Date.UTC(ref.getFullYear(), ref.getMonth(), ref.getDate()));
  const day = dt.getUTCDay();
  const diff = day === 0 ? -6 : 1 - day;
  dt.setUTCDate(dt.getUTCDate() + diff);
  return dt.toISOString().slice(0, 10);
}

function addDays(dateKey: string, delta: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() + delta);
  return dt.toISOString().slice(0, 10);
}

const CYCLE = ['available', 'wfh', 'half_day', 'leave'] as const;
const CELL_STYLE: Record<string, string> = {
  available: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-900/20 dark:text-emerald-300 dark:border-emerald-800',
  wfh: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-900/20 dark:text-blue-300 dark:border-blue-800',
  half_day: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-900/20 dark:text-amber-300 dark:border-amber-800',
  leave: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-900/20 dark:text-rose-300 dark:border-rose-800',
};
const CELL_LABEL: Record<string, string> = {
  available: 'Office',
  wfh: 'WFH',
  half_day: 'Half',
  leave: 'Leave',
};

export default function Availability() {
  const qc = useQueryClient();
  const [weekStart, setWeekStart] = useState(() => mondayOfWeek(new Date()));
  const weekEnd = addDays(weekStart, 6);
  const [editing, setEditing] = useState<any | null>(null);
  const [dept, setDept] = useState('');
  const [jobTitle, setJobTitle] = useState('');
  const [capacity, setCapacity] = useState('8');
  const [skills, setSkills] = useState<string[]>([]);

  const { data, isLoading } = useQuery({
    queryKey: ['availability-grid', weekStart, weekEnd],
    queryFn: () => api.get(`/daily/availability?from=${weekStart}&to=${weekEnd}`).then(r => r.data.data),
  });

  const setAvail = useMutation({
    mutationFn: (payload: { userId: string; date: string; status: string }) =>
      api.put('/daily/availability', payload),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['availability-grid'] });
      qc.invalidateQueries({ queryKey: ['daily-dispatch'] });
    },
    onError: (e: unknown) => toast('error', apiError(e, 'Could not update cell')),
  });

  const saveProfile = useMutation({
    mutationFn: () =>
      api.put(`/daily/members/${editing.userId}/profile`, {
        department: dept || null,
        jobTitle: jobTitle || null,
        dailyCapacityHours: Number(capacity) || 8,
        skills,
      }),
    onSuccess: () => {
      setEditing(null);
      qc.invalidateQueries({ queryKey: ['availability-grid'] });
      qc.invalidateQueries({ queryKey: ['daily-dispatch'] });
      toast('success', 'Team member profile saved');
    },
    onError: (e: unknown) => toast('error', apiError(e, 'Could not save profile')),
  });

  const openEdit = (m: any) => {
    setEditing(m);
    setDept(m.department ?? '');
    setJobTitle(m.jobTitle ?? '');
    setCapacity(String(m.dailyCapacityHours ?? 8));
    setSkills(m.skills ?? []);
  };

  const toggleSkill = (s: string) =>
    setSkills(prev => (prev.includes(s) ? prev.filter(x => x !== s) : [...prev, s]));

  return (
    <div className="p-4 sm:p-6 max-w-6xl mx-auto space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Team Availability & Skills</h1>
          <p className="text-sm text-gray-500 dark:text-gray-400">
            Click any day cell to cycle Office → WFH → Half Day → Leave. Auto-assign reads this directly.
          </p>
        </div>
        <div className="flex items-center gap-1.5">
          <button onClick={() => setWeekStart(w => addDays(w, -7))} className="p-2 rounded-lg border border-gray-200 dark:border-gray-700 hover:bg-gray-100 dark:hover:bg-gray-800">
            <ChevronLeft size={16} />
          </button>
          <span className="text-xs font-medium px-3 py-1.5 rounded-lg bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700">
            {weekStart} → {weekEnd}
          </span>
          <button onClick={() => setWeekStart(w => addDays(w, 7))} className="p-2 rounded-lg border border-gray-200 dark:border-gray-700 hover:bg-gray-100 dark:hover:bg-gray-800">
            <ChevronRight size={16} />
          </button>
        </div>
      </div>

      <div className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl overflow-x-auto">
        {isLoading ? (
          <div className="p-8 text-center text-sm text-gray-400">Loading availability…</div>
        ) : (
          <table className="w-full text-xs">
            <thead className="bg-gray-50 dark:bg-gray-900/50 border-b border-gray-200 dark:border-gray-700">
              <tr>
                <th className="text-left p-3 font-semibold text-gray-600 dark:text-gray-300 min-w-[220px]">Member & Skills</th>
                {(data?.dates ?? []).map((d: string) => (
                  <th key={d} className="p-3 font-semibold text-gray-600 dark:text-gray-300 text-center min-w-[84px]">
                    <div>{new Date(`${d}T00:00:00Z`).toLocaleDateString(undefined, { weekday: 'short', timeZone: 'UTC' })}</div>
                    <div className="font-normal text-gray-400">{d.slice(5)}</div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
              {(data?.members ?? []).map((m: any) => (
                <tr key={m.userId}>
                  <td className="p-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-semibold text-gray-900 dark:text-white">{m.name}</p>
                        <p className="text-[11px] text-gray-400">
                          {m.jobTitle || m.department || m.orgRole} · {m.dailyCapacityHours}h/day
                        </p>
                        {m.skills?.length > 0 && (
                          <div className="flex flex-wrap gap-1 mt-1">
                            {m.skills.map((s: string) => (
                              <span key={s} className="px-1.5 py-0.5 rounded bg-indigo-50 text-indigo-700 dark:bg-indigo-900/30 dark:text-indigo-300 text-[10px]">
                                {s}
                              </span>
                            ))}
                          </div>
                        )}
                      </div>
                      {data?.canEditAll && (
                        <button onClick={() => openEdit(m)} className="p-1 text-gray-400 hover:text-blue-600" title="Edit skills & capacity">
                          <Edit3 size={13} />
                        </button>
                      )}
                    </div>
                  </td>
                  {m.days.map((day: any) => {
                    const nextStatus = CYCLE[(CYCLE.indexOf(day.status) + 1) % CYCLE.length];
                    return (
                      <td key={day.date} className="p-2 text-center">
                        <button
                          onClick={() => setAvail.mutate({ userId: m.userId, date: day.date, status: nextStatus })}
                          className={`w-full px-2 py-1.5 rounded-lg border font-medium transition-opacity hover:opacity-85 ${CELL_STYLE[day.status] || CELL_STYLE.available}`}
                        >
                          <div>{CELL_LABEL[day.status] || day.status}</div>
                          <div className="text-[10px] opacity-75">{day.availableHours}h</div>
                        </button>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Edit Org Member Profile Modal */}
      {editing && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 w-full max-w-md p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-sm text-gray-900 dark:text-white">Edit Profile — {editing.name}</h3>
              <button onClick={() => setEditing(null)} className="text-gray-400 hover:text-gray-600"><X size={16} /></button>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-gray-500 mb-1">Department</label>
                <input value={dept} onChange={e => setDept(e.target.value)} className="w-full px-3 py-1.5 text-sm rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700" />
              </div>
              <div>
                <label className="block text-xs text-gray-500 mb-1">Job Title</label>
                <input value={jobTitle} onChange={e => setJobTitle(e.target.value)} className="w-full px-3 py-1.5 text-sm rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700" />
              </div>
            </div>
            <div>
              <label className="block text-xs text-gray-500 mb-1">Daily Capacity (hours)</label>
              <input type="number" step="0.5" min="0" max="16" value={capacity} onChange={e => setCapacity(e.target.value)} className="w-32 px-3 py-1.5 text-sm rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700" />
            </div>
            <div>
              <label className="block text-xs text-gray-500 mb-1.5">IT Skills (used by Daily Auto-Assign & AI Planner)</label>
              <div className="flex flex-wrap gap-1.5">
                {SKILL_OPTIONS.map(s => {
                  const active = skills.includes(s);
                  return (
                    <button
                      key={s}
                      onClick={() => toggleSkill(s)}
                      className={`px-2.5 py-1 rounded-full text-xs border font-medium ${
                        active ? 'bg-blue-600 text-white border-blue-600' : 'border-gray-300 dark:border-gray-600 text-gray-600 dark:text-gray-300'
                      }`}
                    >
                      {s}
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button onClick={() => setEditing(null)} className="px-3 py-1.5 text-xs rounded-lg border border-gray-200 dark:border-gray-600">Cancel</button>
              <button onClick={() => saveProfile.mutate()} disabled={saveProfile.isPending} className="px-4 py-1.5 text-xs font-medium rounded-lg bg-blue-600 text-white">Save</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
