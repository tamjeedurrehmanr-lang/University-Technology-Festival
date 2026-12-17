import Event from '../models/Event.js';
import { eventState } from '../utils/festival.js';
import { getFestival } from './festivalService.js';
import { getRoleCounts } from './userService.js';

export async function getOrganizerDashboard(user) {
  const [festival, events] = await Promise.all([
    getFestival(),
    Event.find({ organizer: user.id })
  ]);
  const counts = { draft: 0, published: 0, Upcoming: 0, Open: 0, Closed: 0 };
  for (const event of events) {
    counts[event.status] += 1;
    if (event.status === 'published') counts[eventState(event, festival?.festivalClock || new Date(0))] += 1;
  }
  return { festival, counts };
}

export async function getAdminDashboard() {
  const [festival, userCounts, events] = await Promise.all([
    getFestival(),
    getRoleCounts(),
    Event.find()
  ]);
  const eventCounts = { draft: 0, published: 0, Upcoming: 0, Open: 0, Closed: 0 };
  events.forEach((event) => {
    eventCounts[event.status] += 1;
    if (event.status === 'published') eventCounts[eventState(event, festival?.festivalClock || new Date(0))] += 1;
  });
  return { festival, userCounts, eventCounts };
}
