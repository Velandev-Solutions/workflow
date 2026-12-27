import { z } from 'zod';

export const createProjectSchema = z.object({
  body: z.object({
    name: z.string().min(2, 'Project name is required'),
    key: z.string().min(2, 'Project key must be at least 2 characters').toUpperCase(),
    description: z.string().optional(),
    template: z.enum(['scrum', 'kanban', 'simple']).optional()
  }),
});

export const updateProjectSchema = z.object({
  body: z.object({
    name: z.string().min(2).optional(),
    description: z.string().optional(),
    status: z.enum(['active', 'archived', 'deleted']).optional()
  }),
});
