import { useState, useCallback } from 'react';
import { useParams } from 'react-router-dom';
import { DragDropContext, DropResult } from '@hello-pangea/dnd';
import { KanbanColumn } from '../components/KanbanColumn';
import { IssueModal } from '../components/IssueModal';
import { MemberAvatar } from '../components/MemberAvatar';
import { api } from '../api/client';
import { usePermissions } from '../hooks/usePermissions';
import { useAuthStore } from '../store/authStore';
import { isOwnTask } from '../roles';
import { apiError } from '../components/planner/types';
import { useQuery, useQueryClient, useMutation } from '@tanstack/react-query';
import { Plus, X } from 'lucide-react';
import { toast } from '../components/Toast';

const PRIORITY_OPTIONS = ['critical', 'high', 'medium', 'low', 'none'];
const TYPE_OPTIONS = ['epic', 'story', 'task', 'bug', 'sub_task'];

export default function KanbanBoard() {
  const { id: projectId } = useParams<{ id: string }>();
  const qc = useQueryClient();
  const [showIssueModal, setShowIssueModal] = useState(false);
  const [filterAssignee, setFilterAssignee] = useState('');
  const [filterPriority, setFilterPriority] = useState('');
  const [filterType, setFilterType] = useState('');
  const [selectedSprintId, setSelectedSprintId] = useState('active');
  const { canCreate, canEdit, canManageProject } = usePermissions({ projectId });
  const me = useAuthStore(s => s.user);

  const buildQuery = () => {
    const params = new URLSearchParams();
    params.set('sprintId', selectedSprintId);
    if (filterAssignee) params.set('assigneeId', filterAssignee);
    if (filterPriority) params.set('priority', filterPriority);
    if (filterType) params.set('type', filterType);
    return params.toString();
  };

  const boardQueryKey = ['board', projectId, selectedSprintId, filterAssignee, filterPriority, filterType];

  const { data: boardData, isLoading } = useQuery({
    queryKey: boardQueryKey,
    queryFn: () => api.get(`/projects/${projectId}/board?${buildQuery()}`).then(r => r.data.data),
    enabled: !!projectId
  });

  const { data: sprintsData } = useQuery({
    queryKey: ['sprints', projectId],
    queryFn: () => api.get(`/projects/${projectId}/sprints`).then(r => r.data.data || []),
    enabled: !!projectId
  });

  const { data: membersData } = useQuery({
    queryKey: ['project-members', projectId],
    queryFn: () => api.get(`/projects/${projectId}/members`).then(r => r.data.data || []),
    enabled: !!projectId
  });

  const columns: any[] = boardData?.columns || [];
  const sprints: any[] = sprintsData || [];
  const members: any[] = membersData || [];
  const activeSprint = boardData?.activeSprint;

  const statusMutation = useMutation({
    mutationFn: ({ issueId, statusId }: { issueId: string; statusId: string }) =>
      api.patch(`/issues/${issueId}/status`, { statusId }),
    onError: (e: unknown) => {
      toast('error', apiError(e, 'Failed to move the task'));
      qc.invalidateQueries({ queryKey: boardQueryKey });
    }
  });

  const onDragEnd = useCallback(async (result: DropResult) => {
    if (!result.destination) return;
    const fromStatusId = result.source.droppableId;
    const toStatusId = result.destination.droppableId;
    if (fromStatusId === toStatusId && result.source.index === result.destination.index) return;
    const issueId = result.draggableId;

    // Optimistic update
    qc.setQueryData(boardQueryKey, (old: any) => {
      if (!old) return old;
      let movedIssue: any = null;
      const newColumns = old.columns.map((col: any) => {
        if (col.id === fromStatusId) {
          const filtered = col.issues.filter((i: any) => {
            if (i.id === issueId) { movedIssue = i; return false; }
            return true;
          });
          return { ...col, issues: filtered };
        }
        return col;
      }).map((col: any) => {
        if (col.id === toStatusId && movedIssue) {
          const newIssues = [...col.issues];
          newIssues.splice(result.destination!.index, 0, { ...movedIssue, statusId: toStatusId });
          return { ...col, issues: newIssues };
        }
        return col;
      });
      return { ...old, columns: newColumns };
    });

    statusMutation.mutate({ issueId, statusId: toStatusId });
  }, [boardQueryKey, qc, statusMutation]);

  const hasFilters = filterAssignee || filterPriority || filterType;

  return (
    <div className="h-full flex flex-col overflow-hidden">
      {/* Toolbar */}
      <div className="flex items-center gap-3 px-6 py-2.5 border-b border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/50 flex-shrink-0 flex-wrap">
        {/* Sprint selector */}
        <select
          value={selectedSprintId}
          onChange={e => setSelectedSprintId(e.target.value)}
          className="text-sm border border-gray-300 dark:border-gray-600 rounded-lg px-2 py-1.5 bg-white dark:bg-gray-700 text-gray-700 dark:text-gray-300 focus:ring-2 focus:ring-blue-500 focus:border-transparent"
        >
          <option value="active">Active Sprint{activeSprint ? `: ${activeSprint.name}` : ' (none)'}</option>
          <option value="backlog">Backlog</option>
          {sprints.map((s: any) => (
            <option key={s.id} value={s.id}>{s.name}</option>
          ))}
        </select>

        <div className="h-5 w-px bg-gray-300 dark:bg-gray-600" />

        {/* Assignee filter avatars */}
        <div className="flex items-center gap-1">
          {members.slice(0, 6).map((m: any) => {
            const uid = m.userId || m.user?.id;
            const uname = m.user?.name || m.name;
            const uavatar = m.user?.avatarUrl || m.avatarUrl;
            return (
              <button
                key={uid}
                onClick={() => setFilterAssignee(filterAssignee === uid ? '' : uid)}
                title={uname}
                className={`rounded-full transition-all ${filterAssignee === uid ? 'ring-2 ring-blue-500 ring-offset-1' : 'opacity-60 hover:opacity-100'}`}
              >
                <MemberAvatar name={uname} avatarUrl={uavatar} size="sm" />
              </button>
            );
          })}
        </div>

        {/* Priority filter */}
        <select
          value={filterPriority}
          onChange={e => setFilterPriority(e.target.value)}
          className="text-sm border border-gray-300 dark:border-gray-600 rounded-lg px-2 py-1.5 bg-white dark:bg-gray-700 text-gray-700 dark:text-gray-300 focus:ring-2 focus:ring-blue-500"
        >
          <option value="">All Priorities</option>
          {PRIORITY_OPTIONS.map(p => <option key={p} value={p} className="capitalize">{p.charAt(0).toUpperCase() + p.slice(1)}</option>)}
        </select>

        {/* Type filter */}
        <select
          value={filterType}
          onChange={e => setFilterType(e.target.value)}
          className="text-sm border border-gray-300 dark:border-gray-600 rounded-lg px-2 py-1.5 bg-white dark:bg-gray-700 text-gray-700 dark:text-gray-300 focus:ring-2 focus:ring-blue-500"
        >
          <option value="">All Types</option>
          {TYPE_OPTIONS.map(t => <option key={t} value={t} className="capitalize">{t.replace('_', ' ')}</option>)}
        </select>

        {hasFilters && (
          <button
            onClick={() => { setFilterAssignee(''); setFilterPriority(''); setFilterType(''); }}
            className="flex items-center gap-1 text-xs text-gray-500 hover:text-gray-700 dark:text-gray-400 dark:hover:text-gray-200"
          >
            <X size={12} /> Clear
          </button>
        )}

        {canCreate && (
          <div className="ml-auto">
            <button
              onClick={() => setShowIssueModal(true)}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium rounded-lg transition-colors"
            >
              <Plus size={14} /> Create task
            </button>
          </div>
        )}
      </div>

      {/* Board */}
      <div className="flex-1 overflow-x-auto overflow-y-hidden">
        <div className="h-full p-5 min-w-max">
          {isLoading ? (
            <div className="flex gap-4 h-full">
              {[...Array(4)].map((_, i) => (
                <div key={i} className="w-72 bg-gray-100 dark:bg-gray-800 rounded-xl animate-pulse flex-shrink-0" style={{ height: '60%' }} />
              ))}
            </div>
          ) : (
            <DragDropContext onDragEnd={onDragEnd}>
              <div className="flex gap-4 h-full">
                {columns.map((col: any) => (
                  <KanbanColumn
                    key={col.id}
                    column={col}
                    onAddIssue={canCreate ? () => setShowIssueModal(true) : undefined}
                    canDrag={issue => canManageProject || (canEdit && isOwnTask(issue, me?.id))}
                  />
                ))}
                {columns.length === 0 && (
                  <div className="flex items-center justify-center w-full h-64 text-gray-400">
                    No columns configured. Go to Settings to add statuses.
                  </div>
                )}
              </div>
            </DragDropContext>
          )}
        </div>
      </div>

      {showIssueModal && projectId && (
        <IssueModal
          projectId={projectId}
          onClose={() => setShowIssueModal(false)}
          onCreated={() => {
            qc.invalidateQueries({ queryKey: ['board', projectId] });
            toast('success', 'Created');
          }}
        />
      )}
    </div>
  );
}