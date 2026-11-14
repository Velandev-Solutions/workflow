import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api/client';
import { toast } from './Toast';
import { apiError } from './planner/types';
import { STATUS_META, TestCaseData, TestExecutionData } from './testCaseMeta';
import { ChevronDown, ChevronRight, Pencil, Trash2, Sparkles } from 'lucide-react';

interface Props {
  tc: TestCaseData;
  canRun: boolean;
  canEdit: boolean;
  canDelete: boolean;
  onEdit: (tc: TestCaseData) => void;
  onDelete: (tc: TestCaseData) => void;
  showIssue?: boolean;
}

export function TestCaseCard({ tc, canRun, canEdit, canDelete, onEdit, onDelete, showIssue = false }: Props) {
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [pending, setPending] = useState<'failed' | 'blocked' | null>(null);
  const [notes, setNotes] = useState('');
  const [showHistory, setShowHistory] = useState(false);

  const meta = STATUS_META[tc.status];

  const historyQ = useQuery({
    queryKey: ['test-executions', tc.id],
    queryFn: () => api.get(`/test-cases/${tc.id}/executions`).then(r => r.data.data || []),
    enabled: open && showHistory,
  });

  const run = useMutation({
    mutationFn: (v: { status: 'passed' | 'failed' | 'blocked'; notes?: string }) =>
      api.post(`/test-cases/${tc.id}/executions`, v),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['test-cases', tc.projectId] });
      qc.invalidateQueries({ queryKey: ['test-summary', tc.projectId] });
      qc.invalidateQueries({ queryKey: ['test-executions', tc.id] });
      setPending(null);
      setNotes('');
    },
    onError: (err: unknown) => toast('error', apiError(err, 'Could not record the result')),
  });

  return (
    <div className="border border-gray-200 dark:border-gray-700 rounded-lg bg-white dark:bg-gray-800">
      <div className="flex items-center gap-3 px-3 py-2.5">
        <button
          onClick={() => setOpen(o => !o)}
          className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"
          aria-label={open ? 'Collapse test case' : 'Expand test case'}
        >
          {open ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
        </button>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-sm font-medium text-gray-900 dark:text-white">{tc.title}</span>
            {tc.source === 'ai' && (
              <span title="Designed by Claude" className="inline-flex items-center gap-0.5 text-[10px] text-purple-600 dark:text-purple-400">
                <Sparkles size={10} /> AI
              </span>
            )}
          </div>
          <div className="flex items-center gap-2 text-xs text-gray-400 mt-0.5 flex-wrap">
            <span className="capitalize">{tc.type}</span>
            <span>·</span>
            <span className="capitalize">{tc.priority}</span>
            <span>·</span>
            <span>{tc.steps.length} step{tc.steps.length === 1 ? '' : 's'}</span>
            {showIssue && tc.issue && (
              <>
                <span>·</span>
                <span className="truncate max-w-[16rem]">#{tc.issue.issueNumber} {tc.issue.title}</span>
              </>
            )}
          </div>
        </div>
        <span className={`inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full ${meta.cls}`}>
          <meta.Icon size={12} /> {meta.label}
        </span>
      </div>

      {open && (
        <div className="border-t border-gray-100 dark:border-gray-700 px-4 py-3 space-y-3 text-sm">
          {tc.preconditions && (
            <div>
              <h4 className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-1">Preconditions</h4>
              <p className="text-gray-700 dark:text-gray-300 whitespace-pre-wrap">{tc.preconditions}</p>
            </div>
          )}

          <div>
            <h4 className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-1">Steps</h4>
            <ol className="space-y-2">
              {tc.steps.map((s, i) => (
                <li key={i} className="flex gap-3">
                  <span className="text-xs text-gray-400 w-5 pt-0.5 text-right flex-shrink-0">{i + 1}.</span>
                  <div className="flex-1">
                    <p className="text-gray-800 dark:text-gray-200">{s.action}</p>
                    <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                      <span className="font-medium">Expected:</span> {s.expected}
                    </p>
                  </div>
                </li>
              ))}
            </ol>
          </div>

          <div>
            <h4 className="text-xs font-semibold text-gray-400 uppercase tracking-wider mb-1">Expected result</h4>
            <p className="text-gray-700 dark:text-gray-300">{tc.expectedResult}</p>
          </div>

          <div className="flex items-center gap-2 flex-wrap pt-1">
            {canRun && (
              <>
                <span className="text-xs text-gray-400">Record result:</span>
                <button
                  onClick={() => run.mutate({ status: 'passed' })}
                  disabled={run.isPending}
                  className="px-2.5 py-1 text-xs font-medium rounded-md bg-green-600 hover:bg-green-700 text-white disabled:opacity-50"
                >
                  Pass
                </button>
                <button
                  onClick={() => setPending('failed')}
                  className="px-2.5 py-1 text-xs font-medium rounded-md bg-red-600 hover:bg-red-700 text-white"
                >
                  Fail
                </button>
                <button
                  onClick={() => setPending('blocked')}
                  className="px-2.5 py-1 text-xs font-medium rounded-md bg-amber-500 hover:bg-amber-600 text-white"
                >
                  Block
                </button>
              </>
            )}
            <div className="flex-1" />
            <button onClick={() => setShowHistory(h => !h)} className="text-xs text-blue-600 dark:text-blue-400 hover:underline">
              {showHistory ? 'Hide history' : 'History'}
            </button>
            {canEdit && (
              <button onClick={() => onEdit(tc)} className="p-1.5 text-gray-400 hover:text-gray-700 dark:hover:text-white" aria-label="Edit test case">
                <Pencil size={14} />
              </button>
            )}
            {canDelete && (
              <button onClick={() => onDelete(tc)} className="p-1.5 text-gray-400 hover:text-red-500" aria-label="Delete test case">
                <Trash2 size={14} />
              </button>
            )}
          </div>

          {pending && (
            <div className="flex gap-2 items-start">
              <textarea
                value={notes}
                onChange={e => setNotes(e.target.value)}
                placeholder={pending === 'failed' ? 'What went wrong? (steps, actual result, ticket link)' : 'What is blocking this test?'}
                rows={2}
                maxLength={2000}
                className="flex-1 px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg text-sm bg-white dark:bg-gray-700 text-gray-900 dark:text-white"
              />
              <div className="flex flex-col gap-1">
                <button
                  onClick={() => run.mutate({ status: pending, notes: notes.trim() || undefined })}
                  disabled={run.isPending}
                  className="px-3 py-1.5 text-xs font-medium rounded-md bg-blue-600 hover:bg-blue-700 text-white disabled:opacity-50"
                >
                  Record {pending}
                </button>
                <button onClick={() => { setPending(null); setNotes(''); }} className="px-3 py-1.5 text-xs text-gray-500 hover:text-gray-800 dark:hover:text-white">
                  Cancel
                </button>
              </div>
            </div>
          )}

          {showHistory && (
            <div className="border-t border-gray-100 dark:border-gray-700 pt-2">
              {historyQ.isLoading ? (
                <p className="text-xs text-gray-400">Loading…</p>
              ) : (historyQ.data || []).length === 0 ? (
                <p className="text-xs text-gray-400">No runs recorded yet.</p>
              ) : (
                <ul className="space-y-1.5">
                  {(historyQ.data as TestExecutionData[]).map(h => {
                    const m = STATUS_META[h.status as keyof typeof STATUS_META] || STATUS_META.not_run;
                    return (
                      <li key={h.id} className="text-xs text-gray-600 dark:text-gray-400 flex gap-2">
                        <span className={`inline-flex items-center gap-1 px-1.5 rounded ${m.cls}`}>{m.label}</span>
                        <span>{h.executor?.name}</span>
                        <span className="text-gray-400">{new Date(h.createdAt).toLocaleString()}</span>
                        {h.notes && <span className="text-gray-500 dark:text-gray-300">— {h.notes}</span>}
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
