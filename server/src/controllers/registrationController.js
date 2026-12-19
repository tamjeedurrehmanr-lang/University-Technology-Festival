import {
  cancelEventRegistration,
  getEventRegistration,
  listMyRegistrations,
  registerForEvent
} from '../services/registrationService.js';
import { getConfirmedEntryUsage } from '../services/registrationStatsService.js';

export async function register(req, res) {
  const result = await registerForEvent(req.params.eventId, req.user.id);
  res.status(201).json(result);
}

export async function cancel(req, res) {
  const result = await cancelEventRegistration(req.params.eventId, req.user.id);
  res.json(result);
}

export async function status(req, res) {
  res.json(await getEventRegistration(req.params.eventId, req.user.id));
}

export async function myRegistrations(req, res) {
  const [registrations, allowance] = await Promise.all([
    listMyRegistrations(req.user.id),
    getConfirmedEntryUsage(req.user.id)
  ]);
  res.json({ registrations, allowance });
}
