import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { authenticate, AuthRequest } from '../middleware/authenticate';
import { projectAccess } from '../middleware/projectAccess';
import { uploadImages } from '../middleware/uploadImages';
import { PlannerController } from '../controllers/planner.controller';

// Mounted at /api/v1/projects/:id/planner
const router = Router({ mergeParams: true });
router.use(authenticate);

// Generating costs real money: cap it per user
const generateLimiter = rateLimit({
  windowMs: 60 * 60_000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false,
  keyGenerator: (req) => (req as AuthRequest).user?.id ?? 'anonymous',
  validate: { keyGeneratorIpFallback: false },
  message: { error: { code: 'RATE_LIMITED', message: 'You can generate up to 10 plans per hour. Please try again later.' } },
});

// Brief — everyone on the project can read it, managers write
router.get('/brief', projectAccess('member'), PlannerController.getBrief);
router.put('/brief', projectAccess('manager'), PlannerController.saveBrief);

// Design screenshots
router.post('/brief/screenshots', projectAccess('manager'), uploadImages, PlannerController.uploadScreenshots);
router.get('/brief/screenshots/:sid/file', projectAccess('member'), PlannerController.getScreenshotFile);
router.put('/brief/screenshots/:sid', projectAccess('manager'), PlannerController.updateScreenshot);
router.delete('/brief/screenshots/:sid', projectAccess('manager'), PlannerController.deleteScreenshot);

// Plan generation, prompt-pack export, external JSON import and review — managers only
router.get('/prompt-pack', projectAccess('manager'), PlannerController.promptPack);
router.post('/import', projectAccess('manager'), PlannerController.importPlan);
router.post('/generate', projectAccess('manager'), generateLimiter, PlannerController.generate);
router.get('/runs', projectAccess('manager'), PlannerController.listRuns);
router.get('/runs/:runId', projectAccess('manager'), PlannerController.getRun);
router.post('/runs/:runId/apply', projectAccess('manager'), PlannerController.apply);
router.post('/runs/:runId/discard', projectAccess('manager'), PlannerController.discard);

export default router;
