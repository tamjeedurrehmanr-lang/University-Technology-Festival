import { Router } from 'express';
import { dashboard, events, eventRegistrations, publishEvent, updateFestival, createUser, users } from '../controllers/adminController.js';
import { authenticate, allowRoles } from '../middleware/auth.js';
import { validateBody, schemas } from '../middleware/validation.js';
import { asyncRoute } from '../utils/asyncRoute.js';
import {
  adminAppealDecision,
  adminCancelEvent,
  adminAudit,
  adminPaymentDecision,
  adminRefund,
  adminReport,
  adminVenue,
  adminVenues
} from '../controllers/p07Controller.js';

const router = Router();
const adminOnly = [authenticate, allowRoles('Admin')];

router.get('/dashboard', ...adminOnly, asyncRoute(dashboard));
router.get('/events', ...adminOnly, asyncRoute(events));
router.get('/events/:eventId/registrations', ...adminOnly, asyncRoute(eventRegistrations));
router.post('/events/:id/publish', ...adminOnly, asyncRoute(publishEvent));
router.post('/events/:id/cancel', ...adminOnly, asyncRoute(adminCancelEvent));
router.put('/festival', ...adminOnly, validateBody(schemas.festival), asyncRoute(updateFestival));
router.post('/users', ...adminOnly, validateBody(schemas.staffUser), asyncRoute(createUser));
router.get('/users', ...adminOnly, asyncRoute(users));
router.get('/venues', ...adminOnly, asyncRoute(adminVenues));
router.post('/venues', ...adminOnly, asyncRoute(adminVenues));
router.patch('/venues/:id', ...adminOnly, asyncRoute(adminVenue));
router.post('/payments/:paymentId/decision', ...adminOnly, asyncRoute(adminPaymentDecision));
router.post('/invoices/:invoiceId/refunds', ...adminOnly, asyncRoute(adminRefund));
router.get('/audit', ...adminOnly, asyncRoute(adminAudit));
router.get('/reports/financial', ...adminOnly, asyncRoute(adminReport));
router.post('/appeals/:appealId/decision', ...adminOnly, asyncRoute(adminAppealDecision));

export default router;
