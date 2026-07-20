import { formatDistanceToNow } from 'date-fns';
import { MemberAvatar } from './MemberAvatar';

interface Activity {
  id: string;
  action: string;
  createdAt: string;
  user: { id: string; name: string; avatarUrl?: string };
  oldValue?: string;
  newValue?: string;
}

export function ActivityFeed({ activities }: { activities: Activity[] }) {
  if (!activities.length) {
    return (
      <div className="text-gray-500 dark:text-gray-400 text-sm py-4 text-center">
        No activity yet.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {activities.map(a => (
        <div key={a.id} className="flex gap-3">
          <MemberAvatar name={a.user.name} avatarUrl={a.user.avatarUrl} size="sm" />
          <div className="flex-1 min-w-0">
            <p className="text-sm text-gray-700 dark:text-gray-300">
              <span className="font-medium">{a.user.name}</span>{' '}
              <span className="text-gray-600 dark:text-gray-400">{a.action}</span>
              {a.newValue && <span className="font-medium"> {a.newValue}</span>}
            </p>
            <p className="text-xs text-gray-400 mt-0.5">
              {formatDistanceToNow(new Date(a.createdAt), { addSuffix: true })}
            </p>
          </div>
        </div>
      ))}
    </div>
  );
}