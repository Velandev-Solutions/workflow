import { Ban, CheckCircle2, Circle, XCircle } from 'lucide-react';

export interface TestStep { action: string; expected: string }

export interface TestCaseData {
  id: string;
  projectId: string;
  issueId: string | null;
  issue: { id: string; issueNumber: number; title: string } | null;
  title: string;
  type: string;
  priority: string;
  preconditions: string | null;
  steps: TestStep[];
  expectedResult: string;
  status: 'not_run' | 'passed' | 'failed' | 'blocked';
  source: 'manual' | 'ai';
  lastRunAt: string | null;
}

export interface TestExecutionData {
  id: string;
  status: string;
  notes: string | null;
  createdAt: string;
  executor?: { name: string };
}

export const TEST_TYPES = ['functional', 'negative', 'edge', 'ui', 'security', 'performance', 'accessibility', 'regression'];
export const TEST_PRIORITIES = ['critical', 'high', 'medium', 'low'];

export const STATUS_META = {
  not_run: { label: 'Not run', Icon: Circle, cls: 'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-300' },
  passed: { label: 'Passed', Icon: CheckCircle2, cls: 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400' },
  failed: { label: 'Failed', Icon: XCircle, cls: 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400' },
  blocked: { label: 'Blocked', Icon: Ban, cls: 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400' },
} as const;
