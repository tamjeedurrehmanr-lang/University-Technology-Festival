import { publicUser } from '../services/authService.js';
import { listParticipantEvents } from '../services/eventService.js';
import { updateParticipantProfile } from '../services/userService.js';
import { listMyRegistrations } from '../services/registrationService.js';
import { getConfirmedEntryUsage } from '../services/registrationStatsService.js';

export async function dashboard(req, res) {
  const [{ festival, events }, registrations, allowance] = await Promise.all([
    listParticipantEvents(),
    listMyRegistrations(req.user.id),
    getConfirmedEntryUsage(req.user.id)
  ]);
  res.json({ user: publicUser(req.user), festival, events, registrations, allowance });
}

export async function updateProfile(req, res) {
  const user = await updateParticipantProfile(req.user.id, req.body);
  res.json({ user });
}
