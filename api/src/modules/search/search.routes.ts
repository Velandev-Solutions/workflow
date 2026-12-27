import { Router } from 'express';
import { SearchController } from './search.controller';
import { authenticate } from '../../shared/middleware/authenticate';

const router = Router();

router.use(authenticate);

router.get('/', SearchController.search);

export default router;
