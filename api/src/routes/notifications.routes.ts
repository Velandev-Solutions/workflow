import { Router } from 'express';
import { NotificationsController } from '../controllers/notifications.controller';
import { authenticate } from '../middleware/authenticate';

const router = Router();

router.use(authenticate);

router.get('/', NotificationsController.list);
router.get('/unread-count', NotificationsController.getUnreadCount);
router.post('/read-all', NotificationsController.markAllRead);
router.put('/:id/read', NotificationsController.markRead);
router.delete('/:id', NotificationsController.delete);

export default router;
