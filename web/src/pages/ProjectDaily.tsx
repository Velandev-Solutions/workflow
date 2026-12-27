import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '../api/client';
import { PriorityBadge } from '../components/PriorityBadge';
import { StatusBadge } from '../components/StatusBadge';
import { ArrowRight } from 'lucide-react';

function todayLocal(): string {
  const dt = new Date();
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

export default function ProjectDaily() {
  const { id: projectId } = useParams<{ id: string }>();
  const [date, setDate] = useState(todayLocal);

  const { data, isLoading } = useQuery({
    queryKey: ['project-daily', projectId, date],
    queryFn: () =>
      api.get(`/issues?projectId=${projectId}&scheduledDate=${date}&limit=200`).then(r => r.data.data || []),
    enabled: !!projectId,
  });

  const issues: any[] = data || [];
  const totalHours = Math.round(issues.reduce((s, i) => s + (i.estimatedHours ?? 1), 0) * 10) / 10;
  const doneCount = issues.filter(i => i.status?.category === 'done').length;

  return (
    <div className="h-full overflow-y-auto p-6 max-w-5xl mx-auto space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-gray-900 dark:text-white">Daily Work Schedule</h2>
          <p className="text-xs text-gray-500">{issues.length} task(s) · {totalHours}h planned · {doneCount} completed</p>
        </div>
        <div className="flex items-center gap-2">
          <input type="date" value={date} onChange={e => e.target.value && setDate(e.target.value)}
            className="px-3 py-1.5 text-xs rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 text-gray-900 dark:text-white" />
          <Link to="/daily-dispatch" className="flex items-center gap-1 text-xs font-medium text-blue-600 hover:underline">
            Open Dispatch <ArrowRight size={13} />
          </Link>
        </div>
      </div>

      <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 divide-y divide-gray-100 dark:divide-gray-700">
        {isLoading && <div className="p-8 text-center text-sm text-gray-400">Loading tasks…</div>}
        {!isLoading && issues.length === 0 && (
          <div className="p-10 text-center text-sm text-gray-500">
            No tasks scheduled for {date}. Assign work from <Link to="/daily-dispatch" className="text-blue-600 underline">Daily Dispatch</Link> or apply an <Link to={`/projects/${projectId}/planner`} className="text-blue-600 underline">AI Plan</Link>.
          </div>
        )}
        {issues.map(i => (
          <Link
            key={i.id}
            to={`/projects/${projectId}/issues/${i.id}`}
            className="flex items-center gap-3 px-4 py-3 hover:bg-gray-50 dark:hover:bg-gray-700/40"
          >
            <PriorityBadge priority={i.priority} showLabel={false} />
            <span className="flex-1 text-sm font-medium text-gray-900 dark:text-white truncate">{i.title}</span>
            <span className="text-xs text-gray-500">{i.estimatedHours ?? 1}h</span>
            <span className="text-xs text-gray-500 w-28 truncate text-right">{i.assignee?.name ?? 'Unassigned'}</span>
            {i.status && <StatusBadge name={i.status.name} color={i.status.color} size="sm" />}
          </Link>
        ))}
      </div>
    </div>
  );
}
