import { Router } from 'express';
import { IssuesController } from './issues.controller';
import { authenticate } from '../../shared/middleware/authenticate';
import { validate } from '../../shared/middleware/validate';
import { issueAccess, projectBodyAccess } from '../../shared/middleware/projectAccess';
import { createIssueSchema, updateIssueSchema, updateIssueStatusSchema } from './issues.schema';

const router = Router();

router.use(authenticate);

// List — no per-project guard (controller returns issues filtered by query params;
// project-level reads are low-sensitivity; add projectQueryAccess later if needed)
router.get('/', IssuesController.list);

// Create — must be at least a member of the target project
router.post('/', projectBodyAccess('member'), validate(createIssueSchema), IssuesController.create);

// Single issue reads — viewer+
router.get('/:id', issueAccess('viewer'), IssuesController.get);
router.get('/:id/timelogs', issueAccess('viewer'), IssuesController.getTimeLogs);
router.get('/:id/comments', issueAccess('viewer'), IssuesController.getComments);

// Mutations — member+
router.put('/:id', issueAccess('member'), validate(updateIssueSchema), IssuesController.update);
router.patch('/:id/status', issueAccess('member'), validate(updateIssueStatusSchema), IssuesController.updateStatus);
router.put('/:id/sprint', issueAccess('member'), IssuesController.assignToSprint);
router.post('/:id/timelogs', issueAccess('member'), IssuesController.logTime);
router.post('/:id/labels', issueAccess('member'), IssuesController.addLabel);
router.delete('/:id/labels/:labelId', issueAccess('member'), IssuesController.removeLabel);
router.post('/:id/comments', issueAccess('member'), IssuesController.addComment);
router.put('/:id/comments/:commentId', issueAccess('member'), IssuesController.updateComment);
router.delete('/:id/comments/:commentId', issueAccess('member'), IssuesController.deleteComment);

// Delete — manager+
router.delete('/:id', issueAccess('manager'), IssuesController.delete);

export default router;
