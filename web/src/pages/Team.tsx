import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../api/client';
import { useAuthStore } from '../store/authStore';
import { usePermissions } from '../hooks/usePermissions';
import { MemberAvatar } from '../components/MemberAvatar';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { toast } from '../components/Toast';
import { SKILL_OPTIONS } from '../components/planner/types';
import { PROJECT_ROLE_LABEL, projectRoleOptions } from '../roles';
import { UserPlus, Shield, Trash2, Crown, Send, Search, X } from 'lucide-react';

function roleBadge(role: string) {
  if (role === 'owner') return <Crown size={13} className="text-amber-500" />;
  if (role === 'manager') return <Shield size={13} className="text-blue-500" />;
  return null;
}

export default function Team() {
  const { id: projectId } = useParams<{ id: string }>();
  const qc = useQueryClient();
  const user = useAuthStore(s => s.user) as any;
  const orgRole = user?.orgRole || 'member';
  // Project managers can manage the team too, not only org owner/admin
  const { canManageProject: canManage } = usePermissions({ projectId });

  const [emailInput, setEmailInput] = useState('');
  const [inviteRole, setInviteRole] = useState('member');
  const [removingUserId, setRemovingUserId] = useState<string | null>(null);
  const [mode, setMode] = useState<'add' | 'invite'>('add');

  // Current project members
  const { data: membersData, isLoading } = useQuery({
    queryKey: ['project-members', projectId],
    queryFn: () => api.get(`/projects/${projectId}/members`).then(r => r.data.data || []),
    enabled: !!projectId
  });
  const members: any[] = membersData || [];
  const memberUserIds = new Set(members.map((m: any) => m.userId || m.user?.id));

  // Org member search
  const { data: orgMembersData } = useQuery({
    queryKey: ['org-members'],
    queryFn: () => api.get('/users').then(r => r.data.data || []),
  });
  const mdIds = new Set((orgMembersData || []).filter((m: any) => m.orgRole === 'owner').map((m: any) => m.id));
  const orgMembers: any[] = (orgMembersData || []).filter((m: any) => !memberUserIds.has(m.id));
  const filteredOrg = emailInput.trim()
    ? orgMembers.filter((m: any) =>
        m.name?.toLowerCase().includes(emailInput.toLowerCase()) ||
        m.email?.toLowerCase().includes(emailInput.toLowerCase()))
    : orgMembers;

  // Add existing org member to project
  const addMutation = useMutation({
    mutationFn: ({ email, role }: { email: string; role: string }) =>
      api.post(`/projects/${projectId}/members`, { email, role }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['project-members', projectId] });
      setEmailInput('');
      toast('success', 'Member added');
    },
    onError: (err: any) => {
      const msg = err.response?.data?.error?.message || 'Failed to add member';
      // If user not found in org, switch to invite mode
      if (err.response?.status === 404 || msg.toLowerCase().includes('not found')) {
        setMode('invite');
        toast('warning', 'User not in org — switch to "Send Invitation" to invite them');
      } else {
        toast('error', msg);
      }
    }
  });

  // Send org-level invitation
  const inviteMutation = useMutation({
    mutationFn: ({ email, role }: { email: string; role: string }) =>
      api.post('/invitations', { email, role: 'member', projectId, projectRole: role }),
    onSuccess: () => {
      setEmailInput('');
      toast('success', 'Invitation sent! They\'ll receive an email with a link to join.');
    },
    onError: (err: any) => {
      toast('error', err.response?.data?.error?.message || 'Failed to send invitation');
    }
  });

  const updateRoleMutation = useMutation({
    mutationFn: ({ userId, role }: { userId: string; role: string }) =>
      api.put(`/projects/${projectId}/members/${userId}`, { role }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['project-members', projectId] });
      toast('success', 'Role updated');
    },
    onError: () => toast('error', 'Failed to update role')
  });

  // Skills + sprint capacity: used by the AI planner to route work
  const profileMutation = useMutation({
    mutationFn: ({ userId, ...body }: { userId: string; skills?: string[]; capacityPoints?: number }) =>
      api.put(`/projects/${projectId}/members/${userId}/profile`, body),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['project-members', projectId] }),
    onError: (err: any) => toast('error', err.response?.data?.error?.message || 'Failed to update member')
  });

  const removeMutation = useMutation({
    mutationFn: (userId: string) => api.delete(`/projects/${projectId}/members/${userId}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['project-members', projectId] });
      setRemovingUserId(null);
      toast('success', 'Member removed');
    },
    onError: () => toast('error', 'Failed to remove member')
  });

  const handleAction = () => {
    if (!emailInput.trim()) return;
    if (mode === 'invite') {
      inviteMutation.mutate({ email: emailInput.trim(), role: inviteRole });
    } else {
      addMutation.mutate({ email: emailInput.trim(), role: inviteRole });
    }
  };

  return (
    <div className="h-full overflow-y-auto p-6">
      <div className="max-w-3xl mx-auto">
        <div className="flex items-center justify-between mb-6">
          <div>
            <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Team</h1>
            <p className="text-sm text-gray-500 dark:text-gray-400 mt-0.5">
              {members.length} member{members.length !== 1 ? 's' : ''}
            </p>
          </div>
        </div>

        {/* Invite / Add panel — only for managers/admins */}
        {canManage && (
          <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 p-5 mb-6">
            {/* Mode tabs */}
            <div className="flex gap-1 mb-4 bg-gray-100 dark:bg-gray-700 rounded-lg p-1 w-fit">
              <button
                onClick={() => setMode('add')}
                className={`px-3 py-1.5 text-sm font-medium rounded-md transition-colors ${
                  mode === 'add'
                    ? 'bg-white dark:bg-gray-600 text-gray-900 dark:text-white shadow-sm'
                    : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-300'
                }`}
              >
                Add from org
              </button>
              <button
                onClick={() => setMode('invite')}
                className={`px-3 py-1.5 text-sm font-medium rounded-md transition-colors ${
                  mode === 'invite'
                    ? 'bg-white dark:bg-gray-600 text-gray-900 dark:text-white shadow-sm'
                    : 'text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-300'
                }`}
              >
                Send invitation
              </button>
            </div>

            <h2 className="text-sm font-semibold text-gray-900 dark:text-white mb-3 flex items-center gap-2">
              {mode === 'add' ? <><UserPlus size={15} /> Add existing org member</> : <><Send size={15} /> Invite by email</>}
            </h2>

            <div className="flex gap-2">
              <div className="flex-1 relative">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
                <input
                  type={mode === 'invite' ? 'email' : 'text'}
                  value={emailInput}
                  onChange={e => setEmailInput(e.target.value)}
                  onKeyDown={e => e.key === 'Enter' && handleAction()}
                  placeholder={mode === 'add' ? 'Search by name or email…' : 'Email address'}
                  className="w-full pl-8 pr-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg text-sm bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-blue-500 focus:border-transparent"
                />
                {emailInput && (
                  <button onClick={() => setEmailInput('')} className="absolute right-2 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600">
                    <X size={13} />
                  </button>
                )}
              </div>
              <select
                value={inviteRole}
                onChange={e => setInviteRole(e.target.value)}
                className="px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg text-sm bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-blue-500"
              >
                {projectRoleOptions().map(r => <option key={r} value={r}>{PROJECT_ROLE_LABEL[r]}</option>)}
              </select>
              <button
                onClick={handleAction}
                disabled={!emailInput.trim() || addMutation.isPending || inviteMutation.isPending}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium rounded-lg transition-colors disabled:opacity-50 flex items-center gap-1.5"
              >
                {mode === 'add' ? <UserPlus size={14} /> : <Send size={14} />}
                {addMutation.isPending || inviteMutation.isPending
                  ? (mode === 'add' ? 'Adding…' : 'Sending…')
                  : (mode === 'add' ? 'Add' : 'Send invite')}
              </button>
            </div>

            {/* Org member suggestions when in add mode */}
            {mode === 'add' && emailInput.trim() && filteredOrg.length > 0 && (
              <div className="mt-2 border border-gray-200 dark:border-gray-600 rounded-lg overflow-hidden divide-y divide-gray-100 dark:divide-gray-700 max-h-48 overflow-y-auto">
                {filteredOrg.slice(0, 6).map((m: any) => (
                  <button
                    key={m.id}
                    onClick={() => {
                      setEmailInput(m.email);
                    }}
                    className="w-full flex items-center gap-3 px-3 py-2.5 hover:bg-gray-50 dark:hover:bg-gray-700 text-left"
                  >
                    <MemberAvatar name={m.name} avatarUrl={m.avatarUrl} size="sm" />
                    <div>
                      <p className="text-sm font-medium text-gray-900 dark:text-white">{m.name}</p>
                      <p className="text-xs text-gray-400">{m.email}</p>
                    </div>
                  </button>
                ))}
              </div>
            )}

            {mode === 'add' && (
              <p className="mt-2 text-xs text-gray-400 dark:text-gray-500">
                Can't find the person?{' '}
                <button onClick={() => setMode('invite')} className="text-blue-600 dark:text-blue-400 hover:underline font-medium">
                  Send them an invitation instead
                </button>
              </p>
            )}
          </div>
        )}

        {/* Members list */}
        <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 overflow-hidden">
          {isLoading ? (
            <div className="divide-y divide-gray-100 dark:divide-gray-700">
              {[...Array(3)].map((_, i) => (
                <div key={i} className="flex items-center gap-3 p-4 animate-pulse">
                  <div className="w-10 h-10 bg-gray-200 dark:bg-gray-700 rounded-full" />
                  <div className="flex-1 space-y-2">
                    <div className="h-3.5 bg-gray-200 dark:bg-gray-700 rounded w-32" />
                    <div className="h-3 bg-gray-100 dark:bg-gray-700/50 rounded w-48" />
                  </div>
                </div>
              ))}
            </div>
          ) : members.length === 0 ? (
            <div className="p-12 text-center">
              <UserPlus size={32} className="text-gray-300 dark:text-gray-600 mx-auto mb-3" />
              <p className="text-gray-400 dark:text-gray-500">No members yet. Add your first team member!</p>
            </div>
          ) : (
            <div className="divide-y divide-gray-100 dark:divide-gray-700">
              {members.map((m: any) => {
                const u = m.user || m;
                const userId = m.userId || m.id;
                const role = m.role;
                return (
                  <div key={userId} className="flex items-center gap-4 px-5 py-3.5">
                    <MemberAvatar name={u.name || ''} avatarUrl={u.avatarUrl} size="md" />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="text-sm font-medium text-gray-900 dark:text-white">{u.name}</span>
                        {roleBadge(role)}
                      </div>
                      <p className="text-xs text-gray-400 truncate">{u.email}</p>
                      {role !== 'viewer' && (
                        <div className="flex items-center gap-1 flex-wrap mt-1.5">
                          {SKILL_OPTIONS.map(skill => {
                            const has = (m.skills || []).includes(skill);
                            if (!canManage && !has) return null;
                            return (
                              <button
                                key={skill}
                                type="button"
                                disabled={!canManage || profileMutation.isPending}
                                onClick={() => profileMutation.mutate({
                                  userId,
                                  skills: has ? m.skills.filter((s: string) => s !== skill) : [...(m.skills || []), skill]
                                })}
                                aria-pressed={has}
                                className={`px-1.5 py-0.5 rounded-full text-[10px] font-medium border transition-colors ${
                                  has
                                    ? 'bg-blue-50 dark:bg-blue-900/30 border-blue-200 dark:border-blue-700 text-blue-700 dark:text-blue-300'
                                    : 'border-gray-200 dark:border-gray-600 text-gray-400 hover:text-gray-600 dark:hover:text-gray-200'
                                } ${canManage ? '' : 'cursor-default'}`}
                              >
                                {skill}
                              </button>
                            );
                          })}
                          {canManage && (m.skills || []).length === 0 && (
                            <span className="text-[10px] text-gray-400">Tag skills so the AI planner can assign work</span>
                          )}
                        </div>
                      )}
                    </div>
                    {role !== 'viewer' && (
                      <label className="flex flex-col items-end text-[10px] text-gray-400" title="Story points this person can take per sprint">
                        Pts/sprint
                        <input
                          type="number"
                          min={0}
                          max={200}
                          defaultValue={m.capacityPoints ?? 20}
                          key={`${userId}-${m.capacityPoints}`}
                          disabled={!canManage}
                          onBlur={e => {
                            const v = Number(e.target.value);
                            if (Number.isInteger(v) && v >= 0 && v <= 200 && v !== m.capacityPoints) {
                              profileMutation.mutate({ userId, capacityPoints: v });
                            }
                          }}
                          className="w-14 text-xs text-right border border-gray-200 dark:border-gray-600 rounded-lg px-1.5 py-1 bg-white dark:bg-gray-700 text-gray-700 dark:text-gray-300 disabled:opacity-60"
                        />
                      </label>
                    )}
                    <div className="flex items-center gap-2">
                      {mdIds.has(userId) ? <span className="text-xs font-medium text-amber-700 dark:text-amber-400 px-2">MD</span> : <select
                        aria-label={`Role of ${u.name}`}
                        value={role}
                        onChange={e => updateRoleMutation.mutate({ userId, role: e.target.value })}
                        disabled={role === 'owner' || !canManage}
                        className="text-xs border border-gray-200 dark:border-gray-600 rounded-lg px-2 py-1 bg-white dark:bg-gray-700 text-gray-700 dark:text-gray-300 disabled:opacity-50 capitalize focus:ring-1 focus:ring-blue-500"
                      >
                        {projectRoleOptions(role).map(r => <option key={r} value={r}>{PROJECT_ROLE_LABEL[r]}</option>)}
                      </select>}
                      {canManage && (
                        <button
                          onClick={() => setRemovingUserId(userId)}
                          disabled={role === 'owner'}
                          className="p-1.5 text-gray-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg transition-colors disabled:opacity-30"
                        >
                          <Trash2 size={14} />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {removingUserId && (
        <ConfirmDialog
          title="Remove Member"
          message="Are you sure you want to remove this member from the project?"
          confirmLabel="Remove"
          danger
          onConfirm={() => removeMutation.mutate(removingUserId)}
          onCancel={() => setRemovingUserId(null)}
        />
      )}
    </div>
  );
}
