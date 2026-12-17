import test from 'node:test';
import assert from 'node:assert/strict';
import { eventState, maxWorkshopOverlap, validateClockPrecision, validateFestivalDates } from '../src/utils/festival.js';

test('event states use an inclusive opening and exclusive closing boundary', () => {
  const event = { opensAt: '2027-03-08T12:00:00Z', closesAt: '2027-03-09T12:00:00Z' };
  assert.equal(eventState(event, '2027-03-08T11:59:00Z'), 'Upcoming');
  assert.equal(eventState(event, '2027-03-08T12:00:00Z'), 'Open');
  assert.equal(eventState(event, '2027-03-09T11:59:00Z'), 'Open');
  assert.equal(eventState(event, '2027-03-09T12:00:00Z'), 'Closed');
});

test('workshop overlap allows exact handoffs and rejects a third simultaneous window', () => {
  const windows = [
    { opensAt: '2027-03-08T10:00:00Z', closesAt: '2027-03-08T11:00:00Z' },
    { opensAt: '2027-03-08T11:00:00Z', closesAt: '2027-03-08T12:00:00Z' }
  ];
  assert.equal(maxWorkshopOverlap(windows), 1);
  assert.equal(maxWorkshopOverlap([
    ...windows,
    { opensAt: '2027-03-08T10:30:00Z', closesAt: '2027-03-08T11:30:00Z' }
  ]), 2);
  assert.equal(maxWorkshopOverlap([
    ...windows,
    { opensAt: '2027-03-08T10:15:00Z', closesAt: '2027-03-08T10:45:00Z' }
  ]), 2);
  assert.equal(maxWorkshopOverlap([
    ...windows,
    { opensAt: '2027-03-08T10:15:00Z', closesAt: '2027-03-08T11:15:00Z' },
    { opensAt: '2027-03-08T10:30:00Z', closesAt: '2027-03-08T11:30:00Z' }
  ]), 3);
});

test('festival settings require valid ordering and closing before midnight', () => {
  assert.doesNotThrow(() => validateFestivalDates({
    startDate: '2027-03-15', openingTime: '09:00', closingTime: '23:59'
  }));
  assert.throws(() => validateFestivalDates({
    startDate: '2027-03-15', openingTime: '22:00', closingTime: '21:00'
  }));
  assert.throws(() => validateFestivalDates({
    startDate: '2027-02-31', openingTime: '09:00', closingTime: '23:59'
  }));
  assert.throws(() => validateFestivalDates({
    startDate: '2027-03-15', openingTime: '09:00', closingTime: '24:00'
  }));
});

test('festival clock has one-minute precision', () => {
  assert.doesNotThrow(() => validateClockPrecision('2027-03-08T12:34:00.000Z'));
  assert.throws(() => validateClockPrecision('2027-03-08T12:34:01.000Z'));
});
