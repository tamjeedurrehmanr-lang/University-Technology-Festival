import { Router } from 'express';
import { currentUser, login, register } from '../controllers/authController.js';
import { authenticate } from '../middleware/auth.js';
import { validateBody, schemas } from '../middleware/validation.js';
import { asyncRoute } from '../utils/asyncRoute.js';

const router = Router();

router.post('/register', validateBody(schemas.registration), asyncRoute(register));
router.post('/login', validateBody(schemas.login), asyncRoute(login));
router.get('/me', authenticate, currentUser);

export default router;
