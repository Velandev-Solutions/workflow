import { useState, useRef, useEffect } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../api/client';
import { usePermissions } from '../hooks/usePermissions';
import { useAuthStore } from '../store/authStore';
import { isOwnTask } from '../roles';
import { apiError } from '../components/planner/types';
import { TaskDetailsPanel } from '../components/TaskDetailsPanel';
import { MemberAvatar } from '../components/MemberAvatar';
import { PriorityBadge } from '../components/PriorityBadge';
import { toast } from '../components/Toast';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { TestCaseCard } from '../components/TestCaseCard';
import { TestCaseData } from '../components/testCaseMeta';
import { TestCaseModal } from '../components/TestCaseModal';
import { ArrowLeft, Edit2, Check, X, Trash2, Plus } from 'lucide-react';

const PRIORITY_OPTIONS = ['critical', 'high', 'medium', 'low', 'none'];
const TYPE_OPTIONS = ['epic', 'story', 'task', 'bug', 'sub_task'];

export default function IssueDetail() {
  const { id: projectId, issueId } = useParams<{ id: string; issueId: string }>();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState<'comments' | 'history' | 'timelogs' | 'tests'>('comments');
  const [editingTest, setEditingTest] = useState<TestCaseData | null>(null);
  const [creatingTest, setCreatingTest] = useState(false);
  const [deletingTest, setDeletingTest] = useState<TestCaseData | null>(null);
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');
  const [editingDesc, setEditingDesc] = useState(false);
  const [descDraft, setDescDraft] = useState('');
  const [newComment, setNewComment] = useState('');
  const [logHours, setLogHours] = useState('');
  const [logDesc, setLogDesc] = useState('');
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const titleInputRef = useRef<HTMLInputElement>(null);
  const { canEdit: isStaff, canDelete, canComment, canManageProject: canManage } = usePermissions({ projectId });
  const me = useAuthStore(s => s.user);

  const issueQ = useQuery({
    queryKey: ['issue', issueId],
    queryFn: () => api.get(`/issues/${issueId}`).then(r => r.data.data),
    enabled: !!issueId
  });

  const statusesQ = useQuery({
    queryKey: ['statuses', projectId],
    queryFn: () => api.get(`/projects/${projectId}/statuses`).then(r => r.data.data || []),
    enabled: !!projectId
  });

  const sprintsQ = useQuery({
    queryKey: ['sprints', projectId],
    queryFn: () => api.get(`/projects/${projectId}/sprints`).then(r => r.data.data || []),
    enabled: !!projectId
  });

  const membersQ = useQuery({
    queryKey: ['project-members', projectId],
    queryFn: () => api.get(`/projects/${projectId}/members`).then(r => r.data.data || []),
    enabled: !!projectId
  });

  const labelsQ = useQuery({
    queryKey: ['labels', projectId],
    queryFn: () => api.get(`/projects/${projectId}/labels`).then(r => r.data.data || []),
    enabled: !!projectId
  });

  const timelogsQ = useQuery({
    queryKey: ['timelogs', issueId],
    queryFn: () => api.get(`/issues/${issueId}/timelogs`).then(r => r.data.data || []),
    enabled: !!issueId && activeTab === 'timelogs'
  });

  const testsQ = useQuery({
    queryKey: ['test-cases', projectId, 'issue', issueId],
    queryFn: () => api.get(`/projects/${projectId}/test-cases`, { params: { issueId } }).then(r => (r.data.data || []) as TestCaseData[]),
    enabled: !!projectId && !!issueId
  });

  const deleteTestMutation = useMutation({
    mutationFn: (id: string) => api.delete(`/test-cases/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['test-cases', projectId] });
      qc.invalidateQueries({ queryKey: ['test-summary', projectId] });
      setDeletingTest(null);
      toast('success', 'Test case deleted');
    },
    onError: () => toast('error', 'Could not delete the test case')
  });

  const issue = issueQ.data;
  // Managers change any task. Employees work on their own, and rewrite only what they raised themselves.
  const canWork = canManage || (isStaff && !!issue && isOwnTask(issue, me?.id));
  const canEdit = canManage || (canWork && issue?.reporterId === me?.id);
  const statuses: any[] = statusesQ.data || [];
  const sprints: any[] = sprintsQ.data || [];
  const members: any[] = membersQ.data || [];
  const labels: any[] = labelsQ.data || [];
  const timelogs: any[] = timelogsQ.data || [];

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ['issue', issueId] });
    qc.invalidateQueries({ queryKey: ['board', projectId] });
  };

  const updateMutation = useMutation({
    mutationFn: (data: any) => api.put(`/issues/${issueId}`, data),
    onSuccess: () => { invalidate(); toast('success', 'Updated'); },
    onError: (e: unknown) => toast('error', apiError(e, 'Update failed'))
  });

  const statusMutation = useMutation({
    mutationFn: (statusId: string) => api.patch(`/issues/${issueId}/status`, { statusId }),
    onSuccess: () => { invalidate(); toast('success', 'Status updated'); },
    onError: (e: unknown) => toast('error', apiError(e, 'Could not change the status'))
  });

  const commentMutation = useMutation({
    mutationFn: (content: string) => api.post(`/issues/${issueId}/comments`, { content }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['issue', issueId] }); setNewComment(''); toast('success', 'Comment added'); },
    onError: () => toast('error', 'Failed to add comment')
  });

  const timelogMutation = useMutation({
    mutationFn: (data: any) => api.post(`/issues/${issueId}/timelogs`, data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['timelogs', issueId] });
      qc.invalidateQueries({ queryKey: ['issue', issueId] });
      setLogHours(''); setLogDesc('');
      toast('success', 'Time logged');
    },
    onError: () => toast('error', 'Failed to log time')
  });

  const deleteMutation = useMutation({
    mutationFn: () => api.delete(`/issues/${issueId}`),
    onSuccess: () => { toast('success', 'Issue deleted'); navigate(`/projects/${projectId}/board`); },
    onError: () => toast('error', 'Delete failed')
  });

  useEffect(() => {
    if (editingTitle && titleInputRef.current) titleInputRef.current.focus();
  }, [editingTitle]);

  if (issueQ.isLoading) {
    return (
      <div className="flex items-center justify-center h-full">
        <div className="w-8 h-8 border-4 border-blue-600 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }
  if (!issue) return <div className="p-8 text-gray-500">Issue not found.</div>;

  const handleSaveTitle = () => {
    if (titleDraft.trim() && titleDraft !== issue.title) updateMutation.mutate({ title: titleDraft.trim() });
    setEditingTitle(false);
  };

  const handleSaveDesc = () => {
    updateMutation.mutate({ description: descDraft });
    setEditingDesc(false);
  };

  const issueLabelIds = (issue.labels || []).map((il: any) => il.labelId);

  return (
    <div className="h-full flex flex-col overflow-hidden">
      {/* Breadcrumb bar */}
      <div className="flex items-center gap-2 px-6 py-2.5 border-b border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-800 flex-shrink-0">
        <Link to={`/projects/${projectId}/board`} className="flex items-center gap-1.5 text-sm text-gray-500 hover:text-gray-900 dark:hover:text-white">
          <ArrowLeft size={14} /> Board
        </Link>
        <span className="text-gray-300 dark:text-gray-600">/</span>
        <span className="text-sm text-gray-600 dark:text-gray-300 font-mono">
          {issue.project?.key}-{issue.issueNumber}
        </span>
        <div className="ml-auto flex items-center gap-2">
          <PriorityBadge priority={issue.priority} showLabel={false} />
          {canDelete && (
            <button
              onClick={() => setShowDeleteConfirm(true)}
              className="p-1.5 text-gray-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-lg transition-colors"
            >
              <Trash2 size={15} />
            </button>
          )}
        </div>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-hidden flex">
        {/* Left pane */}
        <div className="flex-1 overflow-y-auto p-6 min-w-0">
          {/* Title */}
          <div className="mb-5 group">
            {editingTitle ? (
              <div className="flex items-start gap-2">
                <input
                  ref={titleInputRef}
                  value={titleDraft}
                  onChange={e => setTitleDraft(e.target.value)}
                  onKeyDown={e => { if (e.key === 'Enter') handleSaveTitle(); if (e.key === 'Escape') setEditingTitle(false); }}
                  className="flex-1 text-xl font-bold text-gray-900 dark:text-white bg-transparent border-b-2 border-blue-500 focus:outline-none pb-1"
                />
                <button onClick={handleSaveTitle} className="p-1 text-green-600 mt-1"><Check size={16} /></button>
                <button onClick={() => setEditingTitle(false)} className="p-1 text-gray-400 mt-1"><X size={16} /></button>
              </div>
            ) : (
              <div
                className={`flex items-start gap-2 ${canEdit ? 'cursor-pointer' : ''}`}
                onClick={() => { if (canEdit) { setTitleDraft(issue.title); setEditingTitle(true); } }}
              >
                <h1 className="text-xl font-bold text-gray-900 dark:text-white flex-1 hover:bg-gray-50 dark:hover:bg-gray-700/50 rounded px-1 -mx-1 transition-colors">
                  {issue.title}
                </h1>
                {canEdit && <Edit2 size={14} className="text-gray-400 opacity-0 group-hover:opacity-100 mt-1.5 flex-shrink-0" />}
              </div>
            )}
          </div>

          {/* Description */}
          <div className="mb-8">
            <h3 className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-2">Description</h3>
            {editingDesc ? (
              <div>
                <textarea
                  value={descDraft}
                  onChange={e => setDescDraft(e.target.value)}
                  rows={7}
                  className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white text-sm focus:ring-2 focus:ring-blue-500 focus:border-transparent resize-y"
                  placeholder="Add a description..."
                />
                <div className="flex gap-2 mt-2">
                  <button onClick={handleSaveDesc} className="px-3 py-1.5 text-sm bg-blue-600 hover:bg-blue-700 text-white rounded-lg">Save</button>
                  <button onClick={() => setEditingDesc(false)} className="px-3 py-1.5 text-sm text-gray-600 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg">Cancel</button>
                </div>
              </div>
            ) : (
              <div
                onClick={() => { if (canEdit) { setDescDraft(issue.description || ''); setEditingDesc(true); } }}
                className={`min-h-[60px] px-3 py-2 rounded-lg transition-colors text-sm text-gray-700 dark:text-gray-300 whitespace-pre-wrap ${canEdit ? 'hover:bg-gray-50 dark:hover:bg-gray-700/50 cursor-pointer' : ''}`}
              >
                {issue.description || <span className="text-gray-400 italic">{canEdit ? 'Click to add description...' : 'No description.'}</span>}
              </div>
            )}
          </div>

          <TaskDetailsPanel key={issue.id} task={issue} userId={me?.id} canEdit={canEdit} canWork={canWork} canManage={canManage} />

          {/* Tabs */}
          <div className="border-b border-gray-200 dark:border-gray-700 mb-4">
            <div className="flex gap-1">
              {(['comments', 'tests', 'history', 'timelogs'] as const).map(tab => (
                <button
                  key={tab}
                  onClick={() => setActiveTab(tab)}
                  className={`px-3 py-2 text-sm font-medium border-b-2 transition-colors ${
                    activeTab === tab
                      ? 'border-blue-600 text-blue-600 dark:text-blue-400'
                      : 'border-transparent text-gray-500 hover:text-gray-900 dark:hover:text-white'
                  }`}
                >
                  {tab === 'timelogs' ? 'Time Log' : tab === 'tests' ? 'Test Cases' : tab.charAt(0).toUpperCase() + tab.slice(1)}
                  {tab === 'comments' && issue.comments?.length > 0 && (
                    <span className="ml-1.5 text-xs text-gray-400">({issue.comments.length})</span>
                  )}
                  {tab === 'tests' && (testsQ.data?.length ?? 0) > 0 && (
                    <span className="ml-1.5 text-xs text-gray-400">({testsQ.data!.length})</span>
                  )}
                </button>
              ))}
            </div>
          </div>

          {/* Test cases */}
          {activeTab === 'tests' && (
            <div className="space-y-3">
              {isStaff && (
                <button
                  onClick={() => setCreatingTest(true)}
                  className="inline-flex items-center gap-1.5 text-sm font-medium text-blue-600 dark:text-blue-400 hover:underline"
                >
                  <Plus size={14} /> Add test case
                </button>
              )}
              {testsQ.isLoading ? (
                <p className="text-sm text-gray-400">Loading…</p>
              ) : (testsQ.data || []).length === 0 ? (
                <p className="text-sm text-gray-400">No test cases for this issue yet.</p>
              ) : (
                (testsQ.data || []).map(tc => (
                  <TestCaseCard
                    key={tc.id}
                    tc={tc}
                    canRun={isStaff}
                    canEdit={canWork}
                    canDelete={canDelete}
                    onEdit={setEditingTest}
                    onDelete={setDeletingTest}
                  />
                ))
              )}
            </div>
          )}

          {/* Comments */}
          {activeTab === 'comments' && (
            <div className="space-y-4">
              {(issue.comments || []).map((c: any) => (
                <div key={c.id} className="flex gap-3">
                  <MemberAvatar name={c.author?.name || ''} avatarUrl={c.author?.avatarUrl} size="sm" />
                  <div className="flex-1">
                    <div className="flex items-center gap-2 mb-1">
                      <span className="text-sm font-medium text-gray-900 dark:text-white">{c.author?.name}</span>
                      <span className="text-xs text-gray-400">{new Date(c.createdAt).toLocaleString()}</span>
                      {c.isEdited && <span className="text-xs text-gray-400">(edited)</span>}
                    </div>
                    <div className="text-sm text-gray-700 dark:text-gray-300 bg-gray-50 dark:bg-gray-700/50 rounded-lg px-3 py-2 whitespace-pre-wrap">
                      {c.content}
                    </div>
                  </div>
                </div>
              ))}
              {(issue.comments || []).length === 0 && (
                <p className="text-sm text-gray-400 py-4">No comments yet. Be the first!</p>
              )}
              {/* Add comment — members and above */}
              {canComment ? (
              <div className="flex gap-3 mt-4 pt-4 border-t border-gray-100 dark:border-gray-700">
                <MemberAvatar name={me?.name || ''} avatarUrl={me?.avatarUrl ?? undefined} size="sm" />
                <div className="flex-1">
                  <textarea
                    value={newComment}
                    onChange={e => setNewComment(e.target.value)}
                    placeholder="Add a comment..."
                    rows={3}
                    className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-sm text-gray-900 dark:text-white focus:ring-2 focus:ring-blue-500 focus:border-transparent resize-none"
                  />
                  <button
                    onClick={() => newComment.trim() && commentMutation.mutate(newComment)}
                    disabled={!newComment.trim() || commentMutation.isPending}
                    className="mt-2 px-3 py-1.5 text-sm bg-blue-600 hover:bg-blue-700 text-white rounded-lg disabled:opacity-50 transition-colors"
                  >
                    {commentMutation.isPending ? 'Posting...' : 'Comment'}
                  </button>
                </div>
              </div>
              ) : (
                <p className="text-xs text-gray-400 mt-4 pt-4 border-t border-gray-100 dark:border-gray-700">
                  You have view-only access to this project.
                </p>
              )}
            </div>
          )}

          {/* History */}
          {activeTab === 'history' && (
            <div className="space-y-3">
              {(issue.history || []).length === 0 && <p className="text-sm text-gray-400 py-4">No history yet.</p>}
              {(issue.history || []).map((h: any) => (
                <div key={h.id} className="flex items-start gap-3 text-sm">
                  <MemberAvatar name={h.user?.name || ''} size="sm" />
                  <div>
                    <span className="font-medium text-gray-700 dark:text-gray-300">{h.user?.name}</span>
                    <span className="text-gray-500"> changed <strong>{h.action}</strong></span>
                    {h.oldValue && <span className="text-gray-500"> from <s className="text-gray-400">{h.oldValue}</s></span>}
                    {h.newValue && <span className="text-gray-500"> to <strong>{h.newValue}</strong></span>}
                    <span className="text-xs text-gray-400 ml-2">{new Date(h.createdAt).toLocaleString()}</span>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Time logs */}
          {activeTab === 'timelogs' && (
            <div className="space-y-4">
              {issue.loggedHours > 0 && (
                <div className="p-3 bg-blue-50 dark:bg-blue-900/20 rounded-lg">
                  <p className="text-sm text-blue-700 dark:text-blue-300 font-medium">Total logged: {issue.loggedHours}h</p>
                </div>
              )}
              {isStaff && (
              <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 p-4">
                <h4 className="text-sm font-semibold text-gray-700 dark:text-gray-300 mb-3">Log Work</h4>
                <div className="flex gap-3 items-end">
                  <div>
                    <label className="text-xs text-gray-500 mb-1 block">Hours</label>
                    <input
                      type="number" min="0.25" step="0.25" value={logHours} onChange={e => setLogHours(e.target.value)}
                      className="w-24 px-2 py-1.5 text-sm border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-blue-500"
                      placeholder="0.5"
                    />
                  </div>
                  <div className="flex-1">
                    <label className="text-xs text-gray-500 mb-1 block">Description</label>
                    <input
                      type="text" value={logDesc} onChange={e => setLogDesc(e.target.value)}
                      className="w-full px-2 py-1.5 text-sm border border-gray-300 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-blue-500"
                      placeholder="What did you work on?"
                    />
                  </div>
                  <button
                    onClick={() => logHours && timelogMutation.mutate({ hours: logHours, description: logDesc })}
                    disabled={!logHours || timelogMutation.isPending}
                    className="px-3 py-1.5 text-sm bg-blue-600 hover:bg-blue-700 text-white rounded-lg disabled:opacity-50"
                  >
                    Log
                  </button>
                </div>
              </div>
              )}
              {timelogs.map((log: any) => (
                <div key={log.id} className="flex items-center gap-3 p-3 bg-white dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700">
                  <MemberAvatar name={log.user?.name || ''} size="sm" />
                  <div className="flex-1">
                    <span className="text-sm font-medium text-gray-900 dark:text-white">{log.user?.name}</span>
                    {log.description && <span className="text-sm text-gray-500 ml-2">{log.description}</span>}
                  </div>
                  <span className="text-sm font-semibold text-blue-600">{log.hours}h</span>
                  <span className="text-xs text-gray-400">{new Date(log.loggedDate).toLocaleDateString()}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Right sidebar */}
        <div className="w-68 flex-shrink-0 border-l border-gray-200 dark:border-gray-700 overflow-y-auto bg-gray-50 dark:bg-gray-800/50">
          <div className="p-4 space-y-4">
            {/* Status */}
            <div>
              <label className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-1.5 block">Status</label>
              <select
                value={issue.statusId}
                aria-label="Status"
                disabled={!canWork}
                onChange={e => statusMutation.mutate(e.target.value)}
                className="w-full px-2 py-1.5 text-sm border border-gray-200 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-blue-500 disabled:opacity-60 disabled:cursor-not-allowed"
              >
                {statuses.map((s: any) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </div>

            {/* Priority */}
            <div>
              <label className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-1.5 block">Priority</label>
              <select
                value={issue.priority}
                disabled={!canEdit}
                onChange={e => updateMutation.mutate({ priority: e.target.value })}
                className="w-full px-2 py-1.5 text-sm border border-gray-200 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-blue-500 capitalize disabled:opacity-60 disabled:cursor-not-allowed"
              >
                {PRIORITY_OPTIONS.map(p => <option key={p} value={p} className="capitalize">{p}</option>)}
              </select>
            </div>

            {/* Type */}
            <div>
              <label className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-1.5 block">Type</label>
              <select
                value={issue.type}
                disabled={!canEdit}
                onChange={e => updateMutation.mutate({ type: e.target.value })}
                className="w-full px-2 py-1.5 text-sm border border-gray-200 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-blue-500 capitalize disabled:opacity-60 disabled:cursor-not-allowed"
              >
                {TYPE_OPTIONS.map(t => <option key={t} value={t} className="capitalize">{t.replace('_', ' ')}</option>)}
              </select>
            </div>

            {/* Assignee */}
            <div>
              <label className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-1.5 block">Assignee</label>
              <select
                value={issue.assigneeId || ''}
                aria-label="Assignee"
                disabled={!canManage}
                onChange={e => updateMutation.mutate({ assigneeId: e.target.value || null })}
                className="w-full px-2 py-1.5 text-sm border border-gray-200 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-blue-500 disabled:opacity-60 disabled:cursor-not-allowed"
              >
                <option value="">Unassigned</option>
                {members.filter((m: any) => m.role !== 'viewer' || m.userId === issue.assigneeId).map((m: any) => (
                  <option key={m.userId || m.user?.id} value={m.userId || m.user?.id}>
                    {m.user?.name || m.name}
                  </option>
                ))}
              </select>
            </div>

            {/* Sprint */}
            <div>
              <label className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-1.5 block">Sprint</label>
              <select
                value={issue.sprintId || ''}
                disabled={!canManage}
                onChange={e => api.put(`/issues/${issueId}/sprint`, { sprintId: e.target.value || null })
                  .then(() => { qc.invalidateQueries({ queryKey: ['issue', issueId] }); toast('success', 'Sprint updated'); })}
                className="w-full px-2 py-1.5 text-sm border border-gray-200 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-blue-500 disabled:opacity-60 disabled:cursor-not-allowed"
              >
                <option value="">No Sprint</option>
                {sprints.map((s: any) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </div>

            {/* Story Points */}
            <div>
              <label className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-1.5 block">Story Points</label>
              <input
                type="number" min="0" value={issue.storyPoints ?? ''}
                disabled={!canEdit}
                onChange={e => updateMutation.mutate({ storyPoints: e.target.value ? parseInt(e.target.value) : null })}
                className="w-full px-2 py-1.5 text-sm border border-gray-200 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-blue-500 disabled:opacity-60 disabled:cursor-not-allowed"
                placeholder="—"
              />
            </div>

            {/* Due Date */}
            <div>
              <label className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-1.5 block">Due Date</label>
              <input
                type="date"
                value={issue.dueDate ? new Date(issue.dueDate).toISOString().split('T')[0] : ''}
                disabled={!canEdit}
                onChange={e => updateMutation.mutate({ dueDate: e.target.value ? new Date(e.target.value).toISOString() : null })}
                className="w-full px-2 py-1.5 text-sm border border-gray-200 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-blue-500 disabled:opacity-60 disabled:cursor-not-allowed"
              />
            </div>

            {/* Labels */}
            <div>
              <label className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-1.5 block">Labels</label>
              <div className="flex flex-wrap gap-1 mb-2">
                {(issue.labels || []).map((il: any) => (
                  <span
                    key={il.labelId}
                    className="inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-full cursor-default"
                    style={{ backgroundColor: il.label?.color + '25', color: il.label?.color, border: `1px solid ${il.label?.color}50` }}
                  >
                    {il.label?.name}
                    {canWork && (
                      <button
                        onClick={() => api.delete(`/issues/${issueId}/labels/${il.labelId}`)
                          .then(() => qc.invalidateQueries({ queryKey: ['issue', issueId] }))}
                        className="hover:opacity-60"
                      >
                        <X size={9} />
                      </button>
                    )}
                  </span>
                ))}
              </div>
              <select
                disabled={!canWork}
                onChange={e => {
                  if (!e.target.value) return;
                  api.post(`/issues/${issueId}/labels`, { labelId: e.target.value })
                    .then(() => qc.invalidateQueries({ queryKey: ['issue', issueId] }));
                  e.target.value = '';
                }}
                className="w-full px-2 py-1.5 text-sm border border-gray-200 dark:border-gray-600 rounded-lg bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-blue-500 disabled:opacity-60 disabled:cursor-not-allowed"
              >
                <option value="">Add label...</option>
                {labels.filter((l: any) => !issueLabelIds.includes(l.id)).map((l: any) => (
                  <option key={l.id} value={l.id}>{l.name}</option>
                ))}
              </select>
            </div>

            {/* Reporter */}
            <div className="pt-3 border-t border-gray-200 dark:border-gray-700">
              <label className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-1.5 block">Reporter</label>
              <div className="flex items-center gap-2">
                <MemberAvatar name={issue.reporter?.name || ''} avatarUrl={issue.reporter?.avatarUrl} size="sm" />
                <span className="text-sm text-gray-700 dark:text-gray-300">{issue.reporter?.name}</span>
              </div>
            </div>

            {/* Meta */}
            <div className="text-xs text-gray-400 space-y-1 pt-2 border-t border-gray-200 dark:border-gray-700">
              <p>Created: {new Date(issue.createdAt).toLocaleDateString()}</p>
              <p>Updated: {new Date(issue.updatedAt).toLocaleDateString()}</p>
              {issue.loggedHours > 0 && <p>Time logged: {issue.loggedHours}h</p>}
            </div>
          </div>
        </div>
      </div>

      {showDeleteConfirm && (
        <ConfirmDialog
          title="Delete Issue"
          message={`Delete "${issue.title}"? This cannot be undone.`}
          confirmLabel="Delete"
          danger
          onConfirm={() => deleteMutation.mutate()}
          onCancel={() => setShowDeleteConfirm(false)}
        />
      )}

      {(creatingTest || editingTest) && projectId && (
        <TestCaseModal
          projectId={projectId}
          testCase={editingTest}
          issueId={issueId}
          issues={[{ id: issue.id, issueNumber: issue.issueNumber, title: issue.title }]}
          onClose={() => { setCreatingTest(false); setEditingTest(null); }}
        />
      )}

      {deletingTest && (
        <ConfirmDialog
          title="Delete test case"
          message={`Delete "${deletingTest.title}" and its run history? This cannot be undone.`}
          confirmLabel="Delete"
          danger
          onConfirm={() => deleteTestMutation.mutate(deletingTest.id)}
          onCancel={() => setDeletingTest(null)}
        />
      )}
    </div>
  );
}