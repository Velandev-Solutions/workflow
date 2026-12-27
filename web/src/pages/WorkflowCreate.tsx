import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { aiApi } from '../api/ai';
import { Sparkles, Loader2, ArrowLeft } from 'lucide-react';
import { Link } from 'react-router-dom';
import { toast } from '../components/Toast';

export default function WorkflowCreate() {
  const { id: projectId } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const qc = useQueryClient();

  const [title, setTitle] = useState('');
  const [objective, setObjective] = useState('');
  const [loadingStep, setLoadingStep] = useState<string | null>(null);

  const createWorkflowMutation = useMutation({
    mutationFn: async () => {
      if (!projectId) throw new Error('No project ID');
      
      setLoadingStep('Initializing workflow...');
      const createRes = await aiApi.createWorkflow({ projectId, title, objective });
      const workflowId = createRes.data.data.id;
      
      setLoadingStep('AI is analyzing your objective and generating modules...');
      await aiApi.decomposeWorkflow(workflowId);
      
      setLoadingStep('Matching tasks to your team members...');
      await aiApi.assignTasks(workflowId);
      
      return workflowId;
    },
    onSuccess: (workflowId) => {
      qc.invalidateQueries({ queryKey: ['workflows', projectId] });
      toast('success', 'Workflow generated successfully!');
      navigate(`/projects/${projectId}/workflows/${workflowId}`);
    },
    onError: (error: any) => {
      setLoadingStep(null);
      toast('error', error?.response?.data?.message || 'Failed to create workflow');
    }
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !objective.trim()) return;
    createWorkflowMutation.mutate();
  };

  if (loadingStep) {
    return (
      <div className="flex flex-col items-center justify-center h-[70vh]">
        <div className="relative mb-8">
          <div className="absolute inset-0 bg-indigo-500 rounded-full blur animate-pulse opacity-20 size-24"></div>
          <div className="bg-white dark:bg-gray-800 p-4 rounded-full border border-indigo-100 dark:border-indigo-900 relative z-10 shadow-lg">
            <Sparkles size={40} className="text-indigo-600 dark:text-indigo-400 animate-pulse" />
          </div>
        </div>
        <h2 className="text-xl font-bold text-gray-900 dark:text-white mb-2 text-center">Generating Workflow</h2>
        <div className="flex items-center text-indigo-600 dark:text-indigo-400 font-medium">
          <Loader2 size={16} className="animate-spin mr-2" />
          {loadingStep}
        </div>
      </div>
    );
  }

  return (
    <div className="p-6 max-w-3xl mx-auto">
      <Link 
        to={`/projects/${projectId}/workflows`}
        className="inline-flex items-center text-sm text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200 mb-6"
      >
        <ArrowLeft size={16} className="mr-1" /> Back to Workflows
      </Link>

      <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 overflow-hidden shadow-sm">
        <div className="bg-gradient-to-r from-indigo-50 to-blue-50 dark:from-indigo-900/20 dark:to-blue-900/20 p-6 border-b border-gray-200 dark:border-gray-700">
          <div className="flex items-center gap-3 mb-2">
            <div className="bg-indigo-100 dark:bg-indigo-900/50 p-2 rounded-lg text-indigo-600 dark:text-indigo-400">
              <Sparkles size={24} />
            </div>
            <h1 className="text-2xl font-bold text-gray-900 dark:text-white">What do you want to build?</h1>
          </div>
          <p className="text-gray-600 dark:text-gray-300 ml-11">
            Describe your project goal, and FlowDesk AI will plan out the entire workflow for you.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-6">
          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">
              Workflow Title
            </label>
            <input
              type="text"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Implement User Authentication System"
              className="w-full px-4 py-2 border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-white rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-transparent outline-none transition-shadow"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1.5">
              Project Objective
            </label>
            <textarea
              required
              value={objective}
              onChange={(e) => setObjective(e.target.value)}
              rows={5}
              placeholder="Describe the project outcome you want to achieve. Be specific about features, requirements, and goals. The AI will break this down into modules and tasks."
              className="w-full px-4 py-3 border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-white rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-transparent outline-none transition-shadow resize-y"
            ></textarea>
            <p className="text-xs text-gray-500 mt-2">
              Tip: The more detail you provide about your stack and requirements, the better the AI can assign tasks to the right team members.
            </p>
          </div>

          <div className="pt-4 flex justify-end">
            <button
              type="submit"
              disabled={createWorkflowMutation.isPending || !title.trim() || !objective.trim()}
              className="flex items-center gap-2 bg-indigo-600 hover:bg-indigo-700 disabled:bg-indigo-400 text-white px-6 py-2.5 rounded-lg font-medium transition-colors"
            >
              {createWorkflowMutation.isPending ? (
                <>
                  <Loader2 size={18} className="animate-spin" />
                  Generating...
                </>
              ) : (
                <>
                  <Sparkles size={18} />
                  Generate Workflow
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
