import { Router } from 'express';
import { identity } from '../controllers/judgeController.js';
import { authenticate, allowRoles } from '../middleware/auth.js';
import { asyncRoute } from '../utils/asyncRoute.js';
import { judgeCompetitions, judgeDraft, judgeSubmit } from '../controllers/p07Controller.js';

const router = Router();

router.get('/me', authenticate, allowRoles('Judge'), identity);
router.get('/competitions', authenticate, allowRoles('Judge'), asyncRoute(judgeCompetitions));
router.put('/competitions/:eventId/teams/:teamId/draft', authenticate, allowRoles('Judge'), asyncRoute(judgeDraft));
router.post('/competitions/:eventId/teams/:teamId/evaluations', authenticate, allowRoles('Judge'), asyncRoute(judgeSubmit));

export default router;
