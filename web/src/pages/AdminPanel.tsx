import { useState, useRef } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../api/client';
import { useAuthStore } from '../store/authStore';
import { usePermissions } from '../hooks/usePermissions';
import { Navigate } from 'react-router-dom';
import { MemberAvatar } from '../components/MemberAvatar';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { toast } from '../components/Toast';
import { formatDistanceToNow } from 'date-fns';
import {
  Shield, Users, FolderKanban, Activity, Crown,
  UserCheck, UserX, ChevronDown, AlertTriangle, RefreshCw,
  UserPlus, X, Copy, KeyRound, Check
} from 'lucide-react';

const ROLE_OPTIONS = ['owner', 'admin', 'member'];

const ROLE_BADGES: Record<string, string> = {
  owner: 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400',
  admin: 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400',
  member: 'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-300'
};

export default function AdminPanel() {
  const { canAccessAdmin } = usePermissions();
  const currentUser = useAuthStore(state => state.user) as any;
  const qc = useQueryClient();
  const [activeTab, setActiveTab] = useState<'users' | 'projects' | 'audit'>('users');
  const [deactivatingId, setDeactivatingId] = useState<string | null>(null);
  const [activatingId, setActivatingId] = useState<string | null>(null);
  const [showAddUser, setShowAddUser] = useState(false);
  const [newName, setNewName] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [newRole, setNewRole] = useState('member');
  const [sendInvite, setSendInvite] = useState(true);
  const [addUserError, setAddUserError] = useState('');
  const [createdCreds, setCreatedCreds] = useState<{ name: string; email: string; tempPassword: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const tempPasswordRef = useRef<HTMLElement>(null);

  // Guard — non-admins redirected at route level, but belt-and-suspenders here
  if (currentUser && !canAccessAdmin) {
    return <Navigate to="/" replace />;
  }

  // Org stats
  const { data: statsData, isLoading: statsLoading, refetch: refetchStats } = useQuery({
    queryKey: ['org-stats'],
    queryFn: () => api.get('/users/admin/stats').then(r => r.data.data)
  });

  // All users
  const { data: usersData, isLoading: usersLoading, refetch: refetchUsers } = useQuery({
    queryKey: ['admin-users'],
    queryFn: () => api.get('/users').then(r => r.data.data || [])
  });

  // Projects
  const { data: projectsData, isLoading: projectsLoading } = useQuery({
    queryKey: ['admin-projects'],
    queryFn: () => api.get('/projects').then(r => r.data.data || []),
    enabled: activeTab === 'projects'
  });

  const stats = statsData || {};
  const users: any[] = usersData || [];
  const projects: any[] = projectsData || [];

  // Role change
  const roleMutation = useMutation({
    mutationFn: ({ userId, role }: { userId: string; role: string }) =>
      api.put(`/users/${userId}/role`, { role }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin-users'] });
      toast('success', 'Role updated successfully');
    },
    onError: (err: any) => toast('error', err.response?.data?.error?.message || 'Failed to update role')
  });

  // Deactivate
  const deactivateMutation = useMutation({
    mutationFn: (userId: string) => api.put(`/users/${userId}/active`, { isActive: false }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin-users'] });
      qc.invalidateQueries({ queryKey: ['org-stats'] });
      setDeactivatingId(null);
      toast('success', 'User deactivated');
    },
    onError: (err: any) => toast('error', err.response?.data?.error?.message || 'Failed to deactivate')
  });

  // Activate
  const activateMutation = useMutation({
    mutationFn: (userId: string) => api.put(`/users/${userId}/active`, { isActive: true }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['admin-users'] });
      qc.invalidateQueries({ queryKey: ['org-stats'] });
      setActivatingId(null);
      toast('success', 'User activated');
    },
    onError: () => toast('error', 'Failed to activate user')
  });

  // Add user
  const addUserMutation = useMutation({
    mutationFn: (data: { name: string; email: string; role: string; sendInvite: boolean }) =>
      api.post('/users', data).then(r => r.data.data),
    onSuccess: (data: any) => {
      qc.invalidateQueries({ queryKey: ['admin-users'] });
      qc.invalidateQueries({ queryKey: ['org-stats'] });
      setShowAddUser(false);
      setNewName(''); setNewEmail(''); setNewRole('member'); setSendInvite(true); setAddUserError('');
      if (data.tempPassword) {
        // Only path this password is ever shown — surface it for the admin to hand off
        setCreatedCreds({ name: data.name, email: data.email, tempPassword: data.tempPassword });
      } else {
        toast('success', `Invitation email sent to ${data.email}`);
      }
    },
    onError: (err: any) => setAddUserError(err.response?.data?.error?.message || 'Failed to create user')
  });

  const handleAddUser = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim() || !newEmail.trim()) return;
    setAddUserError('');
    addUserMutation.mutate({ name: newName.trim(), email: newEmail.trim(), role: newRole, sendInvite });
  };

  const copyTempPassword = async () => {
    if (!createdCreds) return;
    try {
      await navigator.clipboard.writeText(createdCreds.tempPassword);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard API can be blocked (permissions/insecure context) — select the
      // text instead so the admin can still copy it with Ctrl+C.
      const el = tempPasswordRef.current;
      if (el) {
        const range = document.createRange();
        range.selectNodeContents(el);
        const selection = window.getSelection();
        selection?.removeAllRanges();
        selection?.addRange(range);
      }
      toast('warning', 'Clipboard access blocked — password selected, press Ctrl+C to copy');
    }
  };

  const statCards = [
    { label: 'Total Members', value: stats.totalUsers ?? '—', icon: Users, color: 'text-blue-600 bg-blue-50 dark:bg-blue-900/20' },
    { label: 'Active Members', value: stats.activeUsers ?? '—', icon: UserCheck, color: 'text-green-600 bg-green-50 dark:bg-green-900/20' },
    { label: 'Total Projects', value: stats.totalProjects ?? '—', icon: FolderKanban, color: 'text-purple-600 bg-purple-50 dark:bg-purple-900/20' },
    { label: 'Total Issues', value: stats.totalIssues ?? '—', icon: Activity, color: 'text-amber-600 bg-amber-50 dark:bg-amber-900/20' }
  ];

  const tabs = [
    { id: 'users', label: 'Users', icon: Users },
    { id: 'projects', label: 'Projects', icon: FolderKanban }
  ] as const;

  return (
    <div className="h-full overflow-y-auto p-6">
      <div className="max-w-6xl mx-auto">

        {/* Header */}
        <div className="flex items-center justify-between mb-6">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-gradient-to-br from-amber-400 to-orange-500 rounded-xl flex items-center justify-center shadow-md">
              <Shield size={20} className="text-white" />
            </div>
            <div>
              <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Admin Panel</h1>
              <p className="text-sm text-gray-500 dark:text-gray-400">
                Organization management — logged in as <span className="font-medium">{currentUser?.name}</span>
                <span className={`ml-2 text-xs px-1.5 py-0.5 rounded-full font-medium inline-flex items-center gap-1 ${ROLE_BADGES[currentUser?.orgRole]}`}>
                  <Crown size={9} /> {currentUser?.orgRole}
                </span>
              </p>
            </div>
          </div>
          <button
            onClick={() => { refetchStats(); refetchUsers(); }}
            className="flex items-center gap-2 px-3 py-2 text-sm text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg transition-colors"
          >
            <RefreshCw size={14} /> Refresh
          </button>
        </div>

        {/* Stat Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
          {statCards.map(({ label, value, icon: Icon, color }) => (
            <div key={label} className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 p-4">
              {statsLoading ? (
                <div className="animate-pulse h-12" />
              ) : (
                <>
                  <div className={`w-9 h-9 rounded-lg ${color} flex items-center justify-center mb-3`}>
                    <Icon size={17} />
                  </div>
                  <div className="text-2xl font-bold text-gray-900 dark:text-white">{value}</div>
                  <div className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">{label}</div>
                </>
              )}
            </div>
          ))}
        </div>

        {/* Tabs */}
        <div className="flex gap-0.5 border-b border-gray-200 dark:border-gray-700 mb-5">
          {tabs.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              onClick={() => setActiveTab(id)}
              className={`flex items-center gap-2 px-5 py-2.5 text-sm font-medium border-b-2 transition-colors ${
                activeTab === id
                  ? 'border-blue-600 text-blue-600 dark:text-blue-400'
                  : 'border-transparent text-gray-500 hover:text-gray-900 dark:hover:text-white'
              }`}
            >
              <Icon size={14} /> {label}
            </button>
          ))}
        </div>

        {/* ─── Users Tab ─── */}
        {activeTab === 'users' && (
          <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 overflow-hidden">
            <div className="px-5 py-3 border-b border-gray-200 dark:border-gray-700 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <h2 className="font-semibold text-gray-900 dark:text-white text-sm">Organisation Members</h2>
                <span className="text-xs text-gray-400">{users.length} total</span>
              </div>
              <button
                onClick={() => setShowAddUser(true)}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-medium rounded-lg transition-colors"
              >
                <UserPlus size={14} /> Add User
              </button>
            </div>

            {usersLoading ? (
              <div className="divide-y divide-gray-100 dark:divide-gray-700">
                {[...Array(4)].map((_, i) => (
                  <div key={i} className="flex items-center gap-4 p-4 animate-pulse">
                    <div className="w-10 h-10 bg-gray-200 dark:bg-gray-700 rounded-full" />
                    <div className="flex-1 space-y-2">
                      <div className="h-3.5 bg-gray-200 dark:bg-gray-700 rounded w-32" />
                      <div className="h-3 bg-gray-100 dark:bg-gray-700/50 rounded w-48" />
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="divide-y divide-gray-100 dark:divide-gray-700">
                {users.map((u: any) => {
                  const isSelf = u.id === currentUser?.id;
                  const isOwnerSelf = u.orgRole === 'owner' && isSelf;
                  return (
                    <div key={u.id} className={`flex items-center gap-4 px-5 py-3.5 group ${!u.isActive ? 'opacity-60' : ''}`}>
                      <MemberAvatar name={u.name} avatarUrl={u.avatarUrl} size="md" />

                      {/* Info */}
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-medium text-gray-900 dark:text-white">
                            {u.name}
                            {isSelf && <span className="text-gray-400 text-xs ml-1">(you)</span>}
                          </span>
                          {/* Active / Inactive badge */}
                          <span className={`text-xs px-1.5 py-0.5 rounded-full font-medium ${
                            u.isActive
                              ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400'
                              : 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400'
                          }`}>
                            {u.isActive ? 'Active' : 'Inactive'}
                          </span>
                        </div>
                        <p className="text-xs text-gray-400 truncate">{u.email}</p>
                        {u.lastLoginAt && (
                          <p className="text-xs text-gray-400 mt-0.5">
                            Last login {formatDistanceToNow(new Date(u.lastLoginAt), { addSuffix: true })}
                          </p>
                        )}
                      </div>

                      {/* Role selector */}
                      <div className="flex items-center gap-2">
                        <div className="relative">
                          <select
                            value={u.orgRole}
                            disabled={isOwnerSelf || roleMutation.isPending}
                            onChange={e => roleMutation.mutate({ userId: u.id, role: e.target.value })}
                            className={`text-xs border rounded-lg pl-2 pr-6 py-1.5 appearance-none font-medium focus:ring-2 focus:ring-blue-500 disabled:cursor-not-allowed ${ROLE_BADGES[u.orgRole]} border-transparent`}
                          >
                            {ROLE_OPTIONS.map(r => (
                              <option key={r} value={r} className="bg-white dark:bg-gray-800 text-gray-900 dark:text-white capitalize">{r.charAt(0).toUpperCase() + r.slice(1)}</option>
                            ))}
                          </select>
                          <ChevronDown size={11} className="absolute right-1.5 top-1/2 -translate-y-1/2 pointer-events-none opacity-60" />
                        </div>

                        {/* Activate / Deactivate */}
                        {!isSelf && (
                          u.isActive ? (
                            <button
                              onClick={() => setDeactivatingId(u.id)}
                              title="Deactivate user"
                              className="p-1.5 text-gray-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg transition-colors opacity-0 group-hover:opacity-100"
                            >
                              <UserX size={15} />
                            </button>
                          ) : (
                            <button
                              onClick={() => setActivatingId(u.id)}
                              title="Activate user"
                              className="p-1.5 text-gray-400 hover:text-green-500 hover:bg-green-50 dark:hover:bg-green-900/20 rounded-lg transition-colors opacity-0 group-hover:opacity-100"
                            >
                              <UserCheck size={15} />
                            </button>
                          )
                        )}
                      </div>
                    </div>
                  );
                })}

                {users.length === 0 && (
                  <div className="py-14 text-center text-gray-400 text-sm">No users found.</div>
                )}
              </div>
            )}
          </div>
        )}

        {/* ─── Projects Tab ─── */}
        {activeTab === 'projects' && (
          <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 overflow-hidden">
            <div className="px-5 py-3 border-b border-gray-200 dark:border-gray-700 flex items-center justify-between">
              <h2 className="font-semibold text-gray-900 dark:text-white text-sm">All Projects</h2>
              <span className="text-xs text-gray-400">{projects.length} total</span>
            </div>

            {projectsLoading ? (
              <div className="p-4 animate-pulse space-y-3">
                {[...Array(3)].map((_, i) => <div key={i} className="h-12 bg-gray-100 dark:bg-gray-700 rounded-lg" />)}
              </div>
            ) : (
              <div className="divide-y divide-gray-100 dark:divide-gray-700">
                {projects.map((p: any) => (
                  <div key={p.id} className="flex items-center gap-4 px-5 py-3.5">
                    <div className="w-9 h-9 rounded-lg flex items-center justify-center flex-shrink-0" style={{ backgroundColor: p.color || '#3B82F6' }}>
                      <span className="text-white text-xs font-bold">{p.key?.slice(0, 2)}</span>
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-sm font-medium text-gray-900 dark:text-white">{p.name}</div>
                      <div className="text-xs text-gray-400">{p.key} · {p._count?.members || p.members?.length || 0} members · {p._count?.issues || 0} issues</div>
                    </div>
                    <span className={`text-xs px-2 py-0.5 rounded-full font-medium capitalize ${
                      p.status === 'active'
                        ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400'
                        : 'bg-gray-100 text-gray-500 dark:bg-gray-700 dark:text-gray-400'
                    }`}>
                      {p.status}
                    </span>
                  </div>
                ))}

                {projects.length === 0 && (
                  <div className="py-14 text-center text-gray-400 text-sm">No projects found.</div>
                )}
              </div>
            )}
          </div>
        )}

        {/* Permissions legend */}
        <div className="mt-6 bg-amber-50 dark:bg-amber-900/10 border border-amber-200 dark:border-amber-800 rounded-xl p-4">
          <div className="flex items-start gap-3">
            <AlertTriangle size={16} className="text-amber-600 dark:text-amber-400 flex-shrink-0 mt-0.5" />
            <div>
              <h3 className="text-sm font-semibold text-amber-800 dark:text-amber-300 mb-1">Role Permissions Reference</h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs text-amber-700 dark:text-amber-400">
                <div>
                  <span className="font-semibold">Owner</span>
                  <ul className="mt-0.5 space-y-0.5 list-disc list-inside">
                    <li>Full access to everything</li>
                    <li>Change member roles</li>
                    <li>Deactivate members</li>
                    <li>Manage all projects</li>
                  </ul>
                </div>
                <div>
                  <span className="font-semibold">Admin</span>
                  <ul className="mt-0.5 space-y-0.5 list-disc list-inside">
                    <li>All member permissions</li>
                    <li>Change member roles</li>
                    <li>Deactivate members</li>
                    <li>View org stats</li>
                  </ul>
                </div>
                <div>
                  <span className="font-semibold">Member</span>
                  <ul className="mt-0.5 space-y-0.5 list-disc list-inside">
                    <li>Create / edit issues</li>
                    <li>Join projects</li>
                    <li>Comment on issues</li>
                    <li>No admin panel access</li>
                  </ul>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Project-level roles */}
        <div className="mt-3 bg-gray-50 dark:bg-gray-800/50 border border-gray-200 dark:border-gray-700 rounded-xl p-4">
          <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-300 mb-2">Project-Level Roles</h3>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs text-gray-600 dark:text-gray-400">
            {[
              { role: 'owner', perms: ['All permissions', 'Delete project', 'Manage sprints', 'Invite members'] },
              { role: 'manager', perms: ['Create / delete issues', 'Manage statuses', 'Assign issues', 'Manage sprints'] },
              { role: 'member', perms: ['Create / edit issues', 'Comment', 'Log time', 'View reports'] },
              { role: 'viewer', perms: ['Read-only access', 'View board', 'Comment only', 'No issue creation'] }
            ].map(({ role, perms }) => (
              <div key={role}>
                <span className={`inline-block text-xs px-2 py-0.5 rounded-full font-semibold mb-1.5 ${ROLE_BADGES[role] || 'bg-gray-100 text-gray-500'} capitalize`}>
                  {role}
                </span>
                <ul className="space-y-0.5 list-disc list-inside">
                  {perms.map(p => <li key={p}>{p}</li>)}
                </ul>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Add User modal */}
      {showAddUser && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white dark:bg-gray-800 rounded-xl shadow-2xl w-full max-w-md">
            <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200 dark:border-gray-700">
              <h2 className="text-lg font-semibold text-gray-900 dark:text-white">Add User</h2>
              <button
                onClick={() => { setShowAddUser(false); setAddUserError(''); }}
                className="p-1 rounded hover:bg-gray-100 dark:hover:bg-gray-700 text-gray-500"
              >
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleAddUser} className="p-6 space-y-4">
              {addUserError && (
                <div className="p-3 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg text-red-700 dark:text-red-400 text-sm">
                  {addUserError}
                </div>
              )}
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Full Name *</label>
                <input
                  value={newName}
                  onChange={e => setNewName(e.target.value)}
                  required
                  className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-blue-500 focus:border-transparent text-sm"
                  placeholder="Jane Doe"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Email *</label>
                <input
                  type="email"
                  value={newEmail}
                  onChange={e => setNewEmail(e.target.value)}
                  required
                  className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-blue-500 focus:border-transparent text-sm"
                  placeholder="jane@company.com"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Organisation Role</label>
                <select
                  value={newRole}
                  onChange={e => setNewRole(e.target.value)}
                  className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white text-sm capitalize"
                >
                  {ROLE_OPTIONS.map(r => <option key={r} value={r} className="capitalize">{r}</option>)}
                </select>
              </div>

              {/* Send invite toggle */}
              <div className="flex items-start justify-between gap-4 p-3 bg-gray-50 dark:bg-gray-700/50 rounded-lg">
                <div>
                  <p className="text-sm font-medium text-gray-800 dark:text-gray-200">Send invitation email</p>
                  <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                    {sendInvite
                      ? 'They’ll get an email with a link to set their own password.'
                      : 'No email will be sent — you’ll get a one-time temporary password to share yourself.'}
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={sendInvite}
                  onClick={() => setSendInvite(v => !v)}
                  className={`relative inline-flex h-6 w-11 flex-shrink-0 items-center rounded-full transition-colors ${
                    sendInvite ? 'bg-blue-600' : 'bg-gray-300 dark:bg-gray-600'
                  }`}
                >
                  <span
                    className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                      sendInvite ? 'translate-x-6' : 'translate-x-1'
                    }`}
                  />
                </button>
              </div>

              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => { setShowAddUser(false); setAddUserError(''); }}
                  className="px-4 py-2 text-sm text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={addUserMutation.isPending}
                  className="px-4 py-2 text-sm bg-blue-600 hover:bg-blue-700 text-white rounded-lg disabled:opacity-50 font-medium"
                >
                  {addUserMutation.isPending ? 'Creating...' : sendInvite ? 'Send Invitation' : 'Create User'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* One-time temp password reveal */}
      {createdCreds && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
          <div className="bg-white dark:bg-gray-800 rounded-xl shadow-2xl w-full max-w-sm p-6">
            <div className="w-10 h-10 bg-amber-100 dark:bg-amber-900/30 rounded-xl flex items-center justify-center mb-4">
              <KeyRound size={18} className="text-amber-600 dark:text-amber-400" />
            </div>
            <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-1">User created</h3>
            <p className="text-sm text-gray-500 dark:text-gray-400 mb-4">
              Share this temporary password with <strong>{createdCreds.name}</strong> ({createdCreds.email}). It won't be shown again.
            </p>
            <div className="flex items-center gap-2 bg-gray-100 dark:bg-gray-700 rounded-lg px-3 py-2.5 mb-5">
              <code ref={tempPasswordRef} className="flex-1 text-sm font-mono text-gray-900 dark:text-white select-all">{createdCreds.tempPassword}</code>
              <button
                onClick={copyTempPassword}
                title="Copy to clipboard"
                className="p-1.5 text-gray-500 hover:text-blue-600 hover:bg-gray-200 dark:hover:bg-gray-600 rounded-md transition-colors"
              >
                {copied ? <Check size={15} className="text-green-600" /> : <Copy size={15} />}
              </button>
            </div>
            <button
              onClick={() => { setCreatedCreds(null); setCopied(false); }}
              className="w-full px-4 py-2 text-sm bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-medium"
            >
              Done
            </button>
          </div>
        </div>
      )}

      {/* Deactivate confirm */}
      {deactivatingId && (
        <ConfirmDialog
          title="Deactivate User"
          message="This user will be unable to log in. Their data will be preserved. You can reactivate them at any time."
          confirmLabel="Deactivate"
          danger
          onConfirm={() => deactivateMutation.mutate(deactivatingId)}
          onCancel={() => setDeactivatingId(null)}
        />
      )}

      {/* Activate confirm */}
      {activatingId && (
        <ConfirmDialog
          title="Activate User"
          message="This user will regain access to their account."
          confirmLabel="Activate"
          onConfirm={() => activateMutation.mutate(activatingId)}
          onCancel={() => setActivatingId(null)}
        />
      )}
    </div>
  );
}