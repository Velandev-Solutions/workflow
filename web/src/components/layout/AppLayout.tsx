import { useState, useEffect } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  LayoutDashboard, FolderKanban, Bell, Settings, User,
  Sun, Moon, Search, LogOut, ChevronDown, Plus, Menu,
  Shield, Crown, Users, MailWarning, CalendarCheck, CalendarClock, LayoutList, Bot
} from 'lucide-react';
import { toast } from '../Toast';
import { useAuthStore } from '../../store/authStore';
import { useNotificationStore } from '../../store/notificationStore';
import { api } from '../../api/client';
import { useQuery } from '@tanstack/react-query';
import { ORG_ROLE_LABEL, runsProjects } from '../../roles';

interface AppLayoutProps {
  children: React.ReactNode;
}

// Role badge display config
const ORG_ROLE_CONFIG: Record<string, { label: string; color: string; icon: typeof Crown }> = {
  owner: { label: ORG_ROLE_LABEL.owner, color: 'text-amber-500 bg-amber-50 dark:bg-amber-900/20', icon: Crown },
  admin: { label: ORG_ROLE_LABEL.admin, color: 'text-blue-600 bg-blue-50 dark:bg-blue-900/20', icon: Shield },
  manager: { label: 'Project Manager', color: 'text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-900/20', icon: Shield },
  member: { label: ORG_ROLE_LABEL.member, color: 'text-gray-500 bg-gray-100 dark:bg-gray-700', icon: Users }
};

export default function AppLayout({ children }: AppLayoutProps) {
  const [dark, setDark] = useState(() => localStorage.getItem('theme') === 'dark');
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();
  const { user, logout } = useAuthStore();
  const unreadCount = useNotificationStore(state => state.unreadCount);

  const orgRole = (user as any)?.orgRole || 'member';
  const isAdmin = orgRole === 'owner' || orgRole === 'admin';
  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    localStorage.setItem('theme', dark ? 'dark' : 'light');
  }, [dark]);

  // Close user menu on outside click
  useEffect(() => {
    if (!userMenuOpen) return;
    const handler = () => setUserMenuOpen(false);
    window.addEventListener('click', handler, { once: true });
    return () => window.removeEventListener('click', handler);
  }, [userMenuOpen]);

  const { data: projectsData } = useQuery({
    queryKey: ['projects'],
    queryFn: () => api.get('/projects').then(r => r.data.data)
  });

  const projects: any[] = projectsData || [];
  const isManager = runsProjects(orgRole, projects);
  const roleConfig = ORG_ROLE_CONFIG[isManager && !isAdmin ? 'manager' : orgRole] || ORG_ROLE_CONFIG.member;
  const RoleIcon = roleConfig.icon;

  // Keep the bell badge accurate: poll unread count (socket pushes bump it live)
  const setUnreadCount = useNotificationStore(state => state.setUnreadCount);
  const { data: unreadData } = useQuery({
    queryKey: ['unread-count'],
    queryFn: () => api.get('/notifications/unread-count').then(r => r.data.data),
    refetchInterval: 60_000
  });
  useEffect(() => {
    if (unreadData) setUnreadCount(unreadData.count || 0);
  }, [unreadData, setUnreadCount]);

  const navLinks = [
    { to: '/', icon: LayoutDashboard, label: 'Dashboard' },
    { to: '/my-day', icon: CalendarCheck, label: 'My Day' },
    ...(isManager ? [{ to: '/daily-dispatch', icon: LayoutList, label: 'Daily Dispatch' }] : []),
    { to: '/availability', icon: CalendarClock, label: 'Availability' },
    { to: '/projects', icon: FolderKanban, label: 'Projects' },
    ...(isManager ? [{ to: '/ai-connect', icon: Bot, label: 'AI Connect' }] : []),
    { to: '/notifications', icon: Bell, label: 'Notifications', badge: unreadCount },
  ];

  const isActive = (path: string) => {
    if (path === '/') return location.pathname === '/';
    return location.pathname.startsWith(path);
  };

  const handleLogout = async () => {
    await logout();
    navigate('/login');
  };

  const avatarInitial = user?.name?.charAt(0).toUpperCase() || '?';
  const avatarUrl = (user as any)?.avatarUrl;
  const [resendingVerify, setResendingVerify] = useState(false);

  const resendVerification = async () => {
    setResendingVerify(true);
    try {
      await api.post('/auth/resend-verification');
      toast('success', 'Verification email sent — check your inbox');
    } catch {
      toast('error', 'Failed to send verification email');
    } finally {
      setResendingVerify(false);
    }
  };

  return (
    <div className="flex h-screen bg-gray-50 dark:bg-gray-900 overflow-hidden">
      {/* Sidebar */}
      <aside className={`${
        sidebarOpen ? 'w-64' : 'w-0 overflow-hidden'
      } transition-all duration-300 flex flex-col bg-white dark:bg-gray-800 border-r border-gray-200 dark:border-gray-700 flex-shrink-0`}>

        {/* Logo */}
        <div className="flex items-center gap-3 px-5 py-4 border-b border-gray-200 dark:border-gray-700">
          <div className="w-8 h-8 bg-gradient-to-br from-blue-500 to-indigo-600 rounded-lg flex items-center justify-center shadow-sm">
            <span className="text-white font-bold text-sm">FD</span>
          </div>
          <span className="font-bold text-gray-900 dark:text-white text-lg">FlowDesk</span>
        </div>

        {/* Nav Links */}
        <nav className="flex-1 px-3 py-4 space-y-0.5 overflow-y-auto scrollbar-thin">
          {navLinks.map(({ to, icon: Icon, label, badge }: { to: string; icon: typeof Bell; label: string; badge?: number }) => (
            <Link
              key={to}
              to={to}
              className={`flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
                isActive(to)
                  ? 'bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-400'
                  : 'text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700 hover:text-gray-900 dark:hover:text-white'
              }`}
            >
              <Icon size={17} />
              {label}
              {!!badge && (
                <span className="ml-auto bg-red-500 text-white text-xs font-bold px-1.5 py-0.5 rounded-full leading-none">
                  {badge > 99 ? '99+' : badge}
                </span>
              )}
            </Link>
          ))}

          {/* Admin nav item — only for owner/admin */}
          {isAdmin && (
            <Link
              to="/admin"
              className={`flex items-center gap-3 px-3 py-2 rounded-lg text-sm font-medium transition-colors ${
                isActive('/admin')
                  ? 'bg-amber-50 dark:bg-amber-900/20 text-amber-700 dark:text-amber-400'
                  : 'text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700 hover:text-gray-900 dark:hover:text-white'
              }`}
            >
              <Shield size={17} />
              Admin Panel
              <span className="ml-auto text-xs px-1.5 py-0.5 rounded-full bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-400 font-medium">
                {roleConfig.label}
              </span>
            </Link>
          )}

          {/* Projects Section */}
          <div className="pt-4">
            <div className="flex items-center justify-between px-3 mb-2">
              <span className="text-xs font-semibold text-gray-400 dark:text-gray-500 uppercase tracking-wider">Projects</span>
              <Link to="/projects/new" className="p-1 rounded hover:bg-gray-100 dark:hover:bg-gray-700 text-gray-400 hover:text-gray-600 dark:hover:text-gray-300">
                <Plus size={14} />
              </Link>
            </div>
            {projects.length === 0 && (
              <p className="px-3 text-xs text-gray-400 dark:text-gray-500 py-2">No projects yet</p>
            )}
            {projects.slice(0, 8).map((p: any) => (
              <Link
                key={p.id}
                to={`/projects/${p.id}/board`}
                className={`flex items-center gap-2.5 px-3 py-1.5 rounded-lg text-sm transition-colors ${
                  location.pathname.includes(p.id)
                    ? 'bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-400'
                    : 'text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700'
                }`}
              >
                <span className="w-2 h-2 rounded-full flex-shrink-0" style={{ backgroundColor: p.color || '#3B82F6' }} />
                <span className="truncate flex-1">{p.name}</span>
                <span className="text-xs text-gray-400 flex-shrink-0">{p.key}</span>
              </Link>
            ))}
          </div>
        </nav>

        {/* User Menu */}
        <div className="border-t border-gray-200 dark:border-gray-700 p-3">
          <div className="relative">
            <button
              onClick={(e) => { e.stopPropagation(); setUserMenuOpen(!userMenuOpen); }}
              className="flex items-center gap-2 w-full px-2 py-2 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors"
            >
              {/* Avatar */}
              {avatarUrl ? (
                <img src={avatarUrl} alt={user?.name} className="w-7 h-7 rounded-full object-cover flex-shrink-0" />
              ) : (
                <div className="w-7 h-7 bg-gradient-to-br from-blue-500 to-indigo-600 rounded-full flex items-center justify-center flex-shrink-0">
                  <span className="text-white text-xs font-semibold">{avatarInitial}</span>
                </div>
              )}
              <div className="flex-1 text-left min-w-0">
                <div className="text-sm font-medium text-gray-900 dark:text-white truncate">{user?.name}</div>
                {/* Role badge */}
                <div className={`inline-flex items-center gap-1 text-xs font-medium px-1.5 py-0.5 rounded-full mt-0.5 ${roleConfig.color}`}>
                  <RoleIcon size={10} />
                  {roleConfig.label}
                </div>
              </div>
              <ChevronDown size={14} className="text-gray-400 flex-shrink-0" />
            </button>

            {userMenuOpen && (
              <div
                className="absolute bottom-full left-0 right-0 mb-1 bg-white dark:bg-gray-800 border border-gray-200 dark:border-gray-700 rounded-xl shadow-xl py-1 z-50"
                onClick={e => e.stopPropagation()}
              >
                {/* User info header in popup */}
                <div className="px-3 py-2 border-b border-gray-100 dark:border-gray-700">
                  <div className="text-sm font-semibold text-gray-900 dark:text-white">{user?.name}</div>
                  <div className="text-xs text-gray-400">{(user as any)?.email}</div>
                  <div className={`inline-flex items-center gap-1 text-xs font-medium px-1.5 py-0.5 rounded-full mt-1 ${roleConfig.color}`}>
                    <RoleIcon size={10} />
                    {roleConfig.label}
                  </div>
                </div>
                <Link to="/profile" onClick={() => setUserMenuOpen(false)} className="flex items-center gap-2 px-3 py-2 text-sm text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700">
                  <User size={14} /> Profile
                </Link>
                {isAdmin && (
                  <Link to="/admin" onClick={() => setUserMenuOpen(false)} className="flex items-center gap-2 px-3 py-2 text-sm text-amber-700 dark:text-amber-400 hover:bg-amber-50 dark:hover:bg-amber-900/20">
                    <Shield size={14} /> Admin Panel
                  </Link>
                )}
                <hr className="my-1 border-gray-100 dark:border-gray-700" />
                <button onClick={handleLogout} className="flex items-center gap-2 px-3 py-2 text-sm text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 w-full">
                  <LogOut size={14} /> Sign Out
                </button>
              </div>
            )}
          </div>
        </div>
      </aside>

      {/* Main area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* TopBar */}
        <header className="h-14 bg-white dark:bg-gray-800 border-b border-gray-200 dark:border-gray-700 flex items-center gap-3 px-4 flex-shrink-0">
          <button onClick={() => setSidebarOpen(!sidebarOpen)} className="p-1.5 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700 text-gray-500">
            <Menu size={18} />
          </button>
          <Link to="/search" className="flex-1 max-w-md">
            <div className="flex items-center gap-2 px-3 py-1.5 bg-gray-100 dark:bg-gray-700 rounded-lg text-gray-500 dark:text-gray-400 text-sm cursor-pointer hover:bg-gray-200 dark:hover:bg-gray-600 transition-colors">
              <Search size={14} />
              <span>Search issues, projects...</span>
              <span className="ml-auto text-xs bg-gray-200 dark:bg-gray-600 px-1.5 py-0.5 rounded font-mono">⌘K</span>
            </div>
          </Link>
          <div className="ml-auto flex items-center gap-1.5">
            <button onClick={() => setDark(!dark)} className="p-2 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700 text-gray-500 dark:text-gray-400" title={dark ? 'Light mode' : 'Dark mode'}>
              {dark ? <Sun size={17} /> : <Moon size={17} />}
            </button>
            <Link to="/notifications" className="relative p-2 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700 text-gray-500 dark:text-gray-400">
              <Bell size={17} />
              {unreadCount > 0 && (
                <span className="absolute -top-0.5 -right-0.5 w-4 h-4 bg-red-500 rounded-full text-white text-xs flex items-center justify-center leading-none">
                  {unreadCount > 9 ? '9+' : unreadCount}
                </span>
              )}
            </Link>
            <Link to="/profile" className="ml-1">
              {avatarUrl ? (
                <img src={avatarUrl} alt={user?.name} className="w-8 h-8 rounded-full object-cover ring-2 ring-blue-500/30" />
              ) : (
                <div className="w-8 h-8 bg-gradient-to-br from-blue-500 to-indigo-600 rounded-full flex items-center justify-center ring-2 ring-blue-500/30">
                  <span className="text-white text-sm font-semibold">{avatarInitial}</span>
                </div>
              )}
            </Link>
          </div>
        </header>

        {/* Email verification banner */}
        {user && !user.isEmailVerified && (
          <div className="bg-amber-50 dark:bg-amber-900/20 border-b border-amber-200 dark:border-amber-700 px-4 py-2 flex items-center gap-2 text-sm text-amber-800 dark:text-amber-300 flex-shrink-0">
            <MailWarning size={15} className="flex-shrink-0" />
            <span className="flex-1">Please verify your email address to unlock all features.</span>
            <button
              onClick={resendVerification}
              disabled={resendingVerify}
              className="text-xs font-semibold underline underline-offset-2 hover:no-underline disabled:opacity-50"
            >
              {resendingVerify ? 'Sending…' : 'Resend verification'}
            </button>
          </div>
        )}

        {/* Page Content */}
        <main className="flex-1 overflow-y-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
