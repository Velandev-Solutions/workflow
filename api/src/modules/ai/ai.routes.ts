import { Router } from 'express';
import { authenticate } from '../../shared/middleware/authenticate';
import { AIController } from './ai.controller';
import { validate } from '../../shared/middleware/validate';
import { createWorkflowSchema, approveTaskSchema, bulkApproveSchema } from './ai.schema';

const router = Router();

// All routes require authentication
router.use(authenticate);

router.post('/workflows', validate(createWorkflowSchema), AIController.createWorkflow);
router.post('/workflows/:id/decompose', AIController.decomposeWorkflow);
router.post('/workflows/:id/assign', AIController.assignTasks);
router.post('/workflows/:id/iterate', AIController.iterateWorkflow);
router.get('/workflows/:id', AIController.getWorkflow);
router.patch('/workflows/:id', AIController.updateWorkflow);
router.get('/workflows', AIController.listWorkflows);
router.post('/tasks/:id/approve', validate(approveTaskSchema), AIController.approveTask);
router.post('/tasks/:id/reject', validate(approveTaskSchema), AIController.rejectTask);
router.post('/tasks/bulk-approve', validate(bulkApproveSchema), AIController.bulkApproveTasks);
router.get('/users/:id/skills', AIController.getUserSkills);
router.post('/users/:id/skills/infer', AIController.inferSkills);

export default router;
