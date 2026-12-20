import mongoose from 'mongoose';
import Venue from '../models/Venue.js';
import Event from '../models/Event.js';
import Registration from '../models/Registration.js';
import Invoice from '../models/Invoice.js';
import PaymentSubmission from '../models/PaymentSubmission.js';
import RefundInstallment from '../models/RefundInstallment.js';
import Attendance from '../models/Attendance.js';
import JudgeAssignment from '../models/JudgeAssignment.js';
import Evaluation from '../models/Evaluation.js';
import ResultPublication from '../models/ResultPublication.js';
import Appeal from '../models/Appeal.js';
import AuditLog from '../models/AuditLog.js';
import Team from '../models/Team.js';
import User from '../models/User.js';
import TeamInvitation from '../models/TeamInvitation.js';
import Notification from '../models/Notification.js';
import HttpError from '../utils/HttpError.js';
import { getFestival } from './festivalService.js';
import { roundHalfUp, submitPayment, decidePayment, addRefundInstallment } from './financialService.js';

function festivalTimestamp() {
  return new Date();
}

async function audit({ event, actionType, actor, actorLabel = 'System', before = null, after = null, entry = null, idempotencyKey = null }) {
  return AuditLog.create({
    event: event || null,
    actionType,
    actor: actor || null,
    actorLabel,
    festivalTimestamp: festivalTimestamp(),
    before,
    after,
    entry,
    idempotencyKey
  });
}

export async function listVenues() {
  return Venue.find().sort({ code: 1 });
}

export async function createVenue(data, actorId) {
  const code = String(data.code || '').trim().toUpperCase();
  const name = String(data.name || '').trim();
  const capacity = Number(data.capacity);
  if (!/^[A-Z0-9]+$/.test(code)) throw new HttpError(400, 'Venue code must use uppercase letters and digits.');
  if (!name || name.length > 120) throw new HttpError(400, 'Venue name must contain 1–120 characters.');
  if (!Number.isInteger(capacity) || capacity < 1) throw new HttpError(400, 'Venue capacity must be a positive integer.');
  try {
    const venue = await Venue.create({ code, name, capacity });
    await audit({ actionType: 'VenueCreated', actor: actorId, actorLabel: 'Admin', after: venue.toObject() });
    return venue;
  } catch (error) {
    if (error.code === 11000) throw new HttpError(409, 'A venue with this code already exists.');
    throw error;
  }
}

export async function updateVenue(id, changes, actorId) {
  const venue = await Venue.findById(id);
  if (!venue) throw new HttpError(404, 'Venue not found.');
  const before = venue.toObject();
  const name = changes.name === undefined ? venue.name : String(changes.name).trim();
  const capacity = changes.capacity === undefined ? venue.capacity : Number(changes.capacity);
  if (!name || name.length > 120) throw new HttpError(400, 'Venue name must contain 1–120 characters.');
  if (!Number.isInteger(capacity) || capacity < 1) throw new HttpError(400, 'Venue capacity must be a positive integer.');

  const allocations = await Event.find({ venueId: venue._id, status: 'published', scheduleAllocated: true });
  for (const event of allocations) {
    const requiredSeats = event.format === 'Workshop'
      ? event.capacity
      : event.capacity * 4;
    if (requiredSeats > capacity) {
      throw new HttpError(409, `Capacity reduction would invalidate the allocation for ${event.code}.`);
    }
  }
  venue.name = name;
  venue.capacity = capacity;
  await venue.save();
  await audit({ actionType: 'VenueUpdated', actor: actorId, actorLabel: 'Admin', before, after: venue.toObject() });
  return venue;
}

function validHalfHourTime(value) {
  if (!/^([01]\d|2[0-3]):(00|30)$/.test(value)) return false;
  const [hours, minutes] = value.split(':').map(Number);
  return hours * 60 + minutes >= 9 * 60 && hours * 60 + minutes <= 18 * 60;
}

function timeToMinutes(value) {
  const [hours, minutes] = value.split(':').map(Number);
  return hours * 60 + minutes;
}

export async function scheduleEvent(eventId, organizerId, data) {
  const event = await Event.findOne({ _id: eventId, organizer: organizerId });
  if (!event) throw new HttpError(404, 'Owned event not found.');
  if (event.status !== 'published') throw new HttpError(409, 'Only published events can be scheduled.');
  if (!data.venueId) throw new HttpError(400, 'A venue is required.');
  if (!validHalfHourTime(data.startTime) || !validHalfHourTime(data.endTime)) {
    throw new HttpError(400, 'Session times must use 09:00–18:00 and start/end on the hour or half-hour.');
  }
  if (timeToMinutes(data.endTime) <= timeToMinutes(data.startTime)) {
    throw new HttpError(400, 'Session end time must be after start time.');
  }
  const festival = await getFestival();
  if (!festival) throw new HttpError(409, 'Festival settings are not configured.');
  const startDate = new Date(`${festival.startDate}T00:00:00.000Z`);
  const eventDay = new Date(`${data.festivalDay}T00:00:00.000Z`);
  const endDate = new Date(startDate);
  endDate.setUTCDate(endDate.getUTCDate() + 2);
  if (Number.isNaN(eventDay.getTime()) || eventDay < startDate || eventDay > endDate) {
    throw new HttpError(400, 'Festival day must fall within the three festival days.');
  }
  const venue = await Venue.findOne({ _id: data.venueId, status: 'Active' });
  if (!venue) throw new HttpError(404, 'Active venue not found.');
  const requiredSeats = event.format === 'Workshop' ? event.capacity : event.capacity * 4;
  if (venue.capacity < requiredSeats) throw new HttpError(409, 'The venue does not have enough seats for this event.');

  if (data.sessionVersion !== undefined && Number(data.sessionVersion) !== event.sessionVersion) {
    throw new HttpError(409, 'The schedule changed after this page was loaded. Refresh and retry.');
  }
  const conflicts = await Event.find({
    _id: { $ne: event._id },
    venueId: venue._id,
    eventDate: data.festivalDay,
    scheduleAllocated: true
  });
  for (const conflict of conflicts) {
    if (timeToMinutes(data.startTime) < timeToMinutes(conflict.eventEndTime) &&
        timeToMinutes(data.endTime) > timeToMinutes(conflict.eventStartTime)) {
      throw new HttpError(409, `Venue is already booked by ${conflict.code} for an overlapping session.`);
    }
  }

  const before = event.toObject();
  event.venueId = venue._id;
  event.venue = venue.name;
  event.eventDate = data.festivalDay;
  event.eventStartTime = data.startTime;
  event.eventEndTime = data.endTime;
  event.scheduleAllocated = true;
  event.sessionVersion += 1;
  event.scheduleLockedAt = event.scheduleLockedAt || festivalTimestamp();
  await event.save();
  await audit({
    event: event._id,
    actionType: event.scheduleAllocated ? 'EventScheduleChanged' : 'EventScheduled',
    actor: organizerId,
    actorLabel: 'Organizer',
    before,
    after: event.toObject()
  });
  return event;
}

export async function getEventSchedule(eventId, organizerId) {
  const query = organizerId ? { _id: eventId, organizer: organizerId } : { _id: eventId };
  const event = await Event.findOne(query).populate('venueId');
  if (!event) throw new HttpError(404, 'Event not found.');
  return {
    eventId: event._id,
    sessionVersion: event.sessionVersion,
    scheduleAllocated: event.scheduleAllocated,
    venue: event.venueId,
    festivalDay: event.eventDate,
    startTime: event.eventStartTime,
    endTime: event.eventEndTime
  };
}

export async function submitEntryPayment(entryId, submittedBy, data) {
  return submitPayment(entryId, submittedBy, data.paymentReference, data.submittedAmount, data.idempotencyKey);
}

export async function verifyOrRejectPayment(paymentId, data, adminId) {
  const result = await decidePayment(paymentId, data.decision, data.rejectionReason, adminId);
  await audit({
    event: result.invoice.event,
    actionType: data.decision === 'Verified' ? 'PaymentVerified' : 'PaymentRejected',
    actor: adminId,
    actorLabel: 'Admin',
    entry: result.payment.entry,
    after: { paymentStatus: result.payment.status, verifiedAmount: result.payment.verifiedAmount }
  });
  return result;
}

export async function refundEntry(invoiceId, transactionId, amount, adminId) {
  const result = await addRefundInstallment(invoiceId, transactionId, amount, adminId);
  await audit({
    event: result.invoice.event,
    actionType: 'RefundInstallment',
    actor: adminId,
    actorLabel: 'Admin',
    entry: result.invoice.entry,
    after: result.installment.toObject()
  });
  return result;
}

export async function openAttendance(eventId, organizerId) {
  const event = await Event.findOne({ _id: eventId, organizer: organizerId });
  if (!event || !event.scheduleAllocated) throw new HttpError(409, 'Attendance requires an allocated schedule.');
  const existing = await Attendance.findOne({ event: event._id });
  if (existing) return existing;
  const confirmed = await Registration.find({
    event: event._id,
    status: 'Confirmed',
    activeEntry: true
  });
  const rosterSnapshot = [];
  for (const entry of confirmed) {
    const participantIds = entry.entryType === 'Team'
      ? (entry.originalTeamRoster || []).map((member) => member.participant)
      : [entry.participant || entry.user];
    for (const participant of participantIds) {
      if (participant) rosterSnapshot.push({ participant, entry: entry._id, decision: null });
    }
  }
  const attendance = await Attendance.create({
    event: event._id,
    openedAt: festivalTimestamp(),
    openedBy: organizerId,
    venueSnapshot: event.venueId,
    sessionSnapshot: { festivalDay: event.eventDate, startTime: event.eventStartTime, endTime: event.eventEndTime },
    rosterSnapshot,
    status: 'Open'
  });
  await audit({ event: event._id, actionType: 'AttendanceOpened', actor: organizerId, actorLabel: 'Organizer', after: attendance.toObject() });
  return attendance;
}

export async function setAttendanceDecision(attendanceId, participantId, decision, organizerId) {
  const attendance = await Attendance.findById(attendanceId);
  if (!attendance) throw new HttpError(404, 'Attendance record not found.');
  if (attendance.status === 'Final') throw new HttpError(409, 'Final attendance cannot be edited.');
  const event = await Event.findById(attendance.event);
  if (!event || String(event.organizer) !== String(organizerId)) throw new HttpError(403, 'Only the event organizer may update attendance.');
  if (!['Present', 'Absent'].includes(decision)) throw new HttpError(400, 'Attendance decision must be Present or Absent.');
  const member = attendance.rosterSnapshot.find((item) => String(item.participant) === String(participantId));
  if (!member) throw new HttpError(404, 'Participant is not in the locked attendance roster.');
  if (decision === 'Present') {
    const invoice = await Invoice.findOne({ entry: member.entry });
    if (!invoice || invoice.status !== 'Settled') throw new HttpError(409, 'Only members belonging to fully settled entries can be marked present.');
  }
  member.decision = decision;
  await attendance.save();
  return attendance;
}

export async function finalizeAttendance(attendanceId, organizerId) {
  const attendance = await Attendance.findById(attendanceId);
  if (!attendance) throw new HttpError(404, 'Attendance record not found.');
  if (attendance.status === 'Final') return attendance;
  const event = await Event.findById(attendance.event);
  if (!event || String(event.organizer) !== String(organizerId)) throw new HttpError(403, 'Only the event organizer may finalize attendance.');
  if (attendance.rosterSnapshot.some((member) => !member.decision)) {
    throw new HttpError(409, 'Every confirmed member must receive a Present or Absent decision.');
  }
  attendance.status = 'Final';
  attendance.finalizedAt = festivalTimestamp();
  attendance.finalizedBy = organizerId;
  await attendance.save();
  await audit({ event: attendance.event, actionType: 'AttendanceFinalized', actor: organizerId, actorLabel: 'Organizer', after: attendance.toObject() });
  return attendance;
}

export async function assignCompetitionJudges(eventId, organizerId, judgeIds) {
  const event = await Event.findOne({ _id: eventId, organizer: organizerId });
  if (!event) throw new HttpError(404, 'Owned event not found.');
  if (event.format !== 'Competition') throw new HttpError(400, 'Judges can only be assigned to competitions.');
  if (!Array.isArray(judgeIds) || judgeIds.length !== 3 || new Set(judgeIds.map(String)).size !== 3) {
    throw new HttpError(400, 'Exactly three distinct judges are required.');
  }
  const judges = await User.find({ _id: { $in: judgeIds }, role: 'Judge', status: { $in: ['Active', null] } });
  if (judges.length !== 3) throw new HttpError(400, 'Every judge assignment must reference an active Judge account.');
  const existing = await JudgeAssignment.find({ event: event._id });
  if (existing.length && existing.some((assignment) => assignment.fixedAt)) {
    throw new HttpError(409, 'Judge assignments are fixed after the first evaluation submission.');
  }
  await JudgeAssignment.deleteMany({ event: event._id });
  const assignments = await JudgeAssignment.insertMany(judgeIds.map((judge) =>
    ({ event: event._id, judge, assignedBy: organizerId })
  ));
  await audit({ event: event._id, actionType: 'JudgeAssignmentsChanged', actor: organizerId, actorLabel: 'Organizer', after: { judgeIds: judgeIds.map(String) } });
  return assignments;
}

export async function listJudgeCompetitions(judgeId) {
  const assignments = await JudgeAssignment.find({ judge: judgeId }).populate('event');
  return assignments.map((assignment) => assignment.event).filter(Boolean);
}

export async function saveEvaluationDraft(eventId, teamId, judgeId, draft) {
  const assignment = await JudgeAssignment.findOne({ event: eventId, judge: judgeId });
  if (!assignment) throw new HttpError(403, 'You are not assigned to this competition.');
  let evaluation = await Evaluation.findOne({ event: eventId, team: teamId, judge: judgeId });
  if (!evaluation) evaluation = new Evaluation({ event: eventId, team: teamId, judge: judgeId });
  if (evaluation.locked) throw new HttpError(409, 'Ordinary evaluation edits are locked after result publication.');
  for (const criterion of ['design', 'execution', 'impact']) {
    if (draft[criterion] !== undefined) {
      const value = draft[criterion] === null ? null : Number(draft[criterion]);
      if (value !== null && (!Number.isInteger(value) || value < 0 || value > 100)) {
        throw new HttpError(400, 'Evaluation scores must be whole numbers from 0 to 100.');
      }
      evaluation.draft[criterion] = value;
    }
  }
  await evaluation.save();
  return evaluation;
}

export async function submitEvaluation(eventId, teamId, judgeId) {
  const assignment = await JudgeAssignment.findOne({ event: eventId, judge: judgeId });
  if (!assignment) throw new HttpError(403, 'You are not assigned to this competition.');
  const event = await Event.findById(eventId);
  if (!event || event.format !== 'Competition') throw new HttpError(404, 'Competition not found.');
  const team = await Team.findById(teamId);
  if (!team) throw new HttpError(404, 'Team not found.');

  const attendance = await Attendance.findOne({ event: eventId, status: 'Final' });
  if (!attendance) throw new HttpError(409, 'Attendance must be final before evaluations can be submitted.');
  const rosterEntry = await Registration.findOne({ event: eventId, team: teamId, status: 'Confirmed', activeEntry: true });
  if (!rosterEntry) throw new HttpError(404, 'Confirmed team entry not found.');
  const rosterIds = (rosterEntry.originalTeamRoster || []).map((member) => String(member.participant));
  const presentCount = attendance.rosterSnapshot.filter((member) =>
    rosterIds.includes(String(member.participant)) && member.entry &&
    String(member.entry) === String(rosterEntry._id) &&
    member.decision === 'Present'
  ).length;
  const requiredCount = Math.ceil(rosterIds.length * 0.75);
  const captainPresent = attendance.rosterSnapshot.some((member) =>
    String(member.participant) === String(rosterEntry.originalCaptain) &&
    String(member.entry) === String(rosterEntry._id) &&
    member.decision === 'Present'
  );
  if (!captainPresent || presentCount < requiredCount) {
    throw new HttpError(409, 'The team does not qualify for competition evaluation.');
  }

  const evaluation = await Evaluation.findOne({ event: eventId, team: teamId, judge: judgeId });
  if (!evaluation) throw new HttpError(409, 'Save an evaluation draft before submission.');
  if (evaluation.locked) throw new HttpError(409, 'Ordinary evaluation edits are locked after result publication.');
  const draft = evaluation.draft || {};
  if (![draft.design, draft.execution, draft.impact].every((value) => Number.isInteger(value) && value >= 0 && value <= 100)) {
    throw new HttpError(400, 'All three criteria must contain whole scores from 0 to 100.');
  }
  evaluation.versions.push({
    version: evaluation.versions.length + 1,
    design: draft.design,
    execution: draft.execution,
    impact: draft.impact,
    author: judgeId,
    submittedAt: festivalTimestamp()
  });
  await evaluation.save();
  await JudgeAssignment.updateMany({ event: eventId, judge: judgeId, fixedAt: null }, { $set: { fixedAt: festivalTimestamp() } });
  return evaluation;
}

function criterionAverage(evaluations, criterion) {
  if (!evaluations.length) return 0;
  return evaluations.reduce((sum, evaluation) => {
    const current = evaluation.versions[evaluation.versions.length - 1];
    return sum + Number(current?.[criterion] || 0);
  }, 0) / evaluations.length;
}

export async function publishCompetitionResults(eventId, organizerId) {
  const event = await Event.findOne({ _id: eventId, organizer: organizerId });
  if (!event || event.format !== 'Competition') throw new HttpError(404, 'Owned competition not found.');
  const attendance = await Attendance.findOne({ event: eventId, status: 'Final' });
  if (!attendance) throw new HttpError(409, 'Final attendance is required before publication.');

  const confirmedEntries = await Registration.find({ event: eventId, status: 'Confirmed', entryType: 'Team', activeEntry: true });
  const eligible = [];
  for (const entry of confirmedEntries) {
    const rosterIds = (entry.originalTeamRoster || []).map((member) => String(member.participant));
    const members = attendance.rosterSnapshot.filter((member) =>
      rosterIds.includes(String(member.participant)) &&
      String(member.entry) === String(entry._id)
    );
    const presentCount = members.filter((member) => member.decision === 'Present').length;
    const captainPresent = members.some((member) =>
      String(member.participant) === String(entry.originalCaptain) && member.decision === 'Present'
    );
    if (captainPresent && presentCount >= Math.ceil(rosterIds.length * 0.75)) eligible.push(entry);
  }
  if (!eligible.length) throw new HttpError(409, 'At least one team must qualify before results can be published.');

  const rankings = [];
  for (const entry of eligible) {
    const evaluations = await Evaluation.find({ event: eventId, team: entry.team });
    if (evaluations.length !== 3 || evaluations.some((evaluation) => !evaluation.versions.length)) {
      throw new HttpError(409, 'Every eligible team must have three submitted evaluations.');
    }
    const designAverage = criterionAverage(evaluations, 'design');
    const executionAverage = criterionAverage(evaluations, 'execution');
    const impactAverage = criterionAverage(evaluations, 'impact');
    rankings.push({
      team: entry.team,
      entry: entry._id,
      rank: 0,
      designAverage,
      executionAverage,
      impactAverage,
      totalScore: designAverage * 0.45 + executionAverage * 0.20 + impactAverage * 0.35
    });
  }
  rankings.sort((left, right) =>
    right.totalScore - left.totalScore ||
    right.executionAverage - left.executionAverage ||
    new Date(left.entry.submittedAt || 0) - new Date(right.entry.submittedAt || 0)
  );
  rankings.forEach((ranking, index) => { ranking.rank = index + 1; });

  const previousCount = await ResultPublication.countDocuments({ event: eventId });
  const publication = await ResultPublication.create({
    event: eventId,
    version: previousCount + 1,
    publishedBy: organizerId,
    publishedAt: festivalTimestamp(),
    rankings
  });
  await Evaluation.updateMany({ event: eventId, team: { $in: rankings.map((ranking) => ranking.team) } }, { $set: { locked: true } });
  await audit({ event: eventId, actionType: 'ResultPublished', actor: organizerId, actorLabel: 'Organizer', after: publication.toObject() });
  return publication;
}

export async function listResultPublications(eventId) {
  return ResultPublication.find({ event: eventId }).sort({ version: 1 }).populate('rankings.team');
}

export async function cancelEvent(eventId, adminId, reason) {
  const event = await Event.findById(eventId);
  if (!event) throw new HttpError(404, 'Event not found.');
  if (!event.status || event.status === 'cancelled') throw new HttpError(409, 'The event is already cancelled.');
  if (await Attendance.exists({ event: eventId, status: 'Final' })) {
    throw new HttpError(409, 'A cancelled event cannot be reopened or cancelled after final attendance.');
  }
  const before = event.toObject();
  event.status = 'cancelled';
  event.cancelledAt = festivalTimestamp();
  event.cancellationReason = String(reason || '').trim();
  event.scheduleAllocated = false;
  await event.save();

  const entries = await Registration.find({ event: eventId, activeEntry: true });
  for (const entry of entries) {
    entry.status = 'Withdrawn';
    entry.withdrawnAt = event.cancelledAt;
    entry.withdrawnBy = adminId;
    entry.withdrawalReason = event.cancellationReason;
    entry.activeEntry = false;
    await entry.save();

    const invoice = await Invoice.findOne({ entry: entry._id });
    if (invoice) {
      const entitlement = invoice.verifiedPaymentAmount;
      invoice.refundEntitlement = entitlement;
      invoice.refundStillDue = Math.max(0, entitlement - invoice.refundPaid);
      invoice.outstandingBalance = 0;
      invoice.status = invoice.refundStillDue === 0 ? 'Refunded' : 'Cancelled';
      await invoice.save();
    }
    await PaymentSubmission.updateMany(
      { entry: entry._id, status: 'Pending' },
      { $set: { status: 'Rejected', rejectionReason: 'Voided because the event was cancelled.', decidedBy: adminId, decidedAt: event.cancelledAt } }
    );
  }
  await TeamInvitation.updateMany(
    { event: eventId, status: 'Pending' },
    { $set: { status: 'Expired', respondedAt: event.cancelledAt } }
  );
  await AuditLog.create({
    event: eventId,
    actionType: 'EventCancelled',
    actor: adminId,
    actorLabel: 'Admin',
    festivalTimestamp: festivalTimestamp(),
    before,
    after: event.toObject()
  });
  return event;
}

export async function submitAppeal(eventId, teamId, captainId, criterion, grounds, publicationId) {
  const team = await Team.findById(teamId);
  if (!team || String(team.captain) !== String(captainId)) throw new HttpError(403, 'Only the recorded team captain can submit an appeal.');
  if (!['Design', 'Execution', 'Impact'].includes(criterion)) throw new HttpError(400, 'Invalid appeal criterion.');
  if (!String(grounds || '').trim()) throw new HttpError(400, 'Appeal grounds are mandatory.');
  const firstPublication = await ResultPublication.findOne({ event: eventId }).sort({ version: 1 });
  if (!firstPublication) throw new HttpError(409, 'No result publication exists.');
  const deadline = new Date(firstPublication.publishedAt);
  deadline.setHours(deadline.getHours() + 12);
  if (new Date() >= deadline) throw new HttpError(409, 'The appeal window has closed.');
  try {
    return await Appeal.create({
      event: eventId,
      team: teamId,
      captain: captainId,
      criterion,
      grounds: String(grounds).trim(),
      submittedAt: festivalTimestamp(),
      supersededPublication: publicationId || firstPublication._id
    });
  } catch (error) {
    if (error.code === 11000) throw new HttpError(409, 'One appeal already exists for this team and criterion.');
    throw error;
  }
}

export async function decideAppeal(appealId, decision, reasons, certifiedScore, adminId) {
  const appeal = await Appeal.findById(appealId);
  if (!appeal) throw new HttpError(404, 'Appeal not found.');
  if (appeal.decision) throw new HttpError(409, 'This appeal has already been decided.');
  if (!['Accepted', 'Rejected'].includes(decision)) throw new HttpError(400, 'Decision must be Accepted or Rejected.');
  if (!String(reasons || '').trim()) throw new HttpError(400, 'An administrator ruling reason is required.');
  appeal.decision = decision;
  appeal.reasons = String(reasons).trim();
  appeal.decidedBy = adminId;
  appeal.decidedAt = festivalTimestamp();
  if (decision === 'Accepted') {
    const score = Number(certifiedScore);
    if (!Number.isInteger(score) || score < 0 || score > 100) {
      throw new HttpError(400, 'Certified score must be a whole number from 0 to 100.');
    }
    appeal.certifiedScore = score;
  }
  await appeal.save();
  if (decision === 'Accepted') {
    await publishAcceptedAppealResult(appeal, adminId);
  }
  await audit({
    event: appeal.event,
    actionType: 'AppealDecided',
    actor: adminId,
    actorLabel: 'Admin',
    after: appeal.toObject()
  });
  return appeal;
}

async function publishAcceptedAppealResult(appeal, adminId) {
  const publications = await ResultPublication.find({ event: appeal.event }).sort({ version: -1 });
  const latest = publications[0];
  if (!latest) return;
  const rankings = latest.rankings.map((ranking) => ({
    team: ranking.team,
    entry: ranking.entry,
    rank: ranking.rank,
    designAverage: ranking.designAverage,
    executionAverage: ranking.executionAverage,
    impactAverage: ranking.impactAverage,
    totalScore: ranking.totalScore
  }));
  const criterionKey = appeal.criterion === 'Design'
    ? 'designAverage'
    : appeal.criterion === 'Execution'
      ? 'executionAverage'
      : 'impactAverage';
  const target = rankings.find((ranking) => String(ranking.team) === String(appeal.team));
  if (target) target[criterionKey] = appeal.certifiedScore;
  for (const ranking of rankings) {
    ranking.totalScore =
      ranking.designAverage * 0.45 +
      ranking.executionAverage * 0.20 +
      ranking.impactAverage * 0.35;
  }
  rankings.sort((left, right) =>
    right.totalScore - left.totalScore ||
    right.executionAverage - left.executionAverage ||
    new Date(left.entry.submittedAt || 0) - new Date(right.entry.submittedAt || 0)
  );
  rankings.forEach((ranking, index) => { ranking.rank = index + 1; });
  await ResultPublication.create({
    event: appeal.event,
    version: latest.version + 1,
    publishedBy: adminId,
    publishedAt: festivalTimestamp(),
    rankings
  });
}

export async function listAuditLogs(filters = {}) {
  const query = {};
  if (filters.eventId) query.event = filters.eventId;
  if (filters.actionType) query.actionType = filters.actionType;
  return AuditLog.find(query).sort({ festivalTimestamp: -1 }).limit(500);
}

export async function financialReport(filters = {}) {
  const eventQuery = {};
  if (filters.eventId) eventQuery._id = filters.eventId;
  if (filters.organizerId) eventQuery.organizer = filters.organizerId;
  const events = await Event.find(eventQuery).select('_id');
  const eventIds = events.map((event) => event._id);
  const entries = await Registration.find({ event: { $in: eventIds } });
  const invoices = await Invoice.find({ event: { $in: eventIds } });
  const verifiedReceipts = invoices.reduce((sum, invoice) => sum + invoice.verifiedPaymentAmount, 0);
  const refundsPaid = invoices.reduce((sum, invoice) => sum + invoice.refundPaid, 0);
  const outstandingRefunds = invoices.reduce((sum, invoice) => sum + invoice.refundStillDue, 0);
  const counts = {};
  for (const entry of entries) counts[entry.status || 'Unknown'] = (counts[entry.status || 'Unknown'] || 0) + 1;
  return {
    entryCountsByStatus: counts,
    verifiedReceipts,
    refundsPaid,
    outstandingRefunds,
    netCashRetained: verifiedReceipts - refundsPaid
  };
}

export async function getEntryStatement(entryId, viewerId = null) {
  if (viewerId) {
    const entry = await Registration.findById(entryId);
    if (!entry) throw new HttpError(404, 'Entry not found.');
    const memberIds = entry.entryType === 'Team'
      ? (entry.originalTeamRoster || []).map((member) => String(member.participant))
      : [String(entry.participant || entry.user)];
    if (!memberIds.includes(String(viewerId))) throw new HttpError(403, 'You do not have access to this payment statement.');
  }
  const invoice = await Invoice.findOne({ entry: entryId });
  if (!invoice) throw new HttpError(404, 'Invoice not found.');
  const payments = await PaymentSubmission.find({ entry: entryId }).sort({ submittedAt: 1 });
  const installments = await RefundInstallment.find({ entry: entryId }).sort({ refundedAt: 1 });
  return { invoice, payments, installments };
}
