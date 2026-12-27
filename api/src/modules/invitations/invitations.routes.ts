import { Router } from 'express';
import { InvitationsController } from './invitations.controller';
import { authenticate } from '../../shared/middleware/authenticate';
import { authorize } from '../../shared/middleware/authorize';

const router = Router();

// Public routes (no auth)
router.get('/accept/:token', InvitationsController.getAccept as any);
router.post('/accept/:token', InvitationsController.postAccept as any);

// Authenticated + owner/admin only
router.use(authenticate);
router.post('/', authorize(['owner', 'admin']), InvitationsController.create);
router.get('/', authorize(['owner', 'admin']), InvitationsController.list);
router.post('/:id/resend', authorize(['owner', 'admin']), InvitationsController.resend);
router.delete('/:id', authorize(['owner', 'admin']), InvitationsController.revoke);

export default router;
