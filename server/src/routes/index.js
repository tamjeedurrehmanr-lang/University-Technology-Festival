import { Router } from 'express';
import authRoutes from './authRoutes.js';
import publicRoutes from './publicRoutes.js';
import participantRoutes from './participantRoutes.js';
import userRoutes from './userRoutes.js';
import organizerRoutes from './organizerRoutes.js';
import adminRoutes from './adminRoutes.js';
import judgeRoutes from './judgeRoutes.js';
import registrationRoutes from './registrationRoutes.js';
import teamRoutes from './teamRoutes.js';
import teamInvitationRoutes from './teamInvitationRoutes.js';
import notificationRoutes from './notificationRoutes.js';
import maintenanceRoutes from './maintenanceRoutes.js';

const router = Router();

router.use('/auth', authRoutes);
router.use('/public', publicRoutes);
router.use('/participant', participantRoutes);
router.use('/users', userRoutes);
router.use('/organizer', organizerRoutes);
router.use('/admin', adminRoutes);
router.use('/judge', judgeRoutes);
router.use('/events', registrationRoutes);
router.use('/teams', teamRoutes);
router.use('/team-invitations', teamInvitationRoutes);
router.use('/notifications', notificationRoutes);
router.use('/maintenance', maintenanceRoutes);

export default router;
