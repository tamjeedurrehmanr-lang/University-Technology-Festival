import { Router } from 'express';
import * as controller from '../controllers/notificationController.js';
import { authenticate } from '../middleware/auth.js';
import { asyncRoute } from '../utils/asyncRoute.js';

const router = Router();

router.use(authenticate);
router.get('/unread-count', asyncRoute(controller.unreadCount));
router.get('/', asyncRoute(controller.list));
router.patch('/read-all', asyncRoute(controller.markAllRead));
router.patch('/:notificationId/read', asyncRoute(controller.markRead));

export default router;
