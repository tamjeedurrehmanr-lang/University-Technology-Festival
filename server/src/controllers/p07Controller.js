import {
  assignCompetitionJudges,
  cancelEvent,
  createVenue,
  decideAppeal,
  finalizeAttendance,
  financialReport,
  getEntryStatement,
  getEventSchedule,
  listAuditLogs,
  listJudgeCompetitions,
  listResultPublications,
  listVenues,
  openAttendance,
  publishCompetitionResults,
  saveEvaluationDraft,
  submitEvaluation,
  scheduleEvent,
  setAttendanceDecision,
  submitAppeal,
  submitEntryPayment,
  updateVenue,
  verifyOrRejectPayment,
  refundEntry
} from '../services/p07Service.js';

export async function adminVenues(req, res) {
  const method = req.method;
  if (method === 'POST') return res.status(201).json({ venue: await createVenue(req.body, req.user.id) });
  res.json({ venues: await listVenues() });
}

export async function adminVenue(req, res) {
  res.json({ venue: await updateVenue(req.params.id, req.body, req.user.id) });
}

export async function adminPaymentDecision(req, res) {
  res.json(await verifyOrRejectPayment(req.params.paymentId, req.body, req.user.id));
}

export async function adminRefund(req, res) {
  res.status(201).json(await refundEntry(
    req.params.invoiceId,
    req.body.transactionId,
    req.body.amount,
    req.user.id
  ));
}

export async function adminAudit(req, res) {
  res.json({ logs: await listAuditLogs(req.query) });
}

export async function adminReport(req, res) {
  res.json(await financialReport({
    organizerId: req.query.organizerId,
    eventId: req.query.eventId
  }));
}

export async function organizerSchedule(req, res) {
  res.json({ event: await scheduleEvent(req.params.eventId, req.user.id, req.body) });
}

export async function organizerScheduleGet(req, res) {
  res.json(await getEventSchedule(req.params.eventId, req.user.id));
}

export async function organizerAttendanceOpen(req, res) {
  res.status(201).json({ attendance: await openAttendance(req.params.eventId, req.user.id) });
}

export async function organizerAttendanceDecision(req, res) {
  res.json({ attendance: await setAttendanceDecision(
    req.params.attendanceId,
    req.params.participantId,
    req.body.decision,
    req.user.id
  ) });
}

export async function organizerAttendanceFinalize(req, res) {
  res.json({ attendance: await finalizeAttendance(req.params.attendanceId, req.user.id) });
}

export async function organizerJudges(req, res) {
  res.json({ assignments: await assignCompetitionJudges(req.params.eventId, req.user.id, req.body.judgeIds) });
}

export async function organizerPublish(req, res) {
  res.status(201).json({ publication: await publishCompetitionResults(req.params.eventId, req.user.id) });
}

export async function participantPayment(req, res) {
  res.status(201).json({
    payment: await submitEntryPayment(req.params.entryId, req.user.id, req.body)
  });
}

export async function participantStatement(req, res) {
  res.json(await getEntryStatement(req.params.entryId, req.user.id));
}

export async function participantAppeal(req, res) {
  res.status(201).json({
    appeal: await submitAppeal(
      req.params.eventId,
      req.params.teamId,
      req.user.id,
      req.body.criterion,
      req.body.grounds,
      req.body.publicationId
    )
  });
}

export async function judgeCompetitions(req, res) {
  res.json({ competitions: await listJudgeCompetitions(req.user.id) });
}

export async function judgeDraft(req, res) {
  res.json({
    evaluation: await saveEvaluationDraft(
      req.params.eventId,
      req.params.teamId,
      req.user.id,
      req.body
    )
  });
}

export async function judgeSubmit(req, res) {
  res.json({
    evaluation: await submitEvaluation(
      req.params.eventId,
      req.params.teamId,
      req.user.id
    )
  });
}

export async function publicResults(req, res) {
  res.json({ publications: await listResultPublications(req.params.eventId) });
}

export async function adminCancelEvent(req, res) {
  res.json({ event: await cancelEvent(req.params.eventId, req.user.id, req.body.reason) });
}

export async function adminAppealDecision(req, res) {
  res.json({
    appeal: await decideAppeal(
      req.params.appealId,
      req.body.decision,
      req.body.reasons,
      req.body.certifiedScore,
      req.user.id
    )
  });
}
