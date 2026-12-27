import type { Endpoint } from '../taskDetails';

export const SKILL_OPTIONS = ['frontend', 'backend', 'fullstack', 'design', 'qa', 'devops', 'mobile', 'data'] as const;

export interface ReferenceUiUrl {
  label: string;
  url: string;
  notes?: string;
}

export interface BriefData {
  id: string;
  repoUrl: string | null;
  prompt: string;
  workDescription: string | null;
  functionality: string | null;
  referenceUiUrls: ReferenceUiUrl[];
  planningMode: 'sprint' | 'daily' | 'both' | string;
  sprintLengthDays: number;
  maxSprints: number;
}

export interface ScreenshotData {
  id: string;
  filename: string;
  caption: string | null;
  mimeType: string;
  size: number;
}

export interface BriefResponse {
  brief: BriefData | null;
  screenshots: ScreenshotData[];
  aiConfigured: boolean;
  limits: { maxScreenshots: number; maxScreenshotMB: number };
}

export interface PlanTestCase {
  title: string;
  type: string;
  priority: string;
  preconditions: string;
  steps: Array<{ action: string; expected: string }>;
  expectedResult: string;
}

export interface PlanIssue {
  ref: string;
  epicRef: string | null;
  storyRef?: string | null;
  userStory?: string | null;
  uiScreenUrl?: string | null;
  prompt?: string | null;
  endpoints?: Endpoint[];
  instructions?: string | null;
  repoUrl?: string | null;
  pushRepoUrl?: string | null;
  sprintRef: string | null;
  type: string;
  title: string;
  description: string;
  acceptanceCriteria: string[];
  designNotes: string;
  priority: string;
  storyPoints: number;
  estimatedHours?: number;
  dayOffset?: number | null;
  requiredRole: string;
  dependsOn: string[];
  testCases: PlanTestCase[];
}

export interface Plan {
  summary: string;
  assumptions: string[];
  risks: string[];
  epics: Array<{ ref: string; title: string; description: string }>;
  sprints: Array<{ ref: string; name: string; goal: string }>;
  issues: PlanIssue[];
}

export type RunStatus = 'generating' | 'ready' | 'applied' | 'failed' | 'discarded';

export interface RunSummary {
  id: string;
  status: RunStatus;
  model: string;
  source?: string;
  sourceLabel?: string | null;
  error: string | null;
  createdAt: string;
  appliedAt: string | null;
  inputTokens: number | null;
  outputTokens: number | null;
}

export interface RunDetail {
  id: string;
  status: RunStatus;
  model: string;
  source?: string;
  sourceLabel?: string | null;
  error: string | null;
  createdAt: string;
  appliedAt: string | null;
  usage: { inputTokens: number | null; outputTokens: number | null };
  warnings: string[];
  repo: { fullName: string; branch: string; files: string[] } | null;
  plan: Plan | null;
  assignments: Record<string, string | null>;
}

export interface MemberRow {
  userId: string;
  role: string;
  skills: string[];
  capacityPoints: number;
  user: { id: string; name: string; email: string; avatarUrl?: string };
}

export function apiError(err: unknown, fallback: string): string {
  const e = err as { response?: { data?: { error?: { message?: string } } } } | null;
  return e?.response?.data?.error?.message || fallback;
}
