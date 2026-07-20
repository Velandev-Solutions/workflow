import { z } from 'zod';

export const createIssueSchema = z.object({
  body: z.object({
    projectId: z.string().uuid(),
    title: z.string().min(1, 'Title is required'),
    description: z.string().optional(),
    type: z.enum(['epic', 'story', 'task', 'bug', 'sub_task']).optional(),
    priority: z.enum(['critical', 'high', 'medium', 'low', 'none']).optional(),
    sprintId: z.string().uuid().optional().nullable(),
    assigneeId: z.string().uuid().optional().nullable(),
    parentId: z.string().uuid().optional().nullable(),
    storyPoints: z.number().int().optional().nullable(),
    dueDate: z.string().datetime().optional().nullable()
  }),
});

export const updateIssueStatusSchema = z.object({
  body: z.object({
    statusId: z.string().uuid()
  }),
});

export const updateIssueSchema = z.object({
  body: z.object({
    title: z.string().min(1).optional(),
    description: z.string().optional().nullable(),
    type: z.enum(['epic', 'story', 'task', 'bug', 'sub_task']).optional(),
    priority: z.enum(['critical', 'high', 'medium', 'low', 'none']).optional(),
    assigneeId: z.string().uuid().optional().nullable(),
    sprintId: z.string().uuid().optional().nullable(),
    storyPoints: z.number().int().optional().nullable(),
  }),
});
