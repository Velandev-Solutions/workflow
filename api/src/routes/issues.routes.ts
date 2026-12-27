import { Router } from 'express';
import { IssuesController } from '../controllers/issues.controller';
import { authenticate } from '../middleware/authenticate';
import { validate } from '../middleware/validate';
import { issueAccess, projectBodyAccess } from '../middleware/projectAccess';
import { uploadImages } from '../middleware/uploadImages';
import { createIssueSchema, createFeatureSchema, updateIssueSchema, updateIssueStatusSchema } from '../schemas/issues.schema';

const router = Router();

router.use(authenticate);

// List — no per-project guard (controller returns issues filtered by query params;
// project-level reads are low-sensitivity; add projectQueryAccess later if needed)
router.get('/', IssuesController.list);

// Create — must be at least a member of the target project
router.post('/', projectBodyAccess('member'), validate(createIssueSchema), IssuesController.create);

// One user story with a UI task and a backend task — manager+
router.post('/feature', projectBodyAccess('manager'), validate(createFeatureSchema), IssuesController.createFeature);

// Single issue reads — viewer+
router.get('/:id', issueAccess('viewer'), IssuesController.get);
router.get('/:id/timelogs', issueAccess('viewer'), IssuesController.getTimeLogs);
router.get('/:id/comments', issueAccess('viewer'), IssuesController.getComments);
router.get('/:id/screens/:screenId/file', issueAccess('viewer'), IssuesController.getScreen);

// Mutations — managers on any task, employees only on their own
router.put('/:id', issueAccess('member', true), validate(updateIssueSchema), IssuesController.update);
router.post('/:id/backend-ready', issueAccess('member', true), IssuesController.setBackendReady);
router.post('/:id/screens', issueAccess('member', true), uploadImages, IssuesController.addScreens);
router.delete('/:id/screens/:screenId', issueAccess('member', true), IssuesController.deleteScreen);
router.patch('/:id/status', issueAccess('member', true), validate(updateIssueStatusSchema), IssuesController.updateStatus);
router.put('/:id/sprint', issueAccess('manager'), IssuesController.assignToSprint);
// Anyone on the project can log their own time and comment
router.post('/:id/timelogs', issueAccess('member'), IssuesController.logTime);
router.post('/:id/labels', issueAccess('member', true), IssuesController.addLabel);
router.delete('/:id/labels/:labelId', issueAccess('member', true), IssuesController.removeLabel);
router.post('/:id/comments', issueAccess('member'), IssuesController.addComment);
router.put('/:id/comments/:commentId', issueAccess('member'), IssuesController.updateComment);
router.delete('/:id/comments/:commentId', issueAccess('member'), IssuesController.deleteComment);

// Delete — manager+
router.delete('/:id', issueAccess('manager'), IssuesController.delete);

export default router;
