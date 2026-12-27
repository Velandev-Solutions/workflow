import { useQuery } from '@tanstack/react-query';
import { Link, useParams } from 'react-router-dom';
import { aiApi } from '../api/ai';
import { Sparkles, Plus, Target, Clock } from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';

export default function WorkflowList() {
  const { id: projectId } = useParams<{ id: string }>();

  const { data: workflowsData, isLoading } = useQuery({
    queryKey: ['workflows', projectId],
    queryFn: () => aiApi.listWorkflows(projectId!).then(r => r.data.data),
    enabled: !!projectId
  });

  const workflows = workflowsData || [];

  if (isLoading) {
    return (
      <div className="p-6 max-w-6xl mx-auto flex justify-center mt-20">
        <div className="animate-pulse flex flex-col items-center">
          <div className="w-12 h-12 bg-gray-200 dark:bg-gray-700 rounded-full mb-4"></div>
          <div className="h-4 bg-gray-200 dark:bg-gray-700 rounded w-32"></div>
        </div>
      </div>
    );
  }

  return (
    <div className="p-6 max-w-6xl mx-auto">
      <div className="flex items-center justify-between mb-8">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white flex items-center gap-2">
            <Sparkles className="text-indigo-500" />
            AI Workflows
          </h1>
          <p className="text-gray-500 dark:text-gray-400 mt-1">
            Let AI plan and manage your project tasks.
          </p>
        </div>
        <Link
          to={`/projects/${projectId}/workflows/new`}
          className="flex items-center gap-2 bg-blue-600 hover:bg-blue-700 text-white px-4 py-2 rounded-lg font-medium transition-colors"
        >
          <Plus size={18} />
          New Workflow
        </Link>
      </div>

      {workflows.length === 0 ? (
        <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 p-12 text-center flex flex-col items-center">
          <div className="w-16 h-16 bg-indigo-50 dark:bg-indigo-900/20 text-indigo-500 rounded-2xl flex items-center justify-center mb-4">
            <Sparkles size={32} />
          </div>
          <h3 className="text-xl font-bold text-gray-900 dark:text-white mb-2">Create your first AI workflow</h3>
          <p className="text-gray-500 dark:text-gray-400 max-w-md mb-6">
            Describe what you want to build, and FlowDesk AI will automatically break it down into modules and tasks, and assign them to your team based on their skills.
          </p>
          <Link
            to={`/projects/${projectId}/workflows/new`}
            className="flex items-center gap-2 bg-blue-600 hover:bg-blue-700 text-white px-6 py-2.5 rounded-lg font-medium transition-colors"
          >
            <Plus size={18} />
            Generate Workflow
          </Link>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
          {workflows.map((workflow: any) => (
            <Link
              key={workflow.id}
              to={`/projects/${projectId}/workflows/${workflow.id}`}
              className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 p-5 hover:border-indigo-400 hover:shadow-md transition-all group flex flex-col h-full"
            >
              <div className="flex justify-between items-start mb-3">
                <h3 className="font-semibold text-gray-900 dark:text-white text-lg line-clamp-1 group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors">
                  {workflow.title}
                </h3>
                <span className={`px-2.5 py-1 rounded-full text-xs font-medium ${
                  workflow.status === 'completed' ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400' :
                  workflow.status === 'active' ? 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400' :
                  workflow.status === 'paused' ? 'bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-400' :
                  'bg-gray-100 text-gray-700 dark:bg-gray-700 dark:text-gray-300'
                }`}>
                  {workflow.status}
                </span>
              </div>
              
              <p className="text-sm text-gray-500 dark:text-gray-400 line-clamp-2 mb-4 flex-1">
                {workflow.objective}
              </p>

              <div className="mt-auto space-y-4">
                <div>
                  <div className="flex justify-between text-xs mb-1.5">
                    <span className="text-gray-500 dark:text-gray-400 flex items-center gap-1">
                      <Target size={14} /> Progress
                    </span>
                    <span className="font-medium text-gray-700 dark:text-gray-300">
                      {workflow.completedModules} / {workflow.totalModules} modules
                    </span>
                  </div>
                  <div className="h-1.5 w-full bg-gray-100 dark:bg-gray-700 rounded-full overflow-hidden">
                    <div 
                      className="h-full bg-indigo-500 rounded-full" 
                      style={{ width: `${workflow.totalModules ? (workflow.completedModules / workflow.totalModules) * 100 : 0}%` }}
                    />
                  </div>
                </div>

                <div className="flex items-center text-xs text-gray-400 pt-3 border-t border-gray-100 dark:border-gray-700">
                  <Clock size={12} className="mr-1" />
                  Created {formatDistanceToNow(new Date(workflow.createdAt), { addSuffix: true })}
                </div>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
