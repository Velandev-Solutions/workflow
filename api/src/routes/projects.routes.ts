import { Router } from 'express';
import { ProjectsController } from '../controllers/projects.controller';
import { authenticate } from '../middleware/authenticate';
import { projectAccess } from '../middleware/projectAccess';
import { validate } from '../middleware/validate';
import { createProjectSchema, updateProjectSchema } from '../schemas/projects.schema';

const router = Router();

router.use(authenticate);

router.get('/', ProjectsController.list);
router.post('/', validate(createProjectSchema), ProjectsController.create);
router.get('/:id', projectAccess('viewer'), ProjectsController.get);
router.put('/:id', projectAccess('manager'), ProjectsController.update);
router.delete('/:id', projectAccess('owner'), ProjectsController.delete);

// Member management
router.get('/:id/members', projectAccess('viewer'), ProjectsController.getMembers);
router.post('/:id/members', projectAccess('manager'), ProjectsController.addMember);
router.put('/:id/members/:userId', projectAccess('manager'), ProjectsController.updateMemberRole);
router.put('/:id/members/:userId/profile', projectAccess('manager'), ProjectsController.updateMemberProfile);
router.delete('/:id/members/:userId', projectAccess('manager'), ProjectsController.removeMember);

// Statuses
router.get('/:id/statuses', projectAccess('viewer'), ProjectsController.getStatuses);
router.post('/:id/statuses', projectAccess('manager'), ProjectsController.createStatus);

// Labels
router.get('/:id/labels', projectAccess('viewer'), ProjectsController.getLabels);
router.post('/:id/labels', projectAccess('manager'), ProjectsController.createLabel);
router.delete('/:id/labels/:labelId', projectAccess('manager'), ProjectsController.deleteLabel);

// Board
router.get('/:id/board', projectAccess('viewer'), ProjectsController.getBoard);

// Issues & Sprints scoped to project
router.get('/:id/issues', projectAccess('viewer'), ProjectsController.getProjectIssues);
router.get('/:id/sprints', projectAccess('viewer'), ProjectsController.getProjectSprints);

export default router;
