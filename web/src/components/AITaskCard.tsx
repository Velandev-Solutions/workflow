import { PriorityBadge } from './PriorityBadge';
import { MemberAvatar } from './MemberAvatar';
import { CheckCircle, XCircle, Clock, Link as LinkIcon, ExternalLink } from 'lucide-react';
import { Link } from 'react-router-dom';

interface AITaskCardProps {
  task: {
    id: string;
    title: string;
    description?: string;
    type: string;
    priority: string;
    estimatedHours?: number;
    requiredSkills: string;
    suggestedAssignee?: { id: string; name: string; avatarUrl?: string };
    assignmentReason?: string;
    status: string;
    issueId?: string;
  };
  projectId: string;
  onApprove: (taskId: string) => void;
  onReject: (taskId: string) => void;
}

export function AITaskCard({ task, projectId, onApprove, onReject }: AITaskCardProps) {
  let priorityColor = 'border-l-4 border-gray-300 dark:border-gray-600';
  if (task.priority === 'critical') priorityColor = 'border-l-4 border-red-500';
  else if (task.priority === 'high') priorityColor = 'border-l-4 border-orange-500';
  else if (task.priority === 'medium') priorityColor = 'border-l-4 border-yellow-500';
  else if (task.priority === 'low') priorityColor = 'border-l-4 border-green-500';

  let skills: string[] = [];
  try {
    skills = JSON.parse(task.requiredSkills);
  } catch (e) {
    skills = [];
  }

  return (
    <div className={`bg-white dark:bg-gray-800 rounded-lg shadow-sm border border-gray-200 dark:border-gray-700 p-4 ${priorityColor}`}>
      <div className="flex justify-between items-start gap-4">
        <div className="flex-1">
          <h4 className="text-sm font-medium text-gray-900 dark:text-white line-clamp-2">{task.title}</h4>
          {task.description && (
            <p className="mt-1 text-xs text-gray-500 dark:text-gray-400 line-clamp-2">{task.description}</p>
          )}
          
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <PriorityBadge priority={task.priority} showLabel={false} />
            <span className="text-xs capitalize px-2 py-0.5 rounded bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300">
              {task.type.replace('_', ' ')}
            </span>
            {task.estimatedHours && (
              <span className="flex items-center gap-1 text-xs px-2 py-0.5 rounded bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400">
                <Clock size={12} />
                {task.estimatedHours}h
              </span>
            )}
            {skills.map(skill => (
              <span key={skill} className="text-[10px] px-1.5 py-0.5 rounded-full bg-purple-50 dark:bg-purple-900/30 text-purple-600 dark:text-purple-400 border border-purple-100 dark:border-purple-800">
                {skill}
              </span>
            ))}
          </div>
        </div>

        <div className="flex flex-col items-end gap-2 flex-shrink-0">
          {task.suggestedAssignee && (
            <div className="flex items-center gap-2 group relative">
              <span className="text-xs text-gray-500 dark:text-gray-400">Suggested:</span>
              <MemberAvatar name={task.suggestedAssignee.name} avatarUrl={task.suggestedAssignee.avatarUrl} size="sm" />
              {task.assignmentReason && (
                <div className="hidden group-hover:block absolute bottom-full right-0 mb-2 w-48 p-2 text-xs bg-gray-900 text-white rounded shadow-lg z-10 whitespace-normal">
                  {task.assignmentReason}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      <div className="mt-4 pt-3 border-t border-gray-100 dark:border-gray-700 flex justify-between items-center">
        <div>
          {task.status === 'pending_approval' && (
            <span className="text-xs font-medium text-amber-600 dark:text-amber-400">Pending Approval</span>
          )}
          {task.status === 'approved' && (
            <span className="text-xs font-medium text-green-600 dark:text-green-400">Approved ✓</span>
          )}
          {task.status === 'rejected' && (
            <span className="text-xs font-medium text-gray-500 dark:text-gray-400">Rejected</span>
          )}
          {task.status === 'done' && (
            <span className="text-xs font-medium text-blue-600 dark:text-blue-400">Completed ✓</span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {task.status === 'pending_approval' && (
            <>
              <button
                onClick={() => onReject(task.id)}
                className="flex items-center gap-1 px-2 py-1 text-xs font-medium text-red-600 hover:text-red-700 bg-red-50 hover:bg-red-100 dark:bg-red-900/20 dark:hover:bg-red-900/40 rounded transition-colors"
              >
                <XCircle size={14} /> Reject
              </button>
              <button
                onClick={() => onApprove(task.id)}
                className="flex items-center gap-1 px-2 py-1 text-xs font-medium text-green-600 hover:text-green-700 bg-green-50 hover:bg-green-100 dark:bg-green-900/20 dark:hover:bg-green-900/40 rounded transition-colors"
              >
                <CheckCircle size={14} /> Approve
              </button>
            </>
          )}
          
          {(task.status === 'approved' || task.status === 'done') && task.issueId && (
            <Link
              to={`/projects/${projectId}/issues/${task.issueId}`}
              className="flex items-center gap-1 px-2 py-1 text-xs font-medium text-blue-600 hover:text-blue-700 bg-blue-50 hover:bg-blue-100 dark:bg-blue-900/20 dark:hover:bg-blue-900/40 rounded transition-colors"
            >
              <ExternalLink size={14} /> View Issue
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}
