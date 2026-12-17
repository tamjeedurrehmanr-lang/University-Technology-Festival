import { Router } from 'express';
import { dashboard } from '../controllers/participantController.js';
import { authenticate, allowRoles } from '../middleware/auth.js';
import { asyncRoute } from '../utils/asyncRoute.js';

const router = Router();
const participantOnly = [authenticate, allowRoles('Participant')];

router.get('/dashboard', ...participantOnly, asyncRoute(dashboard));

export default router;
