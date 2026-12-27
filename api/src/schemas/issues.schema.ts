import { z } from 'zod';
import { taskDetailFields } from './taskDetails';
import { testCaseSchema } from '../planner/schema';

const dateKey = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD format');

const testCases = z.array(testCaseSchema.partial({ type: true, priority: true, preconditions: true })).max(30).optional();

const featurePart = z.object({
  assigneeId: z.string().uuid().nullish(),
  estimatedHours: z.number().min(0).max(200).nullish(),
  testCases,
  ...taskDetailFields,
});

export const createFeatureSchema = z.object({
  body: z.object({
    projectId: z.string().uuid(),
    title: z.string().trim().min(1, 'Title is required').max(200),
    description: z.string().max(20000).optional(),
    priority: z.enum(['critical', 'high', 'medium', 'low', 'none']).optional(),
    sprintId: z.string().uuid().nullish(),
    dueDate: z.string().datetime().nullish(),
    ...taskDetailFields,
    ui: featurePart,
    backend: featurePart,
  }),
});

export const createIssueSchema = z.object({
  body: z.object({
    ...taskDetailFields,
    testCases,
    projectId: z.string().uuid(),
    title: z.string().min(1, 'Title is required'),
    description: z.string().optional(),
    type: z.enum(['epic', 'story', 'task', 'bug', 'sub_task']).optional(),
    priority: z.enum(['critical', 'high', 'medium', 'low', 'none']).optional(),
    sprintId: z.string().uuid().optional().nullable(),
    assigneeId: z.string().uuid().optional().nullable(),
    parentId: z.string().uuid().optional().nullable(),
    storyPoints: z.number().int().optional().nullable(),
    estimatedHours: z.number().min(0).max(200).optional().nullable(),
    dueDate: z.string().datetime().optional().nullable(),
    scheduledDate: dateKey.optional().nullable(),
    requiredSkill: z.string().max(40).optional().nullable(),
    assignmentSource: z.enum(['manual', 'auto', 'builtin_ai', 'remote_ai', 'recurring']).optional(),
    referenceScreenshotIds: z.array(z.string()).max(16).optional(),
    blockedReason: z.string().max(500).optional().nullable(),
  }),
});

export const updateIssueStatusSchema = z.object({
  body: z.object({
    statusId: z.string().uuid()
  }),
});

export const updateIssueSchema = z.object({
  body: z.object({
    ...taskDetailFields,
    title: z.string().min(1).optional(),
    description: z.string().optional().nullable(),
    type: z.enum(['epic', 'story', 'task', 'bug', 'sub_task']).optional(),
    priority: z.enum(['critical', 'high', 'medium', 'low', 'none']).optional(),
    assigneeId: z.string().uuid().optional().nullable(),
    sprintId: z.string().uuid().optional().nullable(),
    storyPoints: z.number().int().optional().nullable(),
    estimatedHours: z.number().min(0).max(200).optional().nullable(),
    dueDate: z.string().datetime().optional().nullable(),
    scheduledDate: dateKey.optional().nullable(),
    requiredSkill: z.string().max(40).optional().nullable(),
    assignmentSource: z.enum(['manual', 'auto', 'builtin_ai', 'remote_ai', 'recurring']).optional(),
    referenceScreenshotIds: z.array(z.string()).max(16).optional(),
    blockedReason: z.string().max(500).optional().nullable(),
  }),
});
