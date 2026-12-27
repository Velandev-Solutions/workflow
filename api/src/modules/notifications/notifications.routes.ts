import { Router } from 'express';
import { NotificationsController } from './notifications.controller';
import { authenticate } from '../../shared/middleware/authenticate';

const router = Router();

router.use(authenticate);

router.get('/', NotificationsController.list);
router.get('/unread-count', NotificationsController.getUnreadCount);
router.post('/read-all', NotificationsController.markAllRead);
router.put('/:id/read', NotificationsController.markRead);
router.delete('/:id', NotificationsController.delete);

export default router;
