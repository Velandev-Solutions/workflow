import { Router, Request, Response, NextFunction } from 'express';
import multer from 'multer';
import rateLimit from 'express-rate-limit';
import { authenticate, AuthRequest } from '../middleware/authenticate';
import { projectAccess } from '../middleware/projectAccess';
import { PlannerController, MAX_SCREENSHOTS, MAX_SCREENSHOT_BYTES } from '../controllers/planner.controller';

// Mounted at /api/v1/projects/:id/planner
const router = Router({ mergeParams: true });
router.use(authenticate);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_SCREENSHOT_BYTES, files: MAX_SCREENSHOTS },
});

/** Turn multer's errors into 400s instead of letting them surface as 500s. */
function uploadImages(req: Request, res: Response, next: NextFunction) {
  upload.array('files', MAX_SCREENSHOTS)(req, res, (err: unknown) => {
    if (!err) return next();
    if (err instanceof multer.MulterError) {
      const message =
        err.code === 'LIMIT_FILE_SIZE'
          ? `Each image must be ${MAX_SCREENSHOT_BYTES / 1024 / 1024} MB or smaller.`
          : err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE'
            ? `Upload at most ${MAX_SCREENSHOTS} images at a time.`
            : 'Upload failed.';
      return res.status(400).json({ error: { code: 'UPLOAD_ERROR', message } });
    }
    next(err);
  });
}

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

// Plan generation and review — managers only (drafts can contain unreleased scope)
router.post('/generate', projectAccess('manager'), generateLimiter, PlannerController.generate);
router.get('/runs', projectAccess('manager'), PlannerController.listRuns);
router.get('/runs/:runId', projectAccess('manager'), PlannerController.getRun);
router.post('/runs/:runId/apply', projectAccess('manager'), PlannerController.apply);
router.post('/runs/:runId/discard', projectAccess('manager'), PlannerController.discard);

export default router;
