import { Router } from 'express';
import { cancel, register, status } from '../controllers/registrationController.js';
import { authenticate, allowRoles } from '../middleware/auth.js';
import { asyncRoute } from '../utils/asyncRoute.js';

const router = Router();
const participantOnly = [authenticate, allowRoles('Participant')];

router.get('/:eventId/registration', ...participantOnly, asyncRoute(status));
router.post('/:eventId/register', ...participantOnly, asyncRoute(register));
router.delete('/:eventId/register', ...participantOnly, asyncRoute(cancel));

export default router;
