import { Router } from 'express';
import { UsersController } from './users.controller';
import { authenticate } from '../../shared/middleware/authenticate';
import { authorize } from '../../shared/middleware/authorize';

const router = Router();

router.use(authenticate);

// All authenticated users
router.get('/me', UsersController.me);
router.put('/me', UsersController.updateMe);
router.put('/me/password', UsersController.changePassword);
router.get('/search', UsersController.search);
router.get('/', UsersController.list);

// Admin-only (owner or admin org role)
router.post('/', authorize(['owner', 'admin']), UsersController.createUser);
router.get('/admin/stats', authorize(['owner', 'admin']), UsersController.orgStats);
router.put('/:userId/role', authorize(['owner', 'admin']), UsersController.updateOrgRole);
router.put('/:userId/active', authorize(['owner', 'admin']), UsersController.setActive);

export default router;
