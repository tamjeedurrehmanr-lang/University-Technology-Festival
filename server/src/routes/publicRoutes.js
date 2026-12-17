import { Router } from 'express';
import { eventDetails, events, festival } from '../controllers/publicController.js';
import { asyncRoute } from '../utils/asyncRoute.js';

const router = Router();

router.get('/festival', asyncRoute(festival));
router.get('/events', asyncRoute(events));
router.get('/events/:id', asyncRoute(eventDetails));

export default router;
