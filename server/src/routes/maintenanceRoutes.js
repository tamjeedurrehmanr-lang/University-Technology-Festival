import { Router } from 'express';
import { processClosures } from '../controllers/maintenanceController.js';
import { asyncRoute } from '../utils/asyncRoute.js';

const router = Router();

router.get('/close-events', asyncRoute(processClosures));

export default router;
