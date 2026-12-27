import { useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { aiApi } from '../api/ai';
import { AITaskCard } from '../components/AITaskCard';
import { AIInsightPanel } from '../components/AIInsightPanel';
import { WorkflowTimeline } from '../components/WorkflowTimeline';
import { Sparkles, ArrowLeft, Brain, Pause, Play, Target, CheckSquare, Layers, ChevronDown, ChevronRight, Zap } from 'lucide-react';
import { toast } from '../components/Toast';

export default function WorkflowView() {
  const { id: projectId, workflowId } = useParams<{ id: string, workflowId: string }>();
  const qc = useQueryClient();
  const [expandedModules, setExpandedModules] = useState<Record<string, boolean>>({});

  const { data: workflow, isLoading } = useQuery({
    queryKey: ['workflow', workflowId],
    queryFn: () => aiApi.getWorkflow(workflowId!).then(r => r.data.data),
    enabled: !!workflowId
  });

  const toggleModule = (id: string) => {
    setExpandedModules(prev => ({ ...prev, [id]: !prev[id] }));
  };

  const approveTaskMutation = useMutation({
    mutationFn: (taskId: string) => aiApi.approveTask(taskId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['workflow', workflowId] });
      toast('success', 'Task approved and issue created');
    }
  });

  const rejectTaskMutation = useMutation({
    mutationFn: (taskId: string) => aiApi.rejectTask(taskId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['workflow', workflowId] });
      toast('success', 'Task rejected');
    }
  });

  const bulkApproveMutation = useMutation({
    mutationFn: (moduleId: string) => aiApi.bulkApproveTasks(moduleId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['workflow', workflowId] });
      toast('success', 'All tasks in module approved');
    }
  });

  const iterateMutation = useMutation({
    mutationFn: () => aiApi.iterateWorkflow(workflowId!),
    onSuccess: () => {
      toast('success', 'Iteration requested. AI is analyzing next steps...');
      qc.invalidateQueries({ queryKey: ['workflow', workflowId] });
    }
  });

  if (isLoading) {
    return (
      <div className="p-6 flex justify-center">
        <div className="w-8 h-8 border-4 border-indigo-600 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (!workflow) {
    return <div className="p-6 text-center">Workflow not found</div>;
  }

  const overallProgress = workflow.totalModules > 0 
    ? (workflow.completedModules / workflow.totalModules) * 100 
    : 0;

  // Stats calc
  let totalTasks = 0;
  let approvedTasks = 0;
  let pendingTasks = 0;
  workflow.modules?.forEach((m: any) => {
    m.tasks?.forEach((t: any) => {
      totalTasks++;
      if (t.status === 'approved' || t.status === 'done') approvedTasks++;
      if (t.status === 'pending_approval') pendingTasks++;
    });
  });

  return (
    <div className="flex h-full overflow-hidden bg-gray-50 dark:bg-gray-900">
      <div className="flex-1 overflow-y-auto p-6 scrollbar-thin">
        <div className="max-w-4xl mx-auto">
          {/* Header */}
          <div className="mb-6">
            <Link 
              to={`/projects/${projectId}/workflows`}
              className="inline-flex items-center text-sm text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200 mb-4"
            >
              <ArrowLeft size={16} className="mr-1" /> Back to Workflows
            </Link>
            
            <div className="flex justify-between items-start">
              <div>
                <h1 className="text-2xl font-bold text-gray-900 dark:text-white mb-2">{workflow.title}</h1>
                <div className="flex items-center gap-3">
                  <span className={`px-2.5 py-1 rounded-full text-xs font-medium ${
                    workflow.status === 'completed' ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400' :
                    workflow.status === 'active' ? 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400' :
                    workflow.status === 'paused' ? 'bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-400' :
                    'bg-gray-100 text-gray-700 dark:bg-gray-700 dark:text-gray-300'
                  }`}>
                    {workflow.status}
                  </span>
                  <span className="text-sm text-gray-500 flex items-center gap-1">
                    <Target size={14} /> {workflow.completedModules} of {workflow.totalModules} modules
                  </span>
                </div>
              </div>
              
              <div className="flex gap-2">
                <button 
                  className="flex items-center gap-2 px-3 py-1.5 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-lg text-sm font-medium hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors"
                >
                  {workflow.status === 'paused' ? <><Play size={16} /> Resume</> : <><Pause size={16} /> Pause</>}
                </button>
                <button 
                  onClick={() => iterateMutation.mutate()}
                  disabled={iterateMutation.isPending}
                  className="flex items-center gap-2 px-3 py-1.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-sm font-medium transition-colors"
                >
                  {iterateMutation.isPending ? <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" /> : <Zap size={16} />}
                  Generate Next Steps
                </button>
              </div>
            </div>

            <div className="mt-4 h-2 w-full bg-gray-200 dark:bg-gray-700 rounded-full overflow-hidden">
              <div 
                className="h-full bg-indigo-500 rounded-full transition-all duration-500"
                style={{ width: `${overallProgress}%` }}
              />
            </div>
          </div>

          <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 p-5 mb-8 flex gap-4">
            <div className="mt-1 text-indigo-500"><Brain size={24} /></div>
            <div>
              <h3 className="text-sm font-semibold text-gray-900 dark:text-white mb-1">Project Objective</h3>
              <p className="text-sm text-gray-600 dark:text-gray-300">{workflow.objective}</p>
            </div>
          </div>

          <div className="space-y-6">
            <h2 className="text-lg font-semibold text-gray-900 dark:text-white flex items-center gap-2">
              <Layers size={20} className="text-indigo-500" />
              Workflow Modules
            </h2>

            {workflow.modules?.map((module: any) => {
              const isExpanded = expandedModules[module.id] !== false; // Default true
              const pendingModuleTasks = module.tasks?.filter((t: any) => t.status === 'pending_approval').length || 0;

              return (
                <div key={module.id} className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 overflow-hidden">
                  <div 
                    className="p-4 border-b border-gray-100 dark:border-gray-700 flex items-center justify-between cursor-pointer hover:bg-gray-50 dark:hover:bg-gray-700/50 transition-colors"
                    onClick={() => toggleModule(module.id)}
                  >
                    <div className="flex items-center gap-3">
                      {isExpanded ? <ChevronDown size={20} className="text-gray-400" /> : <ChevronRight size={20} className="text-gray-400" />}
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-gray-900 dark:text-white">{module.position}. {module.name}</span>
                          <span className={`text-xs px-2 py-0.5 rounded-full ${
                            module.status === 'completed' ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400' :
                            module.status === 'in_progress' ? 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400' :
                            'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-400'
                          }`}>
                            {module.status}
                          </span>
                        </div>
                        <p className="text-sm text-gray-500 dark:text-gray-400 mt-1 line-clamp-1">{module.description}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-4">
                      <div className="text-right">
                        <div className="text-xs text-gray-500">{module.completionPct}%</div>
                        <div className="w-24 h-1.5 bg-gray-200 dark:bg-gray-700 rounded-full mt-1">
                          <div className="h-full bg-indigo-500 rounded-full" style={{ width: `${module.completionPct}%` }} />
                        </div>
                      </div>
                    </div>
                  </div>

                  {isExpanded && (
                    <div className="p-4 bg-gray-50/50 dark:bg-gray-800/50 space-y-4">
                      {module.aiRationale && (
                        <AIInsightPanel 
                          title="AI Rationale" 
                          content={module.aiRationale}
                          defaultOpen={true}
                        />
                      )}

                      <div className="flex justify-between items-center pt-2">
                        <h4 className="font-medium text-gray-900 dark:text-white flex items-center gap-2">
                          <CheckSquare size={16} className="text-gray-400" />
                          Generated Tasks
                        </h4>
                        {pendingModuleTasks > 0 && (
                          <button
                            onClick={(e) => { e.stopPropagation(); bulkApproveMutation.mutate(module.id); }}
                            disabled={bulkApproveMutation.isPending}
                            className="text-xs px-3 py-1.5 bg-indigo-100 hover:bg-indigo-200 text-indigo-700 dark:bg-indigo-900/30 dark:hover:bg-indigo-900/50 dark:text-indigo-300 rounded font-medium transition-colors"
                          >
                            Bulk Approve ({pendingModuleTasks})
                          </button>
                        )}
                      </div>

                      <div className="grid grid-cols-1 gap-3">
                        {module.tasks?.map((task: any) => (
                          <AITaskCard 
                            key={task.id} 
                            task={task} 
                            projectId={projectId!}
                            onApprove={(id) => approveTaskMutation.mutate(id)}
                            onReject={(id) => rejectTaskMutation.mutate(id)}
                          />
                        ))}
                        {(!module.tasks || module.tasks.length === 0) && (
                          <div className="text-center py-6 text-sm text-gray-500 border border-dashed border-gray-300 dark:border-gray-700 rounded-lg">
                            No tasks generated for this module yet.
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Right Side Panel */}
      <div className="w-80 border-l border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 overflow-y-auto p-6 scrollbar-thin">
        <h3 className="font-semibold text-gray-900 dark:text-white mb-4">Workflow Overview</h3>
        
        <div className="space-y-4 mb-8">
          <div className="bg-gray-50 dark:bg-gray-900 rounded-lg p-3 flex justify-between items-center">
            <span className="text-sm text-gray-600 dark:text-gray-400">Total Tasks</span>
            <span className="font-semibold text-gray-900 dark:text-white">{totalTasks}</span>
          </div>
          <div className="bg-green-50 dark:bg-green-900/20 rounded-lg p-3 flex justify-between items-center">
            <span className="text-sm text-green-700 dark:text-green-400">Approved</span>
            <span className="font-semibold text-green-700 dark:text-green-400">{approvedTasks}</span>
          </div>
          <div className="bg-amber-50 dark:bg-amber-900/20 rounded-lg p-3 flex justify-between items-center">
            <span className="text-sm text-amber-700 dark:text-amber-400">Pending</span>
            <span className="font-semibold text-amber-700 dark:text-amber-400">{pendingTasks}</span>
          </div>
        </div>

        <h3 className="font-semibold text-gray-900 dark:text-white mb-4">Module Timeline</h3>
        <WorkflowTimeline modules={workflow.modules || []} />
      </div>
    </div>
  );
}
