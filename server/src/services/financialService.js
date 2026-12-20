import Event from '../models/Event.js';
import Invoice from '../models/Invoice.js';
import PaymentSubmission from '../models/PaymentSubmission.js';
import RefundInstallment from '../models/RefundInstallment.js';
import Registration from '../models/Registration.js';
import HttpError from '../utils/HttpError.js';

export function roundHalfUp(value) {
  return Math.floor(Number(value) + 0.5);
}

export async function ensureInvoice(entry, options = {}) {
  if (!entry || entry.status !== 'Confirmed') return null;
  const existingQuery = Invoice.findOne({ entry: entry._id });
  const existing = await (options.session ? existingQuery.session(options.session) : existingQuery);
  if (existing) return existing;

  const eventQuery = Event.findById(entry.event);
  const event = await (options.session ? eventQuery.session(options.session) : eventQuery);
  if (!event) throw new HttpError(404, 'Event not found for invoice.');
  const confirmedAt = new Date(entry.confirmedAt || entry.submittedAt || Date.now());
  const windowStart = new Date(event.opensAt).getTime();
  const windowEnd = new Date(event.closesAt).getTime();
  const midpoint = windowStart + ((windowEnd - windowStart) / 2);
  const discountPercent = confirmedAt.getTime() < midpoint ? 20 : 0;
  const discountAmount = roundHalfUp(event.fee * discountPercent / 100);
  const finalCharge = roundHalfUp(event.fee - discountAmount);

  const invoice = new Invoice({
    entry: entry._id,
    event: event._id,
    originalFee: event.fee,
    discountPercent,
    discountAmount,
    finalCharge,
    verifiedPaymentAmount: 0,
    outstandingBalance: finalCharge,
    refundEntitlement: 0,
    refundPaid: 0,
    refundStillDue: 0,
    status: finalCharge === 0 ? 'Settled' : 'Pending'
  });
  await invoice.save(options.session ? { session: options.session } : undefined);
  return invoice;
}

export async function getEntryInvoice(entryId) {
  const invoice = await Invoice.findOne({ entry: entryId });
  if (!invoice) throw new HttpError(404, 'Invoice not found.');
  return invoice;
}

export async function submitPayment(entryId, submittedBy, paymentReference, submittedAmount, idempotencyKey) {
  const normalizedReference = String(paymentReference || '').trim().toLowerCase();
  if (!normalizedReference) throw new HttpError(400, 'A payment reference is required.');

  const entry = await Registration.findById(entryId);
  if (!entry || entry.status !== 'Confirmed') throw new HttpError(404, 'Confirmed entry not found.');
  if (entry.entryType === 'Team') {
    if (String(entry.originalCaptain) !== String(submittedBy)) {
      throw new HttpError(403, 'Only the recorded team captain may submit payment.');
    }
  } else if (String(entry.participant || entry.user) !== String(submittedBy)) {
    throw new HttpError(403, 'Only the workshop entrant may submit payment.');
  }

  const invoice = await getEntryInvoice(entry._id);
  if (invoice.status === 'Settled') throw new HttpError(409, 'A settled invoice cannot accept additional payments.');

  if (idempotencyKey) {
    const repeated = await PaymentSubmission.findOne({ idempotencyKey });
    if (repeated) return repeated;
  }
  const existingPending = await PaymentSubmission.findOne({ entry: entry._id, status: 'Pending' });
  if (existingPending) throw new HttpError(409, 'One payment submission is already pending for this entry.');
  if (!Number.isInteger(Number(submittedAmount))) throw new HttpError(400, 'Payment amount must be a whole rupee amount.');
  if (Number(submittedAmount) !== invoice.outstandingBalance) {
    throw new HttpError(400, 'Payment must cover the entire outstanding balance.');
  }
  if (await PaymentSubmission.exists({ paymentReference: normalizedReference })) {
    throw new HttpError(409, 'This payment reference has already been used.');
  }

  try {
    return await PaymentSubmission.create({
      entry: entry._id,
      invoice: invoice._id,
      submittedBy,
      paymentReference: normalizedReference,
      submittedAmount: Number(submittedAmount),
      idempotencyKey: idempotencyKey || null
    });
  } catch (error) {
    if (error.code === 11000) throw new HttpError(409, 'This payment reference or request is already recorded.');
    throw error;
  }
}

export async function decidePayment(paymentId, decision, reason, adminId) {
  const payment = await PaymentSubmission.findById(paymentId);
  if (!payment) throw new HttpError(404, 'Payment submission not found.');
  if (payment.status !== 'Pending') throw new HttpError(409, 'This payment submission has already been decided.');
  const invoice = await Invoice.findById(payment.invoice);
  if (!invoice) throw new HttpError(404, 'Invoice not found.');

  if (decision === 'Rejected') {
    if (!String(reason || '').trim()) throw new HttpError(400, 'A rejection reason is required.');
    payment.status = 'Rejected';
    payment.rejectionReason = String(reason).trim();
  } else if (decision === 'Verified') {
    if (invoice.status === 'Settled') throw new HttpError(409, 'Invoice is already settled.');
    payment.status = 'Verified';
    payment.verifiedAmount = payment.submittedAmount;
    invoice.verifiedPaymentAmount += payment.submittedAmount;
    invoice.outstandingBalance = Math.max(0, invoice.finalCharge - invoice.verifiedPaymentAmount);
    if (invoice.outstandingBalance === 0) invoice.status = 'Settled';
  } else {
    throw new HttpError(400, 'Decision must be Verified or Rejected.');
  }
  payment.decidedBy = adminId;
  payment.decidedAt = new Date();
  await Promise.all([payment.save(), invoice.save()]);
  return { payment, invoice };
}

export async function addRefundInstallment(invoiceId, transactionId, amount, actorId) {
  const normalizedTransactionId = String(transactionId || '').trim();
  if (!normalizedTransactionId) throw new HttpError(400, 'A refund transaction ID is required.');
  const invoice = await Invoice.findById(invoiceId);
  if (!invoice) throw new HttpError(404, 'Invoice not found.');
  if (!Number.isInteger(Number(amount)) || Number(amount) < 1) {
    throw new HttpError(400, 'Refund installment must be a positive whole rupee amount.');
  }
  if (Number(amount) > invoice.refundStillDue) {
    throw new HttpError(400, 'Refund installment cannot exceed the remaining refund entitlement.');
  }
  try {
    const installment = await RefundInstallment.create({
      invoice: invoice._id,
      entry: invoice.entry,
      transactionId: normalizedTransactionId,
      amount: Number(amount),
      actor: actorId
    });
    invoice.refundPaid += Number(amount);
    invoice.refundStillDue = Math.max(0, invoice.refundEntitlement - invoice.refundPaid);
    if (invoice.refundStillDue === 0) invoice.status = 'Refunded';
    await invoice.save();
    return { invoice, installment };
  } catch (error) {
    if (error.code === 11000) throw new HttpError(409, 'This refund transaction ID or installment is already recorded.');
    throw error;
  }
}
