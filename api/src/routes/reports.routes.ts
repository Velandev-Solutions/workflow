import { Router } from 'express';
import { ReportsController } from '../controllers/reports.controller';
import { authenticate } from '../middleware/authenticate';

const router = Router({ mergeParams: true });

router.use(authenticate);

router.get('/summary', ReportsController.summary);
router.get('/burndown', ReportsController.burndown);
router.get('/velocity', ReportsController.velocity);
router.get('/time', ReportsController.time);

export default router;
