import { ReactNode, useEffect } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../api/client';
import { useSocketStore } from '../../store/socketStore';
import { usePermissions } from '../../hooks/usePermissions';
import { LayoutGrid, AlignLeft, BarChart2, Users, Settings, Sparkles, ClipboardCheck, CalendarCheck } from 'lucide-react';

interface ProjectLayoutProps {
  children: ReactNode;
}

export default function ProjectLayout({ children }: ProjectLayoutProps) {
  const { id: projectId } = useParams<{ id: string }>();
  const location = useLocation();
  const joinProject = useSocketStore(s => s.joinProject);
  const leaveProject = useSocketStore(s => s.leaveProject);

  // Join the project's Socket.io room so board/issue/comment events reach this
  // client live; leave it when navigating away or switching projects.
  useEffect(() => {
    if (!projectId) return;
    joinProject(projectId);
    return () => leaveProject(projectId);
  }, [projectId, joinProject, leaveProject]);

  const { data: project } = useQuery({
    queryKey: ['project', projectId],
    queryFn: () => api.get(`/projects/${projectId}`).then(r => r.data.data),
    enabled: !!projectId,
    staleTime: 60_000
  });

  const { canManageProject } = usePermissions({ projectId });

  const navItems = [
    { path: `/projects/${projectId}/daily`, label: 'Daily', icon: CalendarCheck },
    { path: `/projects/${projectId}/board`, label: 'Board', icon: LayoutGrid },
    { path: `/projects/${projectId}/backlog`, label: 'Backlog', icon: AlignLeft },
    { path: `/projects/${projectId}/test-cases`, label: 'Test Cases', icon: ClipboardCheck },
    // Planning drafts are manager-only, so only managers see the entry
    ...(canManageProject ? [{ path: `/projects/${projectId}/planner`, label: 'AI Planner', icon: Sparkles }] : []),
    { path: `/projects/${projectId}/reports`, label: 'Reports', icon: BarChart2 },
    { path: `/projects/${projectId}/team`, label: 'Team', icon: Users },
    { path: `/projects/${projectId}/settings`, label: 'Settings', icon: Settings },
  ];

  return (
    <div className="h-full flex flex-col overflow-hidden">
      {/* Project header + sub-nav */}
      <div className="bg-white dark:bg-gray-800 border-b border-gray-200 dark:border-gray-700 flex-shrink-0">
        {project && (
          <div className="px-6 pt-3 pb-0 flex items-center gap-3">
            <div
              className="w-7 h-7 rounded-lg flex items-center justify-center text-white text-xs font-bold flex-shrink-0"
              style={{ backgroundColor: project.color || '#3B82F6' }}
            >
              {project.key?.slice(0, 2)}
            </div>
            <div>
              <h1 className="text-sm font-semibold text-gray-900 dark:text-white">{project.name}</h1>
              <p className="text-xs text-gray-400">{project.key} · {project.template}</p>
            </div>
          </div>
        )}
        <div className="flex items-center gap-0.5 px-6 mt-1">
          {navItems.map(({ path, label, icon: Icon }) => {
            const isActive = location.pathname === path;
            return (
              <Link
                key={path}
                to={path}
                className={`flex items-center gap-1.5 px-3 py-2.5 text-sm font-medium border-b-2 transition-colors ${
                  isActive
                    ? 'border-blue-600 text-blue-600 dark:text-blue-400'
                    : 'border-transparent text-gray-500 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'
                }`}
              >
                <Icon size={14} />
                {label}
              </Link>
            );
          })}
        </div>
      </div>
      <div className="flex-1 overflow-hidden">
        {children}
      </div>
    </div>
  );
}
