import { useEffect } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../api/client';
import { useNotificationStore } from '../store/notificationStore';
import { toast } from '../components/Toast';
import { Bell, Check, CheckCheck, Trash2 } from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';

function linkFor(n: { metadata?: string }): string | null {
  try {
    const { projectId, issueId } = JSON.parse(n.metadata || '{}');
    return projectId ? `/projects/${projectId}/${issueId ? `issues/${issueId}` : 'board'}` : null;
  } catch {
    return null;
  }
}

export default function NotificationsPage() {
  const qc = useQueryClient();
  const setUnreadCount = useNotificationStore(state => state.setUnreadCount);

  const { data, isLoading } = useQuery({
    queryKey: ['notifications'],
    queryFn: () => api.get('/notifications').then(r => r.data),
  });

  // React Query v5 dropped onSuccess — sync the badge count via effect
  useEffect(() => {
    if (data?.meta) setUnreadCount(data.meta.unreadCount || 0);
  }, [data, setUnreadCount]);

  const notifications: any[] = data?.data || [];
  const unreadCount = data?.meta?.unreadCount || 0;

  const markReadMutation = useMutation({
    mutationFn: (id: string) => api.put(`/notifications/${id}/read`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['notifications'] });
    }
  });

  const markAllReadMutation = useMutation({
    mutationFn: () => api.post('/notifications/read-all'),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['notifications'] });
      setUnreadCount(0);
      toast('success', 'All notifications marked as read');
    }
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api.delete(`/notifications/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['notifications'] });
    }
  });

  const typeColors: Record<string, string> = {
    issue_assigned: 'bg-blue-100 text-blue-600 dark:bg-blue-900/30 dark:text-blue-400',
    issue_commented: 'bg-green-100 text-green-600 dark:bg-green-900/30 dark:text-green-400',
    issue_status_changed: 'bg-amber-100 text-amber-600 dark:bg-amber-900/30 dark:text-amber-400',
    backend_ready: 'bg-green-100 text-green-600 dark:bg-green-900/30 dark:text-green-400',
    sprint_started: 'bg-purple-100 text-purple-600 dark:bg-purple-900/30 dark:text-purple-400',
    mention: 'bg-red-100 text-red-600 dark:bg-red-900/30 dark:text-red-400'
  };

  return (
    <div className="h-full overflow-y-auto p-6">
      <div className="max-w-3xl mx-auto">
        {/* Header */}
        <div className="flex items-center justify-between mb-6">
          <div>
            <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Notifications</h1>
            {unreadCount > 0 && (
              <p className="text-sm text-gray-500 dark:text-gray-400 mt-0.5">{unreadCount} unread</p>
            )}
          </div>
          {unreadCount > 0 && (
            <button
              onClick={() => markAllReadMutation.mutate()}
              disabled={markAllReadMutation.isPending}
              className="flex items-center gap-2 px-3 py-2 text-sm text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg transition-colors disabled:opacity-50"
            >
              <CheckCheck size={15} /> Mark all read
            </button>
          )}
        </div>

        {/* List */}
        <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 overflow-hidden">
          {isLoading ? (
            <div className="divide-y divide-gray-100 dark:divide-gray-700">
              {[...Array(5)].map((_, i) => (
                <div key={i} className="flex gap-3 p-4 animate-pulse">
                  <div className="w-9 h-9 bg-gray-200 dark:bg-gray-700 rounded-full flex-shrink-0" />
                  <div className="flex-1 space-y-2">
                    <div className="h-3.5 bg-gray-200 dark:bg-gray-700 rounded w-3/4" />
                    <div className="h-3 bg-gray-100 dark:bg-gray-700/50 rounded w-1/2" />
                  </div>
                </div>
              ))}
            </div>
          ) : notifications.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-20 text-center">
              <div className="w-14 h-14 bg-gray-100 dark:bg-gray-700 rounded-full flex items-center justify-center mb-4">
                <Bell size={24} className="text-gray-400" />
              </div>
              <h3 className="text-gray-900 dark:text-white font-semibold mb-1">You're all caught up!</h3>
              <p className="text-sm text-gray-400">No notifications yet.</p>
            </div>
          ) : (
            <div className="divide-y divide-gray-100 dark:divide-gray-700">
              {notifications.map((n: any) => {
                const isUnread = !n.readAt;
                const to = linkFor(n);
                const colorClass = typeColors[n.type] || 'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-400';
                return (
                  <div
                    key={n.id}
                    className={`flex gap-4 px-5 py-4 transition-colors group ${
                      isUnread ? 'bg-blue-50/50 dark:bg-blue-900/10' : 'hover:bg-gray-50 dark:hover:bg-gray-700/30'
                    }`}
                  >
                    {/* Icon */}
                    <div className={`w-9 h-9 rounded-full flex items-center justify-center flex-shrink-0 text-xs font-bold ${colorClass}`}>
                      <Bell size={14} />
                    </div>
                    {/* Content */}
                    <div className="flex-1 min-w-0">
                      <p className={`text-sm font-medium ${isUnread ? 'text-gray-900 dark:text-white' : 'text-gray-700 dark:text-gray-300'}`}>
                        {to ? <Link to={to} onClick={() => isUnread && markReadMutation.mutate(n.id)} className="hover:underline">{n.title}</Link> : n.title}
                      </p>
                      {n.body && <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5 line-clamp-2">{n.body}</p>}
                      <p className="text-xs text-gray-400 mt-1">
                        {formatDistanceToNow(new Date(n.createdAt), { addSuffix: true })}
                      </p>
                    </div>
                    {/* Actions */}
                    <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                      {isUnread && (
                        <button
                          onClick={() => markReadMutation.mutate(n.id)}
                          title="Mark as read"
                          className="p-1.5 text-blue-500 hover:bg-blue-50 dark:hover:bg-blue-900/20 rounded-lg"
                        >
                          <Check size={14} />
                        </button>
                      )}
                      <button
                        onClick={() => deleteMutation.mutate(n.id)}
                        title="Delete"
                        className="p-1.5 text-gray-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                    {/* Unread dot */}
                    {isUnread && (
                      <div className="w-2 h-2 bg-blue-500 rounded-full flex-shrink-0 mt-2" />
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}