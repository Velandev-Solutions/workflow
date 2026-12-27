import { useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api/client';
import { usePermissions } from '../hooks/usePermissions';
import { SprintCard } from '../components/SprintCard';
import { IssueModal } from '../components/IssueModal';
import { PriorityBadge } from '../components/PriorityBadge';
import { Plus, AlignLeft, BarChart2, Users, Settings } from 'lucide-react';

export default function Backlog() {
  const { id: projectId } = useParams<{ id: string }>();
  const qc = useQueryClient();
  const { canManageProject, canCreate } = usePermissions({ projectId });
  const [showSprintModal, setShowSprintModal] = useState(false);
  const [showIssueModal, setShowIssueModal] = useState(false);
  const [sprintName, setSprintName] = useState('');
  const [sprintLoading, setSprintLoading] = useState(false);

  const { data: projectData } = useQuery({
    queryKey: ['project', projectId],
    queryFn: () => api.get(`/projects/${projectId}`).then(r => r.data.data),
    enabled: !!projectId
  });

  const { data: sprintsData, refetch: refetchSprints } = useQuery({
    queryKey: ['sprints', projectId],
    queryFn: () => api.get(`/projects/${projectId}/sprints`).then(r => r.data.data || []),
    enabled: !!projectId
  });

  const { data: issuesData, refetch: refetchIssues } = useQuery({
    queryKey: ['backlog-issues', projectId],
    queryFn: () => api.get(`/projects/${projectId}/issues?sprintId=none`).then(r => r.data.data || []),
    enabled: !!projectId
  });

  const sprints: any[] = sprintsData || [];
  const issues: any[] = issuesData || [];
  const project = projectData;

  const handleCreateSprint = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sprintName.trim()) return;
    setSprintLoading(true);
    try {
      await api.post('/sprints', {
        projectId,
        name: sprintName,
        startDate: new Date().toISOString(),
        endDate: new Date(Date.now() + 14 * 86400000).toISOString()
      });
      setShowSprintModal(false);
      setSprintName('');
      refetchSprints();
    } catch (e) {
      console.error(e);
    } finally {
      setSprintLoading(false);
    }
  };

  const projectNav = [
    { to: `/projects/${projectId}/backlog`, label: 'Backlog', active: true },
    { to: `/projects/${projectId}/board`, label: 'Board', active: false },
    { to: `/projects/${projectId}/reports`, label: 'Reports', active: false },
    { to: `/projects/${projectId}/team`, label: 'Team', active: false },
    { to: `/projects/${projectId}/settings`, label: 'Settings', active: false },
  ];

  return (
    <div className="h-full flex flex-col">
      {/* Sub-nav */}
      <div className="bg-white dark:bg-gray-800 border-b border-gray-200 dark:border-gray-700 px-6">
        <div className="flex items-center gap-1">
          {project && (
            <span className="text-sm font-semibold text-gray-900 dark:text-white mr-4">{project.name}</span>
          )}
          {projectNav.map(n => (
            <Link
              key={n.to}
              to={n.to}
              className={`px-3 py-3 text-sm font-medium border-b-2 transition-colors ${
                n.active
                  ? 'border-blue-600 text-blue-600 dark:text-blue-400'
                  : 'border-transparent text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'
              }`}
            >
              {n.label}
            </Link>
          ))}
          <div className="ml-auto flex items-center gap-2">
            {canManageProject && (
              <button
                onClick={() => setShowSprintModal(true)}
                className="px-3 py-1.5 text-sm border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700 rounded-lg font-medium"
              >
                Create Sprint
              </button>
            )}
            {canCreate && (
              <button
                onClick={() => setShowIssueModal(true)}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium rounded-lg"
              >
                <Plus size={14} /> Create task
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-6 max-w-5xl mx-auto w-full">
        {/* Sprints */}
        {sprints.length > 0 && (
          <div className="mb-8 space-y-4">
            <h2 className="text-sm font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">Sprints</h2>
            {sprints.map(sprint => (
              <SprintCard key={sprint.id} sprint={sprint} canManage={canManageProject} onUpdate={refetchSprints} />
            ))}
          </div>
        )}

        {/* Backlog */}
        <div>
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wider">
              Backlog <span className="ml-2 text-gray-400">({issues.length})</span>
            </h2>
          </div>
          <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 divide-y divide-gray-100 dark:divide-gray-700">
            {issues.map((issue: any) => (
              <Link
                key={issue.id}
                to={`/projects/${projectId}/issues/${issue.id}`}
                className="flex items-center gap-3 px-4 py-3 hover:bg-gray-50 dark:hover:bg-gray-700/50 transition-colors group"
              >
                <PriorityBadge priority={issue.priority} showLabel={false} />
                <span className="text-xs text-gray-400 font-mono">#{issue.issueNumber}</span>
                <span className="flex-1 text-sm text-gray-800 dark:text-gray-200">{issue.title}</span>
                <span className="text-xs text-gray-400 capitalize">{issue.type}</span>
              </Link>
            ))}
            {issues.length === 0 && (
              <div className="px-4 py-12 text-center">
                <AlignLeft size={32} className="mx-auto text-gray-300 dark:text-gray-600 mb-3" />
                <p className="text-gray-500 dark:text-gray-400 text-sm">Your backlog is empty.</p>
                {canCreate && (
                  <button
                    onClick={() => setShowIssueModal(true)}
                    className="mt-3 text-sm text-blue-600 hover:text-blue-700 font-medium"
                  >
                    Create a task
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Sprint Modal */}
      {showSprintModal && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white dark:bg-gray-800 rounded-xl shadow-2xl w-full max-w-md p-6">
            <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-4">Create Sprint</h2>
            <form onSubmit={handleCreateSprint} className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Sprint Name</label>
                <input
                  type="text"
                  value={sprintName}
                  onChange={e => setSprintName(e.target.value)}
                  required
                  placeholder="Sprint 1"
                  className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white text-sm focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                />
              </div>
              <div className="flex justify-end gap-3">
                <button type="button" onClick={() => setShowSprintModal(false)} className="px-4 py-2 text-sm text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg">
                  Cancel
                </button>
                <button type="submit" disabled={sprintLoading} className="px-4 py-2 text-sm bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-medium disabled:opacity-50">
                  {sprintLoading ? 'Creating...' : 'Create Sprint'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showIssueModal && projectId && (
        <IssueModal
          projectId={projectId}
          onClose={() => setShowIssueModal(false)}
          onCreated={() => {
            refetchIssues();
            qc.invalidateQueries({ queryKey: ['board', projectId] });
          }}
        />
      )}
    </div>
  );
}