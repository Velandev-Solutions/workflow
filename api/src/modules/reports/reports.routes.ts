import { Router } from 'express';
import { ReportsController } from './reports.controller';
import { authenticate } from '../../shared/middleware/authenticate';

const router = Router({ mergeParams: true });

router.use(authenticate);

router.get('/summary', ReportsController.summary);
router.get('/burndown', ReportsController.burndown);
router.get('/velocity', ReportsController.velocity);
router.get('/time', ReportsController.time);

export default router;
