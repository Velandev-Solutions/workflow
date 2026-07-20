import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { useAuthStore } from '../store/authStore';
import { usePermissions } from '../hooks/usePermissions';
import { api } from '../api/client';
import { PriorityBadge } from '../components/PriorityBadge';
import { StatusBadge } from '../components/StatusBadge';
import { FolderKanban, CheckCircle2, Clock, AlertTriangle, Plus, ArrowRight, Shield, Crown, Users } from 'lucide-react';

export default function Dashboard() {
  const user = useAuthStore(s => s.user) as any;
  const { isOrgAdmin, canAccessAdmin, orgRole } = usePermissions();

  const { data: projectsData } = useQuery({
    queryKey: ['projects'],
    queryFn: () => api.get('/projects').then(r => r.data.data || [])
  });

  const { data: myIssuesData } = useQuery({
    queryKey: ['my-issues'],
    queryFn: () => api.get('/issues?assigneeId=me').then(r => r.data.data || [])
  });

  const { data: orgStatsData } = useQuery({
    queryKey: ['org-stats'],
    queryFn: () => api.get('/users/admin/stats').then(r => r.data.data),
    enabled: canAccessAdmin
  });

  const projects: any[] = projectsData || [];
  const myIssues: any[] = myIssuesData || [];
  const orgStats = orgStatsData || null;

  const stats = [
    {
      label: 'Total Projects',
      value: projects.length,
      icon: FolderKanban,
      bg: 'bg-blue-50 dark:bg-blue-900/20',
      iconColor: 'text-blue-600'
    },
    {
      label: 'My Open Issues',
      value: myIssues.filter((i: any) => i.status?.category !== 'done').length,
      icon: AlertTriangle,
      bg: 'bg-amber-50 dark:bg-amber-900/20',
      iconColor: 'text-amber-600'
    },
    {
      label: 'In Progress',
      value: myIssues.filter((i: any) => i.status?.category === 'in_progress').length,
      icon: Clock,
      bg: 'bg-purple-50 dark:bg-purple-900/20',
      iconColor: 'text-purple-600'
    },
    {
      label: 'Completed',
      value: myIssues.filter((i: any) => i.status?.category === 'done').length,
      icon: CheckCircle2,
      bg: 'bg-green-50 dark:bg-green-900/20',
      iconColor: 'text-green-600'
    },
  ];

  return (
    <div className="p-6 max-w-7xl mx-auto">
      {/* Header */}
      <div className="mb-6">
        <div className="flex items-start justify-between">
          <div>
            <h1 className="text-2xl font-bold text-gray-900 dark:text-white">
              Good {new Date().getHours() < 12 ? 'morning' : new Date().getHours() < 17 ? 'afternoon' : 'evening'}, {user?.name?.split(' ')[0]} 👋
            </h1>
            <p className="text-gray-500 dark:text-gray-400 mt-1 text-sm">
              Here's what's happening with your projects today.
            </p>
          </div>
          {/* Role badge */}
          <div className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-sm font-medium ${
            orgRole === 'owner' ? 'bg-amber-100 text-amber-700 dark:bg-amber-900/20 dark:text-amber-400' :
            orgRole === 'admin' ? 'bg-blue-100 text-blue-700 dark:bg-blue-900/20 dark:text-blue-400' :
            'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-300'
          }`}>
            {orgRole === 'owner' ? <Crown size={14} /> : orgRole === 'admin' ? <Shield size={14} /> : <Users size={14} />}
            <span className="capitalize">{orgRole}</span>
          </div>
        </div>
      </div>

      {/* Admin banner — shown only to owner/admin */}
      {canAccessAdmin && orgStats && (
        <div className="mb-6 bg-gradient-to-r from-amber-50 to-orange-50 dark:from-amber-900/20 dark:to-orange-900/20 border border-amber-200 dark:border-amber-800 rounded-xl p-4 flex items-center gap-4">
          <div className="w-10 h-10 bg-gradient-to-br from-amber-400 to-orange-500 rounded-xl flex items-center justify-center flex-shrink-0">
            <Shield size={18} className="text-white" />
          </div>
          <div className="flex-1">
            <p className="text-sm font-semibold text-amber-800 dark:text-amber-300">Organisation Overview</p>
            <div className="flex gap-4 mt-1 text-xs text-amber-700 dark:text-amber-400">
              <span><strong>{orgStats.activeUsers}</strong> / {orgStats.totalUsers} active members</span>
              <span><strong>{orgStats.activeProjects}</strong> / {orgStats.totalProjects} active projects</span>
              <span><strong>{orgStats.totalIssues}</strong> total issues</span>
            </div>
          </div>
          <Link to="/admin" className="flex items-center gap-1 text-xs font-medium text-amber-700 dark:text-amber-400 hover:underline flex-shrink-0">
            Manage <ArrowRight size={12} />
          </Link>
        </div>
      )}

      {/* Stats */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-8">
        {stats.map(s => (
          <div key={s.label} className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 p-5">
            <div className={`w-10 h-10 ${s.bg} rounded-lg flex items-center justify-center mb-3`}>
              <s.icon size={20} className={s.iconColor} />
            </div>
            <div className="text-3xl font-bold text-gray-900 dark:text-white mb-1">{s.value}</div>
            <div className="text-sm text-gray-500 dark:text-gray-400">{s.label}</div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* My Issues */}
        <div className="lg:col-span-2 bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700">
          <div className="flex items-center justify-between px-5 py-4 border-b border-gray-200 dark:border-gray-700">
            <h2 className="font-semibold text-gray-900 dark:text-white">My Issues</h2>
          </div>
          <div className="divide-y divide-gray-100 dark:divide-gray-700">
            {myIssues.slice(0, 8).map((issue: any) => (
              <Link
                key={issue.id}
                to={`/projects/${issue.projectId}/issues/${issue.id}`}
                className="flex items-center gap-3 px-5 py-3 hover:bg-gray-50 dark:hover:bg-gray-700/50 transition-colors"
              >
                <PriorityBadge priority={issue.priority} showLabel={false} />
                <span className="flex-1 text-sm text-gray-800 dark:text-gray-200 truncate">{issue.title}</span>
                {issue.status && (
                  <StatusBadge name={issue.status.name} color={issue.status.color} size="sm" />
                )}
              </Link>
            ))}
            {myIssues.length === 0 && (
              <div className="px-5 py-10 text-center text-gray-500 dark:text-gray-400 text-sm">
                No issues assigned to you.
              </div>
            )}
          </div>
        </div>

        {/* Projects */}
        <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700">
          <div className="flex items-center justify-between px-5 py-4 border-b border-gray-200 dark:border-gray-700">
            <h2 className="font-semibold text-gray-900 dark:text-white">Projects</h2>
            <Link to="/projects/new" className="flex items-center gap-1 text-xs text-blue-600 hover:text-blue-700 font-medium">
              <Plus size={14} /> New
            </Link>
          </div>
          <div className="p-3 space-y-2">
            {projects.slice(0, 6).map((p: any) => (
              <Link
                key={p.id}
                to={`/projects/${p.id}/board`}
                className="flex items-center gap-3 p-3 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-700/50 transition-colors group"
              >
                <div
                  className="w-8 h-8 rounded-lg flex items-center justify-center text-white text-xs font-bold flex-shrink-0"
                  style={{ backgroundColor: p.color || '#3B82F6' }}
                >
                  {p.key?.slice(0, 2)}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-sm font-medium text-gray-900 dark:text-white truncate">{p.name}</div>
                  <div className="text-xs text-gray-500">{p.key}</div>
                </div>
                <ArrowRight size={14} className="text-gray-400 opacity-0 group-hover:opacity-100 transition-opacity" />
              </Link>
            ))}
            {projects.length === 0 && (
              <div className="text-center py-8">
                <p className="text-sm text-gray-500 dark:text-gray-400 mb-3">No projects yet</p>
                <Link to="/projects/new" className="text-sm text-blue-600 hover:text-blue-700 font-medium">
                  Create your first project →
                </Link>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}