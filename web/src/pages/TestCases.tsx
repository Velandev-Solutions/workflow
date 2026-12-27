import { useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api/client';
import { usePermissions } from '../hooks/usePermissions';
import { toast } from '../components/Toast';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { TestCaseCard } from '../components/TestCaseCard';
import { TestCaseData, STATUS_META, TEST_TYPES } from '../components/testCaseMeta';
import { TestCaseModal } from '../components/TestCaseModal';
import { Plus, Search, ClipboardCheck } from 'lucide-react';

const select =
  'px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg text-sm bg-white dark:bg-gray-700 text-gray-900 dark:text-white capitalize';

export default function TestCases() {
  const { id: projectId } = useParams<{ id: string }>();
  const qc = useQueryClient();
  const { canCreate, canEdit, canDelete } = usePermissions({ projectId });

  const [status, setStatus] = useState('');
  const [type, setType] = useState('');
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<TestCaseData | null>(null);
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState<TestCaseData | null>(null);

  const summaryQ = useQuery({
    queryKey: ['test-summary', projectId],
    queryFn: () => api.get(`/projects/${projectId}/test-cases/summary`).then(r => r.data.data),
    enabled: !!projectId,
  });

  const listQ = useQuery({
    queryKey: ['test-cases', projectId, status, type, search],
    queryFn: () =>
      api
        .get(`/projects/${projectId}/test-cases`, { params: { status: status || undefined, type: type || undefined, search: search || undefined } })
        .then(r => (r.data.data || []) as TestCaseData[]),
    enabled: !!projectId,
    placeholderData: prev => prev,
  });

  // Issues for the "linked issue" picker in the modal
  const issuesQ = useQuery({
    queryKey: ['project-issues-lite', projectId],
    queryFn: () => api.get(`/projects/${projectId}/issues`, { params: { limit: 300 } }).then(r => r.data.data || []),
    enabled: !!projectId && (creating || !!editing),
  });

  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`/test-cases/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['test-cases', projectId] });
      qc.invalidateQueries({ queryKey: ['test-summary', projectId] });
      setDeleting(null);
      toast('success', 'Test case deleted');
    },
    onError: () => toast('error', 'Could not delete the test case'),
  });

  const groups = useMemo(() => {
    const map = new Map<string, { key: string; title: string; cases: TestCaseData[] }>();
    for (const tc of listQ.data || []) {
      const key = tc.issue?.id ?? '__none__';
      if (!map.has(key)) {
        map.set(key, {
          key,
          title: tc.issue ? `#${tc.issue.issueNumber} ${tc.issue.title}` : 'Not linked to an issue',
          cases: [],
        });
      }
      map.get(key)!.cases.push(tc);
    }
    return [...map.values()];
  }, [listQ.data]);

  const s = summaryQ.data;
  const stat = (label: string, value: number | string, cls = 'text-gray-900 dark:text-white') => (
    <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 px-4 py-3">
      <p className="text-xs text-gray-400">{label}</p>
      <p className={`text-xl font-bold ${cls}`}>{value}</p>
    </div>
  );

  return (
    <div className="h-full overflow-y-auto p-6">
      <div className="max-w-4xl mx-auto">
        <div className="flex items-center justify-between mb-6">
          <div>
            <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Test cases</h1>
            <p className="text-sm text-gray-500 dark:text-gray-400 mt-0.5">Designed with each issue; run them as work lands.</p>
          </div>
          {canCreate && (
            <button
              onClick={() => setCreating(true)}
              className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium rounded-lg flex items-center gap-1.5"
            >
              <Plus size={14} /> New test case
            </button>
          )}
        </div>

        {s && (
          <div className="grid grid-cols-2 sm:grid-cols-6 gap-3 mb-6">
            {stat('Total', s.total)}
            {stat('Passed', s.byStatus.passed, 'text-green-600')}
            {stat('Failed', s.byStatus.failed, 'text-red-600')}
            {stat('Blocked', s.byStatus.blocked, 'text-amber-600')}
            {stat('Not run', s.byStatus.not_run, 'text-gray-500')}
            {stat('Pass rate', s.passRate === null ? '—' : `${s.passRate}%`)}
          </div>
        )}

        <div className="flex gap-2 mb-4 flex-wrap">
          <div className="relative flex-1 min-w-[12rem]">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 pointer-events-none" />
            <input
              value={search}
              onChange={e => setSearch(e.target.value)}
              placeholder="Search by title…"
              className="w-full pl-8 pr-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg text-sm bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
            />
          </div>
          <select value={status} onChange={e => setStatus(e.target.value)} className={select} aria-label="Filter by status">
            <option value="">All statuses</option>
            {Object.entries(STATUS_META).map(([k, m]) => <option key={k} value={k}>{m.label}</option>)}
          </select>
          <select value={type} onChange={e => setType(e.target.value)} className={select} aria-label="Filter by type">
            <option value="">All types</option>
            {TEST_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
          </select>
        </div>

        {listQ.isLoading ? (
          <div className="space-y-2">
            {[...Array(4)].map((_, i) => <div key={i} className="h-14 bg-gray-100 dark:bg-gray-800 rounded-lg animate-pulse" />)}
          </div>
        ) : groups.length === 0 ? (
          <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 p-12 text-center">
            <ClipboardCheck size={32} className="text-gray-300 dark:text-gray-600 mx-auto mb-3" />
            <p className="text-gray-500 dark:text-gray-400">
              {status || type || search ? 'No test cases match these filters.' : 'No test cases yet. Generate a plan with the AI Planner, or add one manually.'}
            </p>
          </div>
        ) : (
          <div className="space-y-6">
            {groups.map(g => (
              <section key={g.key}>
                <h2 className="text-sm font-semibold text-gray-700 dark:text-gray-300 mb-2">
                  {g.title} <span className="text-xs font-normal text-gray-400">({g.cases.length})</span>
                </h2>
                <div className="space-y-2">
                  {g.cases.map(tc => (
                    <TestCaseCard
                      key={tc.id}
                      tc={tc}
                      canRun={canEdit}
                      canEdit={canDelete}
                      canDelete={canDelete}
                      onEdit={setEditing}
                      onDelete={setDeleting}
                    />
                  ))}
                </div>
              </section>
            ))}
          </div>
        )}
      </div>

      {(creating || editing) && projectId && (
        <TestCaseModal
          projectId={projectId}
          testCase={editing}
          issues={issuesQ.data || []}
          onClose={() => { setCreating(false); setEditing(null); }}
        />
      )}

      {deleting && (
        <ConfirmDialog
          title="Delete test case"
          message={`Delete "${deleting.title}" and its run history? This cannot be undone.`}
          confirmLabel="Delete"
          danger
          onConfirm={() => remove.mutate(deleting.id)}
          onCancel={() => setDeleting(null)}
        />
      )}
    </div>
  );
}
