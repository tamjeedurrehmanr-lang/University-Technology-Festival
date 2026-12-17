import { Router } from 'express';
import { identity } from '../controllers/judgeController.js';
import { authenticate, allowRoles } from '../middleware/auth.js';

const router = Router();

router.get('/me', authenticate, allowRoles('Judge'), identity);

export default router;
