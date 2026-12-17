import {
  cancelEventRegistration,
  getEventRegistration,
  listMyRegistrations,
  registerForEvent
} from '../services/registrationService.js';

export async function register(req, res) {
  const result = await registerForEvent(req.params.eventId, req.user.id);
  res.status(201).json({ ...result, message: 'You have successfully registered for this event!' });
}

export async function cancel(req, res) {
  const result = await cancelEventRegistration(req.params.eventId, req.user.id);
  res.json({ ...result, message: 'Your event registration has been cancelled successfully.' });
}

export async function status(req, res) {
  res.json(await getEventRegistration(req.params.eventId, req.user.id));
}

export async function myRegistrations(req, res) {
  res.json({ registrations: await listMyRegistrations(req.user.id) });
}
