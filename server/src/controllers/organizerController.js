import { getOrganizerDashboard } from '../services/dashboardService.js';
import {
  createOrganizerEvent,
  deleteOrganizerEvent,
  listOrganizerEvents,
  publishOrganizerEvent,
  unpublishOrganizerEvent,
  updateOrganizerEvent
} from '../services/eventService.js';
import { publicUser } from '../services/authService.js';
import {
  listOrganizerEventRegistrations,
  withdrawOrganizerRegistration
} from '../services/organizerRegistrationService.js';

export async function dashboard(req, res) {
  res.json({ user: publicUser(req.user), ...(await getOrganizerDashboard(req.user)) });
}

export async function listEvents(req, res) {
  res.json({ events: await listOrganizerEvents(req.user.id, req.query.search) });
}

export async function createEvent(req, res) {
  const event = await createOrganizerEvent(req.body, req.user.id);
  res.status(201).json({ event });
}

export async function updateEvent(req, res) {
  const event = await updateOrganizerEvent(req.params.id, req.user.id, req.body);
  res.json({ event });
}

export async function deleteEvent(req, res) {
  const { eventId } = await deleteOrganizerEvent(req.params.id, req.user.id);
  res.json({ eventId, message: 'Event deleted successfully.' });
}

export async function publishEvent(req, res) {
  res.json({ event: await publishOrganizerEvent(req.params.id, req.user.id) });
}

export async function unpublishEvent(req, res) {
  res.json({ event: await unpublishOrganizerEvent(req.params.id, req.user.id) });
}

export async function eventRegistrations(req, res) {
  res.json(await listOrganizerEventRegistrations(req.params.eventId, req.user.id));
}

export async function withdrawRegistration(req, res) {
  res.json(await withdrawOrganizerRegistration(
    req.params.eventId,
    req.params.registrationId,
    req.user.id,
    req.body
  ));
}
