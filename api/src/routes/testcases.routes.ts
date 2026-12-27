import { Router } from 'express';
import { authenticate } from '../middleware/authenticate';
import { projectAccess, testCaseAccess } from '../middleware/projectAccess';
import { TestCasesController } from '../controllers/testcases.controller';

/** Mounted at /api/v1/projects/:id/test-cases */
export const projectTestCaseRoutes = Router({ mergeParams: true });
projectTestCaseRoutes.use(authenticate);
projectTestCaseRoutes.get('/', projectAccess('viewer'), TestCasesController.list);
projectTestCaseRoutes.get('/summary', projectAccess('viewer'), TestCasesController.summary);
projectTestCaseRoutes.post('/', projectAccess('member'), TestCasesController.create);

/** Mounted at /api/v1/test-cases */
export const testCaseRoutes = Router();
testCaseRoutes.use(authenticate);
testCaseRoutes.put('/:id', testCaseAccess('member', true), TestCasesController.update);
testCaseRoutes.delete('/:id', testCaseAccess('manager'), TestCasesController.remove);
testCaseRoutes.get('/:id/executions', testCaseAccess('viewer'), TestCasesController.executions);
testCaseRoutes.post('/:id/executions', testCaseAccess('member'), TestCasesController.execute);
