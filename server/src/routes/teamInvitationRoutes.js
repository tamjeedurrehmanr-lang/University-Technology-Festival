import { Router } from 'express';
import {
  acceptInvitation,
  declineInvitation,
  receivedInvitations,
  revokeInvitation
} from '../controllers/teamController.js';
import { authenticate, allowRoles } from '../middleware/auth.js';
import { asyncRoute } from '../utils/asyncRoute.js';

const router = Router();
const participantOnly = [authenticate, allowRoles('Participant')];

router.get('/received', ...participantOnly, asyncRoute(receivedInvitations));
router.post('/:invitationId/accept', ...participantOnly, asyncRoute(acceptInvitation));
router.post('/:invitationId/decline', ...participantOnly, asyncRoute(declineInvitation));
router.delete('/:invitationId', ...participantOnly, asyncRoute(revokeInvitation));

export default router;
