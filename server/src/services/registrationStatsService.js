import mongoose from 'mongoose';
import Registration from '../models/Registration.js';
import { MAX_CONFIRMED_ENTRIES_PER_PARTICIPANT } from '../utils/registrationRules.js';

const emptyCounts = () => ({
  confirmedCount: 0,
  waitingListCount: 0,
  registrationHistoryCount: 0
});

export async function getRegistrationCountsByEvent(eventIds, session) {
  const ids = [...new Set(eventIds.map((id) => String(id)))];
  if (!ids.length) return new Map();
  const eventObjectIds = ids.map((id) => new mongoose.Types.ObjectId(id));
  const aggregate = Registration.aggregate([
    {
      $match: {
        event: { $in: eventObjectIds }
      }
    },
    {
      $group: {
        _id: '$event',
        confirmedCount: {
          $sum: {
            $cond: [
              {
                $or: [
                  { $eq: ['$status', 'Confirmed'] },
                  {
                    $and: [
                      { $eq: [{ $type: '$status' }, 'missing'] },
                      { $eq: ['$registrationStatus', 'Registered'] }
                    ]
                  }
                ]
              },
              1,
              0
            ]
          }
        },
        waitingListCount: {
          $sum: { $cond: [{ $eq: ['$status', 'Waiting List'] }, 1, 0] }
        },
        registrationHistoryCount: { $sum: 1 }
      }
    }
  ]);
  if (session) aggregate.session(session);
  const rows = await aggregate.exec();
  const counts = new Map(ids.map((id) => [id, emptyCounts()]));
  for (const row of rows) {
    counts.set(String(row._id), {
      confirmedCount: row.confirmedCount,
      waitingListCount: row.waitingListCount,
      registrationHistoryCount: row.registrationHistoryCount
    });
  }
  return counts;
}

export async function getRegistrationCountsForEvent(eventId, session) {
  const counts = await getRegistrationCountsByEvent([eventId], session);
  return counts.get(String(eventId)) || emptyCounts();
}

export async function getConfirmedEntryUsage(participantId, session) {
  let query = Registration.countDocuments({
    $or: [
      { status: 'Confirmed', participant: participantId },
      { status: 'Confirmed', 'originalTeamRoster.participant': participantId },
      { status: { $exists: false }, registrationStatus: 'Registered', user: participantId }
    ]
  });
  if (session) query = query.session(session);
  const confirmedCount = await query;
  return {
    confirmedCount,
    limit: MAX_CONFIRMED_ENTRIES_PER_PARTICIPANT,
    remaining: Math.max(0, MAX_CONFIRMED_ENTRIES_PER_PARTICIPANT - confirmedCount)
  };
}
