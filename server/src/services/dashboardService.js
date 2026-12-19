import Event from '../models/Event.js';
import { eventState } from '../utils/festival.js';
import { getFestival } from './festivalService.js';
import { getRoleCounts } from './userService.js';
import { getRegistrationCountsByEvent } from './registrationStatsService.js';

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
  const registrationCounts = await getRegistrationCountsByEvent(events.map((event) => event._id));
  const eventCounts = { draft: 0, published: 0, Upcoming: 0, Open: 0, Closed: 0 };
  const registrationStats = {
    confirmedCount: 0,
    waitingListCount: 0,
    historyCount: 0,
    capacity: 0,
    availableSeats: 0
  };
  events.forEach((event) => {
    eventCounts[event.status] += 1;
    if (event.status === 'published') eventCounts[eventState(event, festival?.festivalClock || new Date(0))] += 1;
    const counts = registrationCounts.get(String(event._id));
    if (counts) {
      registrationStats.confirmedCount += counts.confirmedCount;
      registrationStats.waitingListCount += counts.waitingListCount;
      registrationStats.historyCount += counts.registrationHistoryCount;
      if (event.status === 'published') {
        registrationStats.capacity += event.capacity;
        registrationStats.availableSeats += Math.max(0, event.capacity - counts.confirmedCount);
      }
    }
  });
  return { festival, userCounts, eventCounts, registrationStats };
}
