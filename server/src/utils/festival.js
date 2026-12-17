import HttpError from './HttpError.js';

export function pakistanDate(value) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Karachi',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).format(new Date(value));
}

export function eventState(event, clock) {
  const now = new Date(clock).getTime();
  if (now < new Date(event.opensAt).getTime()) return 'Upcoming';
  if (now < new Date(event.closesAt).getTime()) return 'Open';
  return 'Closed';
}

export function validateFestivalDates({ startDate, openingTime, closingTime }) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate || '') ||
      !/^\d{2}:\d{2}$/.test(openingTime || '') ||
      !/^\d{2}:\d{2}$/.test(closingTime || '')) {
    throw new HttpError(400, 'Use a valid festival date and 24-hour times.');
  }
  const [oh, om] = openingTime.split(':').map(Number);
  const [ch, cm] = closingTime.split(':').map(Number);
  const open = oh * 60 + om;
  const close = ch * 60 + cm;
  const date = new Date(`${startDate}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== startDate ||
      oh > 23 || om > 59 || ch > 23 || cm > 59 || open >= close || close >= 1440) {
    throw new HttpError(400, 'Festival dates must be valid; opening must precede closing, which must be before midnight.');
  }
  festivalDateRange(startDate);
}

export function validateClockPrecision(clock) {
  const value = new Date(clock);
  if (Number.isNaN(value.getTime()) || value.getUTCSeconds() !== 0 || value.getUTCMilliseconds() !== 0) {
    throw new HttpError(400, 'Festival clock must use one-minute precision.');
  }
}

export function maxWorkshopOverlap(windows) {
  const pointsByFee = new Map();
  for (const window of windows) {
    const feeKey = window.fee === undefined ? 'unspecified' : String(window.fee);
    if (!pointsByFee.has(feeKey)) pointsByFee.set(feeKey, []);
    const points = pointsByFee.get(feeKey);
    points.push([new Date(window.opensAt).getTime(), 1]);
    points.push([new Date(window.closesAt).getTime(), -1]);
  }
  let maximum = 0;
  for (const points of pointsByFee.values()) {
    points.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    let active = 0;
    for (const [, delta] of points) {
      active += delta;
      maximum = Math.max(maximum, active);
    }
  }
  return maximum;
}

export function assertWorkshopOverlap(candidate, existing, excludeId) {
  if (candidate.format !== 'Workshop') return;
  const candidateId = String(candidate._id || candidate.id || '');
  const windows = existing.filter((event) =>
    event.format === 'Workshop' &&
    event.status === 'published' &&
    Number(event.fee) === Number(candidate.fee) &&
    (!excludeId || String(event._id || event.id || '') !== String(excludeId)) &&
    (!candidateId || String(event._id || event.id || '') !== candidateId)
  );
  if (maxWorkshopOverlap([...windows, candidate]) > 2) {
    throw new HttpError(409, 'Publishing this Workshop would create more than two overlapping published Workshop registration windows with the same entry fee.');
  }
}

export function festivalDateRange(startDate) {
  const startUtc = new Date(`${startDate}T00:00:00.000Z`);
  const endUtc = new Date(startUtc);
  endUtc.setUTCDate(endUtc.getUTCDate() + 3);
  const pakistanOffset = 5 * 60 * 60 * 1000;
  return {
    start: new Date(startUtc.getTime() - pakistanOffset),
    end: new Date(endUtc.getTime() - pakistanOffset)
  };
}

export function isEventDateInFestival(eventDate, startDate) {
  const eventDay = new Date(`${eventDate}T00:00:00.000Z`);
  const startDay = new Date(`${startDate}T00:00:00.000Z`);
  if (Number.isNaN(eventDay.getTime()) || Number.isNaN(startDay.getTime())) return false;
  const endDay = new Date(startDay);
  endDay.setUTCDate(endDay.getUTCDate() + 3);
  return eventDay >= startDay && eventDay < endDay;
}
