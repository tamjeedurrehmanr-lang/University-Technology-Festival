import { Router } from 'express';
import * as controller from '../controllers/teamController.js';
import { authenticate, allowRoles } from '../middleware/auth.js';
import { asyncRoute } from '../utils/asyncRoute.js';

const router = Router();
const participantOnly = [authenticate, allowRoles('Participant')];

router.get('/', ...participantOnly, asyncRoute(controller.mine));
router.post('/', ...participantOnly, asyncRoute(controller.create));
router.get('/:teamId/invitations', ...participantOnly, asyncRoute(controller.pendingInvitations));
router.post('/:teamId/invitations', ...participantOnly, asyncRoute(controller.sendInvitation));
router.get('/:teamId/registration', ...participantOnly, asyncRoute(controller.registrationStatus));
router.post('/:teamId/register', ...participantOnly, asyncRoute(controller.submitRegistration));
router.delete('/:teamId/register', ...participantOnly, asyncRoute(controller.withdrawRegistration));
router.post('/:teamId/leave', ...participantOnly, asyncRoute(controller.leave));
router.patch('/:teamId/captain', ...participantOnly, asyncRoute(controller.transferCaptain));
router.get('/:teamId', ...participantOnly, asyncRoute(controller.details));

export default router;
