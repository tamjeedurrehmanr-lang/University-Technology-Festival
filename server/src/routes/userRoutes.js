import { Router } from 'express';
import { updateProfile } from '../controllers/participantController.js';
import { myRegistrations } from '../controllers/registrationController.js';
import { authenticate, allowRoles } from '../middleware/auth.js';
import { validateBody, schemas } from '../middleware/validation.js';
import { asyncRoute } from '../utils/asyncRoute.js';

const router = Router();

router.patch('/me', authenticate, allowRoles('Participant'), validateBody(schemas.profile), asyncRoute(updateProfile));
router.get('/my-registrations', authenticate, allowRoles('Participant'), asyncRoute(myRegistrations));

export default router;
