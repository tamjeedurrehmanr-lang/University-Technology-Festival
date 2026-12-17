import { Router } from 'express';
import authRoutes from './authRoutes.js';
import publicRoutes from './publicRoutes.js';
import participantRoutes from './participantRoutes.js';
import userRoutes from './userRoutes.js';
import organizerRoutes from './organizerRoutes.js';
import adminRoutes from './adminRoutes.js';
import judgeRoutes from './judgeRoutes.js';
import registrationRoutes from './registrationRoutes.js';

const router = Router();

router.use('/auth', authRoutes);
router.use('/public', publicRoutes);
router.use('/participant', participantRoutes);
router.use('/users', userRoutes);
router.use('/organizer', organizerRoutes);
router.use('/admin', adminRoutes);
router.use('/judge', judgeRoutes);
router.use('/events', registrationRoutes);

export default router;
