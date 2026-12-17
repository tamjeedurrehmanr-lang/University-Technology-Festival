import { getFestival } from '../services/festivalService.js';
import { getPublicEvent, listPublicEvents } from '../services/eventService.js';
import HttpError from '../utils/HttpError.js';

export async function festival(req, res) {
  res.json({ festival: await getFestival() });
}

export async function events(req, res) {
  res.json(await listPublicEvents(req.query));
}

export async function eventDetails(req, res) {
  const event = await getPublicEvent(req.params.id);
  if (!event) throw new HttpError(404, 'Published event not found.');
  res.json({ event });
}
