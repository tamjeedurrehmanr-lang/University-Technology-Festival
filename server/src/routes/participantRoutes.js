import { Router } from 'express';
import { dashboard } from '../controllers/participantController.js';
import { authenticate, allowRoles } from '../middleware/auth.js';
import { asyncRoute } from '../utils/asyncRoute.js';
import { participantAppeal, participantPayment, participantStatement } from '../controllers/p07Controller.js';

const router = Router();
const participantOnly = [authenticate, allowRoles('Participant')];

router.get('/dashboard', ...participantOnly, asyncRoute(dashboard));
router.post('/entries/:entryId/payments', ...participantOnly, asyncRoute(participantPayment));
router.get('/entries/:entryId/statement', ...participantOnly, asyncRoute(participantStatement));
router.post('/events/:eventId/teams/:teamId/appeals', ...participantOnly, asyncRoute(participantAppeal));

export default router;
