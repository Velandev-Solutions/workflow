import { Router } from 'express';
import { authenticate } from '../middleware/authenticate';
import { DailyController } from '../controllers/daily.controller';

const router = Router();
router.use(authenticate);

// Worker daily execution
router.get('/my-day', DailyController.myDay);
router.put('/my-day/standup', DailyController.saveStandup);
router.post('/issues/:id/block', DailyController.blockIssue);

// Team availability & org-level member profiles
router.get('/availability', DailyController.availability);
router.put('/availability', DailyController.setAvailability);
router.put('/members/:userId/profile', DailyController.updateMemberProfile);

// Manager / Admin Daily Dispatch
router.get('/dispatch', DailyController.dispatch);
router.post('/dispatch/auto-assign', DailyController.autoAssign);
router.post('/dispatch/rebalance-absent', DailyController.rebalanceAbsent);
router.post('/dispatch/apply', DailyController.apply);
router.post('/dispatch/publish', DailyController.publish);
router.post('/dispatch/carry-over', DailyController.carryOver);

// Recurring IT ops templates
router.get('/templates', DailyController.listTemplates);
router.post('/templates', DailyController.createTemplate);
router.delete('/templates/:id', DailyController.deleteTemplate);
router.post('/templates/generate', DailyController.generateTemplates);

// Daily reports
router.get('/reports', DailyController.reports);

export default router;
