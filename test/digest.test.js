import { test } from 'node:test';
import assert from 'node:assert/strict';
import { digestWindow } from '../server/lib/digest.js';

test('digest window covers the full IST day (midnight to midnight)', () => {
  // 9:00 AM IST on 2026-12-26 = 03:30 UTC
  const now = new Date('2026-12-26T03:30:00Z');
  const { ymd, start, end } = digestWindow(now);

  assert.equal(ymd, '2026-12-25');
  assert.equal(start.toISOString(), '2026-12-24T18:30:00.000Z');
  assert.equal(end.toISOString(), '2026-12-25T18:29:59.999Z');
});

test('a lead at 00:30 IST is inside the digest window', () => {
  const now = new Date('2026-12-26T03:30:00Z');
  const { start, end } = digestWindow(now);

  // 00:30 IST on 2026-12-25 = 19:00 UTC on 2026-12-24
  const lateNight = new Date('2026-12-24T19:00:00Z');
  assert.ok(lateNight >= start && lateNight <= end, 'late-night lead should be included');

  // 05:00 IST on 2026-12-25 = 23:30 UTC on 2026-12-24
  const earlyMorning = new Date('2026-12-24T23:30:00Z');
  assert.ok(earlyMorning >= start && earlyMorning <= end, 'early-morning lead should be included');
});