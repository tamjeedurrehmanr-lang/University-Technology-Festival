import { getAdminDashboard } from '../services/dashboardService.js';
import { listAdminEvents, publishAdminEvent } from '../services/eventService.js';
import { updateFestivalSettings } from '../services/festivalService.js';
import { createStaffUser, listUsers } from '../services/userService.js';
import { listAdminEventRegistrations } from '../services/organizerRegistrationService.js';

export async function dashboard(req, res) {
  res.json(await getAdminDashboard());
}

export async function events(req, res) {
  res.json({ events: await listAdminEvents() });
}

export async function publishEvent(req, res) {
  res.json({ event: await publishAdminEvent(req.params.id) });
}

export async function updateFestival(req, res) {
  res.json({ festival: await updateFestivalSettings(req.body) });
}

export async function createUser(req, res) {
  const user = await createStaffUser(req.body);
  res.status(201).json({ user });
}

export async function users(req, res) {
  res.json({ users: await listUsers(req.query) });
}

export async function eventRegistrations(req, res) {
  res.json(await listAdminEventRegistrations(req.params.eventId));
}
