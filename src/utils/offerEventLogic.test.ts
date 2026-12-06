import test from 'node:test';
import assert from 'node:assert/strict';
import {
  THIRTY_DAYS_MS,
  computeOfferCountdown,
  createOfferWindow,
  formatPassCode,
} from './offerEventLogic';

test('createOfferWindow computes exact 30-day duration', () => {
  const start = Date.UTC(2026, 11, 6, 12, 0, 0);
  const win = createOfferWindow(start, 30);
  assert.equal(win.startedAt, start);
  assert.equal(win.expiresAt - win.startedAt, THIRTY_DAYS_MS);
});

test('computeOfferCountdown breaks down days, hours, minutes, seconds and clamps expiry', () => {
  const start = Date.UTC(2026, 11, 6, 0, 0, 0);
  const expires = start + THIRTY_DAYS_MS;

  const full = computeOfferCountdown(expires, start);
  assert.equal(full.expired, false);
  assert.equal(full.days, 30);
  assert.equal(full.hours, 0);
  assert.equal(full.minutes, 0);
  assert.equal(full.seconds, 0);
  assert.equal(full.formatted, '30d 00h 00m 00s');

  const mid = computeOfferCountdown(expires, start + (2 * 3600 + 15 * 60 + 45) * 1000);
  assert.equal(mid.days, 29);
  assert.equal(mid.hours, 21);
  assert.equal(mid.minutes, 44);
  assert.equal(mid.seconds, 15);
  assert.equal(mid.formatted, '29d 21h 44m 15s');

  const past = computeOfferCountdown(expires, expires + 5000);
  assert.equal(past.expired, true);
  assert.equal(past.formatted, '00d 00h 00m 00s');
});

test('formatPassCode outputs deterministic 4-digit MRD-30D code', () => {
  assert.match(formatPassCode(4821), /^MRD-30D-\d{4}$/);
  assert.match(formatPassCode(-19), /^MRD-30D-\d{4}$/);
});
