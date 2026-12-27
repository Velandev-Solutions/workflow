import { z } from 'zod';

export const createSprintSchema = z.object({
  body: z.object({
    projectId: z.string().uuid(),
    name: z.string().min(1, 'Sprint name is required'),
    startDate: z.string().datetime().optional(),
    endDate: z.string().datetime().optional(),
    goal: z.string().optional()
  }),
});

export const updateSprintSchema = z.object({
  body: z.object({
    name: z.string().min(1).optional(),
    startDate: z.string().datetime().optional(),
    endDate: z.string().datetime().optional(),
    goal: z.string().optional(),
    status: z.enum(['planning', 'active', 'completed']).optional()
  }),
});
