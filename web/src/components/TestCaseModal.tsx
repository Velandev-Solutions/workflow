import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../api/client';
import { toast } from './Toast';
import { apiError } from './planner/types';
import { TestCaseData, TestStep, TEST_TYPES, TEST_PRIORITIES } from './testCaseMeta';
import { Plus, X } from 'lucide-react';

interface Props {
  projectId: string;
  /** existing test case to edit; omit to create */
  testCase?: TestCaseData | null;
  /** pre-link a new test case to this issue */
  issueId?: string | null;
  issues?: Array<{ id: string; issueNumber: number; title: string }>;
  onClose: () => void;
}

const input =
  'w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg text-sm bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:ring-2 focus:ring-blue-500 focus:border-transparent';
const label = 'block text-xs font-semibold text-gray-500 dark:text-gray-400 mb-1';

export function TestCaseModal({ projectId, testCase, issueId, issues = [], onClose }: Props) {
  const qc = useQueryClient();
  const editing = !!testCase;

  const [title, setTitle] = useState(testCase?.title ?? '');
  const [type, setType] = useState(testCase?.type ?? 'functional');
  const [priority, setPriority] = useState(testCase?.priority ?? 'medium');
  const [linkedIssue, setLinkedIssue] = useState(testCase?.issueId ?? issueId ?? '');
  const [preconditions, setPreconditions] = useState(testCase?.preconditions ?? '');
  const [steps, setSteps] = useState<TestStep[]>(testCase?.steps?.length ? testCase.steps : [{ action: '', expected: '' }]);
  const [expectedResult, setExpectedResult] = useState(testCase?.expectedResult ?? '');

  const setStep = (i: number, patch: Partial<TestStep>) =>
    setSteps(prev => prev.map((s, idx) => (idx === i ? { ...s, ...patch } : s)));

  const cleanSteps = steps.map(s => ({ action: s.action.trim(), expected: s.expected.trim() })).filter(s => s.action || s.expected);
  const valid =
    title.trim() && expectedResult.trim() && cleanSteps.length > 0 && cleanSteps.every(s => s.action && s.expected);

  const save = useMutation({
    mutationFn: () => {
      const body = {
        title: title.trim(), type, priority, issueId: linkedIssue || null,
        preconditions: preconditions.trim() || null, steps: cleanSteps, expectedResult: expectedResult.trim(),
      };
      return editing ? api.put(`/test-cases/${testCase!.id}`, body) : api.post(`/projects/${projectId}/test-cases`, body);
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['test-cases', projectId] });
      qc.invalidateQueries({ queryKey: ['test-summary', projectId] });
      toast('success', editing ? 'Test case updated' : 'Test case created');
      onClose();
    },
    onError: (err: unknown) => toast('error', apiError(err, 'Could not save the test case')),
  });

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <div className="bg-white dark:bg-gray-800 rounded-xl shadow-2xl w-full max-w-2xl max-h-[90vh] flex flex-col">
        <div className="flex items-center justify-between px-6 py-4 border-b border-gray-200 dark:border-gray-700">
          <h3 className="text-lg font-semibold text-gray-900 dark:text-white">{editing ? 'Edit test case' : 'New test case'}</h3>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600" aria-label="Close"><X size={18} /></button>
        </div>

        <div className="overflow-y-auto px-6 py-4 space-y-4">
          <div>
            <label className={label}>Title</label>
            <input value={title} onChange={e => setTitle(e.target.value)} maxLength={200} className={input} placeholder="e.g. Sign in with an expired password" autoFocus />
          </div>

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className={label}>Type</label>
              <select value={type} onChange={e => setType(e.target.value)} className={`${input} capitalize`}>
                {TEST_TYPES.map(t => <option key={t} value={t}>{t}</option>)}
              </select>
            </div>
            <div>
              <label className={label}>Priority</label>
              <select value={priority} onChange={e => setPriority(e.target.value)} className={`${input} capitalize`}>
                {TEST_PRIORITIES.map(p => <option key={p} value={p}>{p}</option>)}
              </select>
            </div>
            <div>
              <label className={label}>Linked issue</label>
              <select value={linkedIssue} onChange={e => setLinkedIssue(e.target.value)} className={input}>
                <option value="">None</option>
                {issues.map(i => <option key={i.id} value={i.id}>#{i.issueNumber} {i.title.slice(0, 40)}</option>)}
                {/* keep the current link selectable even if it is not in the (possibly partial) list */}
                {linkedIssue && !issues.some(i => i.id === linkedIssue) && <option value={linkedIssue}>Linked issue</option>}
              </select>
            </div>
          </div>

          <div>
            <label className={label}>Preconditions</label>
            <textarea value={preconditions} onChange={e => setPreconditions(e.target.value)} rows={2} maxLength={2000} className={input} placeholder="State the system must be in before the test" />
          </div>

          <div>
            <label className={label}>Steps</label>
            <div className="space-y-2">
              {steps.map((s, i) => (
                <div key={i} className="flex gap-2 items-start">
                  <span className="text-xs text-gray-400 w-5 pt-2.5 text-right">{i + 1}.</span>
                  <div className="flex-1 grid grid-cols-2 gap-2">
                    <input value={s.action} onChange={e => setStep(i, { action: e.target.value })} className={input} placeholder="Action" maxLength={1000} />
                    <input value={s.expected} onChange={e => setStep(i, { expected: e.target.value })} className={input} placeholder="Expected" maxLength={1000} />
                  </div>
                  <button
                    onClick={() => setSteps(prev => prev.filter((_, idx) => idx !== i))}
                    disabled={steps.length === 1}
                    className="p-2 text-gray-400 hover:text-red-500 disabled:opacity-30"
                    aria-label="Remove step"
                  >
                    <X size={14} />
                  </button>
                </div>
              ))}
            </div>
            <button
              onClick={() => setSteps(prev => [...prev, { action: '', expected: '' }])}
              className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
            >
              <Plus size={12} /> Add step
            </button>
          </div>

          <div>
            <label className={label}>Overall expected result</label>
            <textarea value={expectedResult} onChange={e => setExpectedResult(e.target.value)} rows={2} maxLength={2000} className={input} />
          </div>
        </div>

        <div className="flex justify-end gap-3 px-6 py-4 border-t border-gray-200 dark:border-gray-700">
          <button onClick={onClose} className="px-4 py-2 text-sm text-gray-700 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 rounded-lg">Cancel</button>
          <button
            onClick={() => save.mutate()}
            disabled={!valid || save.isPending}
            className="px-4 py-2 text-sm font-medium bg-blue-600 hover:bg-blue-700 text-white rounded-lg disabled:opacity-50"
          >
            {save.isPending ? 'Saving…' : editing ? 'Save changes' : 'Create test case'}
          </button>
        </div>
      </div>
    </div>
  );
}
