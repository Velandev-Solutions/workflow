import { useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '../api/client';
import { usePermissions } from '../hooks/usePermissions';
import { BriefPanel } from '../components/planner/BriefPanel';
import { PlanReview } from '../components/planner/PlanReview';
import { BriefResponse, MemberRow, RunDetail, RunSummary } from '../components/planner/types';
import { Loader2, Lock, Sparkles, TriangleAlert } from 'lucide-react';

export default function AiPlanner() {
  const { id: projectId } = useParams<{ id: string }>();
  const { canManageProject } = usePermissions({ projectId });

  const briefQ = useQuery({
    queryKey: ['planner-brief', projectId],
    queryFn: () => api.get(`/projects/${projectId}/planner/brief`).then(r => r.data.data as BriefResponse),
    enabled: !!projectId && canManageProject,
  });

  // Poll the run list while something is generating (the server also pushes plan:updated)
  const runsQ = useQuery({
    queryKey: ['planner-runs', projectId],
    queryFn: () => api.get(`/projects/${projectId}/planner/runs`).then(r => r.data.data as RunSummary[]),
    enabled: !!projectId && canManageProject,
    refetchInterval: q => (q.state.data?.some(r => r.status === 'generating') ? 3000 : false),
  });

  // The newest run that is still relevant (discarded ones are hidden)
  const latest = (runsQ.data || []).find(r => r.status !== 'discarded');

  const runQ = useQuery({
    queryKey: ['planner-run', projectId, latest?.id],
    queryFn: () => api.get(`/projects/${projectId}/planner/runs/${latest!.id}`).then(r => r.data.data as RunDetail),
    enabled: !!projectId && !!latest && latest.status !== 'generating',
  });

  const membersQ = useQuery({
    queryKey: ['project-members', projectId],
    queryFn: () => api.get(`/projects/${projectId}/members`).then(r => (r.data.data || []) as MemberRow[]),
    enabled: !!projectId && canManageProject,
  });

  if (!canManageProject) {
    return (
      <div className="h-full flex items-center justify-center p-6">
        <div className="text-center max-w-sm">
          <Lock size={32} className="text-gray-300 dark:text-gray-600 mx-auto mb-3" />
          <p className="text-gray-500 dark:text-gray-400">Only project managers can use the AI Planner.</p>
        </div>
      </div>
    );
  }

  const generating = latest?.status === 'generating';
  const assignable = (membersQ.data || []).filter(m => m.role !== 'viewer');
  const run = runQ.data;

  return (
    <div className="h-full overflow-y-auto p-6">
      <div className="max-w-4xl mx-auto space-y-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white flex items-center gap-2">
            <Sparkles size={22} className="text-purple-500" /> AI Planner
          </h1>
          <p className="text-sm text-gray-500 dark:text-gray-400 mt-0.5">
            Describe the work, point Claude at the code and designs, then review and approve the sprints, tasks, test cases and assignments it proposes. Nothing is created until you approve.
          </p>
        </div>

        {briefQ.isLoading && <div className="h-40 bg-gray-100 dark:bg-gray-800 rounded-xl animate-pulse" />}
        {briefQ.isError && <p className="text-sm text-red-600">Could not load the brief.</p>}

        {briefQ.data && (
          // keyed on the brief id so the form re-seeds once a first brief is saved
          <BriefPanel
            key={briefQ.data.brief?.id ?? 'new'}
            projectId={projectId!}
            data={briefQ.data}
            generating={!!generating}
            onGenerated={() => runsQ.refetch()}
          />
        )}

        {generating && (
          <div className="flex items-center gap-3 p-5 rounded-xl border border-purple-200 dark:border-purple-800 bg-purple-50 dark:bg-purple-900/20 text-sm text-purple-800 dark:text-purple-300">
            <Loader2 size={18} className="animate-spin flex-shrink-0" />
            <div>
              <p className="font-medium">Claude is reading the brief and planning the work…</p>
              <p className="text-xs opacity-80 mt-0.5">This usually takes one to several minutes. You can leave this page; the plan will be waiting here.</p>
            </div>
          </div>
        )}

        {latest?.status === 'failed' && (
          <div className="flex gap-3 p-4 rounded-xl border border-red-300 bg-red-50 dark:bg-red-900/20 dark:border-red-700 text-sm text-red-800 dark:text-red-300">
            <TriangleAlert size={18} className="flex-shrink-0 mt-0.5" />
            <div>
              <p className="font-medium">Plan generation failed</p>
              <p className="mt-0.5">{latest.error || 'Something went wrong. Please try again.'}</p>
            </div>
          </div>
        )}

        {run?.plan && (run.status === 'ready' || run.status === 'applied') && (
          <PlanReview
            key={run.id}
            projectId={projectId!}
            run={run}
            members={assignable}
            sprintLengthDays={briefQ.data?.brief?.sprintLengthDays ?? 14}
          />
        )}
      </div>
    </div>
  );
}
