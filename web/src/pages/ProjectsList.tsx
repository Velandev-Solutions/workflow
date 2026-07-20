import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { api } from '../api/client';
import { Plus, FolderKanban, Users } from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';

export default function ProjectsList() {
  const { data, isLoading } = useQuery({
    queryKey: ['projects'],
    queryFn: () => api.get('/projects').then(r => r.data.data || [])
  });
  const projects: any[] = data || [];

  return (
    <div className="p-6 max-w-7xl mx-auto">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Projects</h1>
          <p className="text-gray-500 dark:text-gray-400 mt-1">
            {projects.length} project{projects.length !== 1 ? 's' : ''}
          </p>
        </div>
        <Link
          to="/projects/new"
          className="flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-sm font-medium transition-colors"
        >
          <Plus size={16} /> New Project
        </Link>
      </div>

      {isLoading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {[...Array(3)].map((_, i) => (
            <div key={i} className="h-40 bg-gray-100 dark:bg-gray-800 rounded-xl animate-pulse" />
          ))}
        </div>
      ) : projects.length === 0 ? (
        <div className="text-center py-20">
          <FolderKanban size={48} className="mx-auto text-gray-300 dark:text-gray-600 mb-4" />
          <h3 className="text-lg font-medium text-gray-900 dark:text-white mb-2">No projects yet</h3>
          <p className="text-gray-500 dark:text-gray-400 mb-6">
            Create your first project to start tracking work.
          </p>
          <Link
            to="/projects/new"
            className="inline-flex items-center gap-2 px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-medium"
          >
            <Plus size={16} /> Create Project
          </Link>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {projects.map((p: any) => (
            <div
              key={p.id}
              className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 hover:border-blue-300 dark:hover:border-blue-600 hover:shadow-md transition-all group"
            >
              <div className="p-5">
                <div className="flex items-start justify-between mb-3">
                  <div
                    className="w-10 h-10 rounded-lg flex items-center justify-center text-white font-bold text-sm"
                    style={{ backgroundColor: p.color || '#3B82F6' }}
                  >
                    {p.key?.slice(0, 2)}
                  </div>
                  <span className={`text-xs px-2 py-1 rounded-full font-medium ${
                    p.status === 'active'
                      ? 'bg-green-100 dark:bg-green-900/30 text-green-700 dark:text-green-400'
                      : 'bg-gray-100 dark:bg-gray-700 text-gray-600'
                  }`}>
                    {p.status}
                  </span>
                </div>
                <h3 className="font-semibold text-gray-900 dark:text-white mb-1">{p.name}</h3>
                <p className="text-xs text-gray-500 dark:text-gray-400 mb-4 line-clamp-2">
                  {p.description || 'No description'}
                </p>
                <div className="flex items-center justify-between">
                  <span className="text-xs text-gray-400 flex items-center gap-1">
                    <Users size={12} />{p.members?.length || 0} members
                  </span>
                  <span className="text-xs text-gray-400">
                    {formatDistanceToNow(new Date(p.createdAt), { addSuffix: true })}
                  </span>
                </div>
              </div>
              <div className="border-t border-gray-100 dark:border-gray-700 px-5 py-3 flex gap-3">
                <Link
                  to={`/projects/${p.id}/board`}
                  className="flex-1 text-center text-xs font-medium text-blue-600 hover:text-blue-700 dark:text-blue-400 py-1"
                >
                  Board
                </Link>
                <Link
                  to={`/projects/${p.id}/backlog`}
                  className="flex-1 text-center text-xs font-medium text-gray-600 hover:text-gray-900 dark:text-gray-400 py-1"
                >
                  Backlog
                </Link>
                <Link
                  to={`/projects/${p.id}/reports`}
                  className="flex-1 text-center text-xs font-medium text-gray-600 hover:text-gray-900 dark:text-gray-400 py-1"
                >
                  Reports
                </Link>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}