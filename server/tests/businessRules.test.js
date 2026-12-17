import test from 'node:test';
import assert from 'node:assert/strict';
import { assertWorkshopOverlap, festivalDateRange, validateClockPrecision, validateFestivalDates } from '../src/utils/festival.js';
import { prepareEventUpdate } from '../src/services/eventService.js';
import { validateFestivalSettingsChange } from '../src/services/festivalService.js';
import { runAtomicMutation } from '../src/services/atomicMutation.js';
import HttpError from '../src/utils/HttpError.js';
import { errorHandler } from '../src/middleware/errors.js';
import { schemas } from '../src/utils/validationSchemas.js';

const eventWindow = (id, organizer, opensAt, closesAt, fee = 500, format = 'Workshop', status = 'published') => ({
  _id: id,
  organizer,
  opensAt: new Date(opensAt),
  closesAt: new Date(closesAt),
  fee,
  format,
  status
});

const workshop = (id, start, end, fee = 500) =>
  eventWindow(id, 'organizer-candidate', start, end, fee);

test('same-fee workshops allow two overlapping windows and reject a third', () => {
  const first = workshop('first', '2030-03-15T09:00:00Z', '2030-03-15T11:00:00Z', 500);
  const second = workshop('second', '2030-03-15T10:00:00Z', '2030-03-15T12:00:00Z', 500);
  const third = workshop('third', '2030-03-15T10:30:00Z', '2030-03-15T11:30:00Z', 500);

  assert.doesNotThrow(() => assertWorkshopOverlap(second, [first]));
  assert.throws(() => assertWorkshopOverlap(third, [first, second]), { status: 409 });
});

test('different entry fees and competition events are exempt from the workshop limit', () => {
  const first = workshop('first', '2030-03-15T09:00:00Z', '2030-03-15T12:00:00Z', 500);
  const second = workshop('second', '2030-03-15T09:30:00Z', '2030-03-15T11:30:00Z', 500);
  const differentFee = workshop('different-fee', '2030-03-15T10:00:00Z', '2030-03-15T11:00:00Z', 700);
  const competition = eventWindow(
    'competition', 'organizer-candidate', '2030-03-15T10:00:00Z', '2030-03-15T11:00:00Z', 500, 'Competition'
  );

  assert.doesNotThrow(() => assertWorkshopOverlap(differentFee, [first, second]));
  assert.doesNotThrow(() => assertWorkshopOverlap(competition, [first, second]));
});

test('workshop overlap is festival-wide and uses half-open windows', () => {
  const first = eventWindow(
    'first', 'organizer-one', '2030-03-15T09:00:00Z', '2030-03-15T12:00:00Z'
  );
  const second = eventWindow(
    'second', 'organizer-two', '2030-03-15T09:30:00Z', '2030-03-15T11:30:00Z'
  );
  const third = workshop('third', '2030-03-15T09:30:00Z', '2030-03-15T10:30:00Z');

  assert.doesNotThrow(() => assertWorkshopOverlap(second, [first]));
  assert.throws(() => assertWorkshopOverlap(third, [first, second]), { status: 409 });
});

test('future workshop overlap is checked without filtering by the current clock', () => {
  const first = workshop('first', '2035-03-15T09:00:00Z', '2035-03-15T12:00:00Z');
  const second = workshop('second', '2035-03-15T09:30:00Z', '2035-03-15T11:30:00Z');
  const third = workshop('third', '2035-03-15T10:00:00Z', '2035-03-15T11:00:00Z');

  assert.throws(() => assertWorkshopOverlap(third, [first, second]), { status: 409 });
});

test('editing excludes its current record but rejects a new invalid overlap', () => {
  const existing = [
    workshop('one', '2030-03-15T09:00:00Z', '2030-03-15T12:00:00Z'),
    workshop('two', '2030-03-15T09:30:00Z', '2030-03-15T11:30:00Z'),
    workshop('current', '2030-03-16T09:00:00Z', '2030-03-16T10:00:00Z')
  ];
  const edited = workshop('current', '2030-03-15T10:00:00Z', '2030-03-15T11:00:00Z');

  assert.throws(() => assertWorkshopOverlap(edited, existing, 'current'), { status: 409 });
});

test('unpublishing a workshop releases its overlap slot', () => {
  const first = workshop('first', '2030-03-15T09:00:00Z', '2030-03-15T12:00:00Z');
  const second = workshop('second', '2030-03-15T09:30:00Z', '2030-03-15T11:30:00Z');
  const candidate = workshop('candidate', '2030-03-15T10:00:00Z', '2030-03-15T11:00:00Z');

  assert.throws(() => assertWorkshopOverlap(candidate, [first, second]), { status: 409 });
  second.status = 'draft';
  assert.doesNotThrow(() => assertWorkshopOverlap(candidate, [first, second]));
});

const baseEvent = (overrides = {}) => ({
  code: 'WEB101',
  title: 'Web Workshop',
  description: 'Learn web development.',
  format: 'Workshop',
  capacity: 20,
  fee: 500,
  opensAt: new Date('2030-03-15T09:00:00Z'),
  closesAt: new Date('2030-03-15T12:00:00Z'),
  organizer: 'organizer-one',
  status: 'draft',
  ...overrides
});

test('draft events may edit permitted fields but cannot change their event code', () => {
  const event = baseEvent();
  const result = prepareEventUpdate(event, {
    title: 'Updated Workshop',
    format: 'Competition',
    capacity: 15,
    fee: 700,
    opensAt: '2030-03-16T09:00:00Z',
    closesAt: '2030-03-16T12:00:00Z'
  });

  assert.equal(result.data.title, 'Updated Workshop');
  assert.equal(result.data.format, 'Competition');
  assert.equal(result.data.capacity, 15);
  assert.equal(result.data.fee, 700);
  assert.equal(result.data.opensAt.toISOString(), '2030-03-16T09:00:00.000Z');
  assert.throws(() => prepareEventUpdate(event, { code: 'WEB102' }), { status: 400 });
  assert.equal(event.code, 'WEB101');
});

test('published events can be rescheduled before opening but not into the stored clock', () => {
  const event = baseEvent({ status: 'published' });
  const result = prepareEventUpdate(event, {
    fee: 750,
    opensAt: '2030-03-16T09:00:00Z',
    closesAt: '2030-03-16T12:00:00Z'
  }, new Date('2030-03-15T08:00:00Z'));

  assert.equal(result.opened, false);
  assert.equal(result.data.fee, 750);
  assert.equal(result.data.opensAt.toISOString(), '2030-03-16T09:00:00.000Z');
  assert.throws(() => prepareEventUpdate(event, {
    opensAt: '2030-03-15T08:00:00Z'
  }, new Date('2030-03-15T08:00:00Z')), { status: 409 });
});

test('opened published events allow only title and description changes', () => {
  const event = baseEvent({ status: 'published' });
  const clock = new Date('2030-03-15T09:00:00Z');
  const result = prepareEventUpdate(event, {
    title: 'New title',
    description: 'New details.',
    opensAt: event.opensAt.toISOString(),
    closesAt: event.closesAt.toISOString(),
    fee: event.fee
  }, clock);

  assert.equal(result.opened, true);
  assert.equal(result.data.title, 'New title');
  assert.throws(() => prepareEventUpdate(event, { capacity: 10 }, clock), { status: 409 });
});

const validFestivalData = (overrides = {}) => ({
  title: 'University Technology Festival',
  startDate: '2030-03-16',
  openingTime: '09:00',
  closingTime: '21:00',
  festivalClock: new Date('2030-03-15T08:00:00Z'),
  ...overrides
});

test('festival dates span three Pakistan calendar days and drafts do not lock date changes', () => {
  const range = festivalDateRange('2030-03-15');
  const validDraft = baseEvent({
    opensAt: new Date('2030-02-01T04:00:00Z'),
    closesAt: new Date('2030-02-15T16:00:00Z')
  });

  assert.equal(range.start.toISOString(), '2030-03-14T19:00:00.000Z');
  assert.equal(range.end.toISOString(), '2030-03-17T19:00:00.000Z');
  assert.doesNotThrow(() => validateFestivalSettingsChange(
    validFestivalData(),
    { startDate: '2030-03-15', festivalClock: new Date('2030-03-14T08:00:00Z'), datesLocked: false },
    [validDraft]
  ));
});

test('festival date changes reject invalid dates, invalid existing events, or a permanent lock', () => {
  const currentFestival = {
    startDate: '2030-03-15',
    festivalClock: new Date('2030-03-14T08:00:00Z'),
    datesLocked: false
  };
  assert.throws(() => validateFestivalDates({
    startDate: '2030-02-31', openingTime: '09:00', closingTime: '21:00'
  }), { status: 400 });
  assert.throws(() => validateClockPrecision('2030-03-14T08:00:01Z'), { status: 400 });
  assert.throws(() => validateFestivalSettingsChange(
    validFestivalData({ startDate: '2030-02-31' }), currentFestival
  ), { status: 400 });
  assert.throws(() => validateFestivalSettingsChange(
    validFestivalData(),
    currentFestival,
    [baseEvent({ fee: 5000 })]
  ), { status: 409 });
  assert.throws(() => validateFestivalSettingsChange(
    validFestivalData(),
    { ...currentFestival, datesLocked: true }
  ), { status: 409 });
  assert.throws(() => validateFestivalSettingsChange(
    validFestivalData({ festivalClock: new Date('2030-03-13T08:00:00Z') }),
    currentFestival
  ), { status: 400 });
});

test('standalone publication fallback compensates partial writes after failure', async () => {
  const records = { eventStatus: 'draft', datesLocked: false };
  await assert.rejects(runAtomicMutation({
    supportsTransactions: async () => false,
    mutate: async () => {
      records.eventStatus = 'published';
      records.datesLocked = true;
      throw new Error('injected save failure');
    },
    rollback: async () => {
      records.eventStatus = 'draft';
      records.datesLocked = false;
    }
  }), /injected save failure/);
  assert.deepEqual(records, { eventStatus: 'draft', datesLocked: false });
});

test('transaction-capable publication uses the transaction session', async () => {
  const state = { eventStatus: 'draft', datesLocked: false };
  let transactionCalls = 0;
  let sessionEnded = false;
  const session = {
    async withTransaction(operation) {
      transactionCalls += 1;
      await operation();
    },
    async endSession() {
      sessionEnded = true;
    }
  };

  await runAtomicMutation({
    supportsTransactions: async () => true,
    startSession: async () => session,
    mutate: async (transactionSession) => {
      assert.equal(transactionSession, session);
      state.eventStatus = 'published';
      state.datesLocked = true;
    },
    rollback: async () => assert.fail('Transactions use MongoDB rollback.')
  });
  assert.equal(transactionCalls, 1);
  assert.equal(sessionEnded, true);
  assert.deepEqual(state, { eventStatus: 'published', datesLocked: true });
});

function makeResponse() {
  return {
    statusCode: null,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    }
  };
}

test('HTTP errors preserve client, authorization, and conflict statuses without exposing server details', () => {
  let validationError;
  try {
    schemas.festival.parse({});
  } catch (error) {
    validationError = error;
  }
  const validationResponse = makeResponse();
  errorHandler(validationError, {}, validationResponse, assert.fail);
  assert.equal(validationResponse.statusCode, 400);
  assert.match(validationResponse.body.message, /Required|Invalid input/);

  for (const [status, message] of [
    [400, 'Invalid festival date.'],
    [401, 'Authentication required.'],
    [403, 'Administrator access required.'],
    [409, 'Festival dates are locked.']
  ]) {
    const response = makeResponse();
    errorHandler(new HttpError(status, message), {}, response, assert.fail);
    assert.equal(response.statusCode, status);
    assert.equal(response.body.message, message);
  }

  const originalConsoleError = console.error;
  console.error = () => {};
  try {
    const response = makeResponse();
    errorHandler(new Error('database connection string must not leak'), {}, response, assert.fail);
    assert.equal(response.statusCode, 500);
    assert.equal(response.body.message, 'An unexpected server error occurred.');
    assert.doesNotMatch(JSON.stringify(response.body), /connection string/);
  } finally {
    console.error = originalConsoleError;
  }
});
