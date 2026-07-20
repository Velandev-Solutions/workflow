import { Link } from 'react-router-dom';
import { StatusBadge } from './StatusBadge';
import { PriorityBadge } from './PriorityBadge';
import { MemberAvatar } from './MemberAvatar';
import { MessageSquare } from 'lucide-react';

interface Issue {
  id: string;
  projectId: string;
  issueNumber: number;
  title: string;
  type: string;
  priority: string;
  status: { id: string; name: string; color: string };
  assignee?: { id: string; name: string; avatarUrl?: string };
  _count?: { comments: number };
}

export function IssueCard({ issue, dragging }: { issue: Issue; dragging?: boolean }) {
  return (
    <Link
      to={`/projects/${issue.projectId}/issues/${issue.id}`}
      className={`block bg-white dark:bg-gray-700 rounded-lg p-3 border border-gray-200 dark:border-gray-600 hover:border-blue-400 dark:hover:border-blue-500 hover:shadow-md transition-all cursor-pointer ${
        dragging ? 'shadow-lg rotate-2 opacity-90' : ''
      }`}
    >
      <div className="flex items-start justify-between gap-2 mb-2">
        <p className="text-sm text-gray-800 dark:text-gray-200 font-medium leading-snug line-clamp-2">{issue.title}</p>
      </div>
      <div className="flex items-center justify-between mt-2">
        <div className="flex items-center gap-2">
          <PriorityBadge priority={issue.priority} showLabel={false} />
          <span className="text-xs text-gray-400">#{issue.issueNumber}</span>
        </div>
        <div className="flex items-center gap-2">
          {issue._count?.comments ? (
            <span className="flex items-center gap-1 text-xs text-gray-400">
              <MessageSquare size={12} />{issue._count.comments}
            </span>
          ) : null}
          {issue.assignee && (
            <MemberAvatar name={issue.assignee.name} avatarUrl={issue.assignee.avatarUrl} size="sm" />
          )}
        </div>
      </div>
    </Link>
  );
}