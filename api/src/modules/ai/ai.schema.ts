import { z } from 'zod';

export const createWorkflowSchema = z.object({
  body: z.object({
    projectId: z.string().uuid(),
    title: z.string().min(1),
    objective: z.string().min(10, 'Objective must be at least 10 characters'),
  }),
});

export const approveTaskSchema = z.object({
  params: z.object({ id: z.string().uuid() }),
});

export const bulkApproveSchema = z.object({
  body: z.object({ moduleId: z.string().uuid() }),
});
