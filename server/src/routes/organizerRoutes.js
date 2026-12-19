import { Router } from 'express';
import {
  createEvent,
  dashboard,
  deleteEvent,
  eventRegistrations,
  listEvents,
  publishEvent,
  unpublishEvent,
  updateEvent,
  withdrawRegistration
} from '../controllers/organizerController.js';
import { authenticate, allowRoles } from '../middleware/auth.js';
import { validateBody, schemas } from '../middleware/validation.js';
import { asyncRoute } from '../utils/asyncRoute.js';

const router = Router();
const organizerOnly = [authenticate, allowRoles('Organizer')];

router.get('/dashboard', ...organizerOnly, asyncRoute(dashboard));
router.get('/events', ...organizerOnly, asyncRoute(listEvents));
router.get('/events/:eventId/registrations', ...organizerOnly, asyncRoute(eventRegistrations));
router.post(
  '/events/:eventId/registrations/:registrationId/withdraw',
  ...organizerOnly,
  validateBody(schemas.organizerWithdrawal),
  asyncRoute(withdrawRegistration)
);
router.post('/events', ...organizerOnly, validateBody(schemas.eventCreate), asyncRoute(createEvent));
router.patch('/events/:id', ...organizerOnly, asyncRoute(updateEvent));
router.delete('/events/:id', ...organizerOnly, asyncRoute(deleteEvent));
router.post('/events/:id/publish', ...organizerOnly, asyncRoute(publishEvent));
router.post('/events/:id/unpublish', ...organizerOnly, asyncRoute(unpublishEvent));

export default router;
