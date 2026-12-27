import { Calendar, Play, CheckCircle } from 'lucide-react';
import { format } from 'date-fns';
import { api } from '../api/client';

interface Sprint {
  id: string;
  name: string;
  status: string;
  startDate?: string;
  endDate?: string;
  _count?: { issues: number };
}

export function SprintCard({ sprint, canManage, onUpdate }: { sprint: Sprint; canManage: boolean; onUpdate: () => void }) {
  const handleStart = async () => {
    await api.post(`/sprints/${sprint.id}/start`);
    onUpdate();
  };

  const handleComplete = async () => {
    await api.post(`/sprints/${sprint.id}/complete`);
    onUpdate();
  };

  return (
    <div className="bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl p-4">
      <div className="flex items-center justify-between mb-3">
        <div className="flex items-center gap-2">
          <span className={`inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full ${
            sprint.status === 'active'
              ? 'bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400'
              : sprint.status === 'completed'
              ? 'bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-400'
              : 'bg-blue-100 dark:bg-blue-900/30 text-blue-700 dark:text-blue-400'
          }`}>
            {sprint.status === 'active' && <Play size={10} />}
            {sprint.status === 'completed' && <CheckCircle size={10} />}
            {sprint.status.charAt(0).toUpperCase() + sprint.status.slice(1)}
          </span>
          <h3 className="font-semibold text-gray-900 dark:text-white">{sprint.name}</h3>
        </div>
        <div className="flex items-center gap-2">
          {canManage && sprint.status === 'planning' && (
            <button
              onClick={handleStart}
              className="px-3 py-1 text-xs bg-green-600 hover:bg-green-700 text-white rounded-lg font-medium"
            >
              Start Sprint
            </button>
          )}
          {canManage && sprint.status === 'active' && (
            <button
              onClick={handleComplete}
              className="px-3 py-1 text-xs bg-gray-600 hover:bg-gray-700 text-white rounded-lg font-medium"
            >
              Complete
            </button>
          )}
        </div>
      </div>
      <div className="flex items-center gap-4 text-xs text-gray-500 dark:text-gray-400">
        {sprint.startDate && (
          <span className="flex items-center gap-1">
            <Calendar size={12} />
            {format(new Date(sprint.startDate), 'MMM d')}
            {' – '}
            {sprint.endDate ? format(new Date(sprint.endDate), 'MMM d') : 'No end'}
          </span>
        )}
        <span>{sprint._count?.issues || 0} issues</span>
      </div>
    </div>
  );
}