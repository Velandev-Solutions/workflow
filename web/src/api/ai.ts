import { api } from './client';

export const aiApi = {
  // Workflows
  createWorkflow: (data: { projectId: string; title: string; objective: string }) =>
    api.post('/ai/workflows', data),
  listWorkflows: (projectId: string) =>
    api.get('/ai/workflows', { params: { projectId } }),
  getWorkflow: (id: string) =>
    api.get(`/ai/workflows/${id}`),
  updateWorkflow: (id: string, data: any) =>
    api.patch(`/ai/workflows/${id}`, data),
  decomposeWorkflow: (id: string) =>
    api.post(`/ai/workflows/${id}/decompose`),
  assignTasks: (id: string) =>
    api.post(`/ai/workflows/${id}/assign`),
  iterateWorkflow: (id: string) =>
    api.post(`/ai/workflows/${id}/iterate`),
  
  // Tasks
  approveTask: (id: string) =>
    api.post(`/ai/tasks/${id}/approve`),
  rejectTask: (id: string) =>
    api.post(`/ai/tasks/${id}/reject`),
  bulkApproveTasks: (moduleId: string) =>
    api.post('/ai/tasks/bulk-approve', { moduleId }),
  
  // Skills
  getUserSkills: (userId: string) =>
    api.get(`/ai/users/${userId}/skills`),
  inferSkills: (userId: string) =>
    api.post(`/ai/users/${userId}/skills/infer`),
};
