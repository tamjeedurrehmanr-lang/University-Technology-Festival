import { publicUser } from '../services/authService.js';
import { listParticipantEvents } from '../services/eventService.js';
import { updateParticipantProfile } from '../services/userService.js';
import { listMyRegistrations } from '../services/registrationService.js';

export async function dashboard(req, res) {
  const [{ festival, events }, registrations] = await Promise.all([
    listParticipantEvents(),
    listMyRegistrations(req.user.id)
  ]);
  res.json({ user: publicUser(req.user), festival, events, registrations });
}

export async function updateProfile(req, res) {
  const user = await updateParticipantProfile(req.user.id, req.body);
  res.json({ user });
}
