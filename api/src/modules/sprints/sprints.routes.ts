import { Router } from 'express';
import { SprintsController } from './sprints.controller';
import { authenticate } from '../../shared/middleware/authenticate';
import { sprintAccess } from '../../shared/middleware/projectAccess';

const router = Router();

router.use(authenticate);

// List — no strict guard (controller filters by ?projectId=)
router.get('/', SprintsController.list);

// Get single — viewer+
router.get('/:id', sprintAccess('viewer'), SprintsController.get);

// Create — manager+ (reads projectId from body)
router.post('/', sprintAccess('manager'), SprintsController.create);

// Mutations — manager+
router.put('/:id', sprintAccess('manager'), SprintsController.update);
router.post('/:id/start', sprintAccess('manager'), SprintsController.start);
router.post('/:id/complete', sprintAccess('manager'), SprintsController.complete);
router.delete('/:id', sprintAccess('manager'), SprintsController.delete);

export default router;
