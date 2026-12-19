import { Router } from 'express';
import { dashboard, events, eventRegistrations, publishEvent, updateFestival, createUser, users } from '../controllers/adminController.js';
import { authenticate, allowRoles } from '../middleware/auth.js';
import { validateBody, schemas } from '../middleware/validation.js';
import { asyncRoute } from '../utils/asyncRoute.js';

const router = Router();
const adminOnly = [authenticate, allowRoles('Admin')];

router.get('/dashboard', ...adminOnly, asyncRoute(dashboard));
router.get('/events', ...adminOnly, asyncRoute(events));
router.get('/events/:eventId/registrations', ...adminOnly, asyncRoute(eventRegistrations));
router.post('/events/:id/publish', ...adminOnly, asyncRoute(publishEvent));
router.put('/festival', ...adminOnly, validateBody(schemas.festival), asyncRoute(updateFestival));
router.post('/users', ...adminOnly, validateBody(schemas.staffUser), asyncRoute(createUser));
router.get('/users', ...adminOnly, asyncRoute(users));

export default router;
