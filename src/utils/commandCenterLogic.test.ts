import test from 'node:test';
import assert from 'node:assert/strict';
import {
  aggregateWeeklyExpenses,
  computeHeatmapLevel,
  convertUnit,
  evaluateMathExpression,
  formatDateKey,
  formatTimerSeconds,
  validateBackupPayload,
} from './commandCenterLogic';

test('formatTimerSeconds formats mm:ss accurately and clamps negatives', () => {
  assert.equal(formatTimerSeconds(1500), '25:00');
  assert.equal(formatTimerSeconds(65), '01:05');
  assert.equal(formatTimerSeconds(0), '00:00');
  assert.equal(formatTimerSeconds(-12), '00:00');
});

test('computeHeatmapLevel steps across 5 champagne/bronze levels', () => {
  assert.equal(computeHeatmapLevel(0), 0);
  assert.equal(computeHeatmapLevel(0.2), 1);
  assert.equal(computeHeatmapLevel(0.5), 2);
  assert.equal(computeHeatmapLevel(0.75), 3);
  assert.equal(computeHeatmapLevel(1), 4);
});

test('evaluateMathExpression handles precedence, functions, constants, and errors', () => {
  assert.equal(evaluateMathExpression('sqrt(144) + 8 * 3'), 36);
  assert.equal(evaluateMathExpression('(2 + 3) ^ 2 - 5'), 20);
  assert.equal(evaluateMathExpression('sin(90) + cos(0)'), 2);
  assert.equal(evaluateMathExpression('log(1000) + ln(e)'), 4);
  assert.equal(evaluateMathExpression('-4.5 × 2 ÷ 3'), -3);
  assert.throws(() => evaluateMathExpression('10 / 0'), /Division by zero/);
  assert.throws(() => evaluateMathExpression('sqrt(-9)'), /Negative sqrt/);
});

test('convertUnit converts length, mass, temperature, volume, and data accurately', () => {
  assert.equal(convertUnit(100, 'length', 'km', 'mi'), 62.137119);
  assert.equal(convertUnit(0, 'temperature', 'C', 'F'), 32);
  assert.equal(convertUnit(212, 'temperature', 'F', 'C'), 100);
  assert.equal(convertUnit(1, 'data', 'GB', 'MB'), 1024);
  assert.equal(convertUnit(2, 'mass', 'kg', 'g'), 2000);
});

test('aggregateWeeklyExpenses sums last 7 days and sorts by category descending', () => {
  const ref = new Date(2026, 11, 6); // 2026-12-06
  const entries = [
    { id: '1', amount: 18.5, category: 'Dining', date: formatDateKey(new Date(2026, 11, 6)) },
    { id: '2', amount: 42.0, category: 'Books', date: formatDateKey(new Date(2026, 11, 3)) },
    { id: '3', amount: 11.5, category: 'Dining', date: formatDateKey(new Date(2026, 11, 1)) },
    { id: '4', amount: 99.0, category: 'Travel', date: formatDateKey(new Date(2026, 10, 20)) }, // outside 7d window
  ];
  const agg = aggregateWeeklyExpenses(entries, ref);
  assert.equal(agg.total, 72);
  assert.equal(agg.byCategory.length, 2);
  assert.equal(agg.byCategory[0].category, 'Books');
  assert.equal(agg.byCategory[0].amount, 42);
  assert.equal(agg.byCategory[1].category, 'Dining');
  assert.equal(agg.byCategory[1].amount, 30);
});

test('validateBackupPayload accepts valid backups and rejects malformed inputs', () => {
  assert.equal(validateBackupPayload({ theme: 'noir', priorities: [], expenses: [] }).valid, true);
  assert.equal(validateBackupPayload({ theme: 'neon' }).valid, false);
  assert.equal(validateBackupPayload({ priorities: 'not-array' }).valid, false);
  assert.equal(validateBackupPayload(null).valid, false);
});
