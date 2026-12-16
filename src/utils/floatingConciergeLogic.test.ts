import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampFloatingPosition,
  computeDefaultPosition,
  computeDockedPosition,
  isDragMovement,
  parseSavedConciergePrefs,
} from './floatingConciergeLogic';

test('clampFloatingPosition prevents floating concierge from ever leaving the viewport', () => {
  // Off top-left
  assert.deepEqual(clampFloatingPosition(-120, -40, 380, 520, 1440, 900, 12), { x: 12, y: 12 });
  // Off bottom-right
  assert.deepEqual(clampFloatingPosition(1600, 1200, 380, 520, 1440, 900, 12), {
    x: 1048,
    y: 368,
  });
  // Inside bounds stays exact
  assert.deepEqual(clampFloatingPosition(420, 180, 380, 520, 1440, 900, 12), { x: 420, y: 180 });
  // Narrow mobile viewport clamps cleanly to margin
  assert.deepEqual(clampFloatingPosition(200, 100, 360, 520, 390, 844, 12), { x: 18, y: 100 });
});

test('computeDefaultPosition and computeDockedPosition position companion cleanly', () => {
  assert.deepEqual(computeDefaultPosition(136, 44, 1440, 900, 24), { x: 1280, y: 832 });
  assert.deepEqual(computeDockedPosition(380, 520, 1440, 900, 56, 16), { x: 1044, y: 72 });
});

test('isDragMovement separates click taps from drags', () => {
  assert.equal(isDragMovement(100, 100, 102, 101, 5), false);
  assert.equal(isDragMovement(100, 100, 104, 103, 5), true);
  assert.equal(isDragMovement(100, 100, 120, 100, 5), true);
});

test('parseSavedConciergePrefs parses valid JSON and recovers safely from malformed data', () => {
  const valid = parseSavedConciergePrefs(
    JSON.stringify({ x: 640, y: 120, pillX: 1200, pillY: 800, docked: true, expanded: true })
  );
  assert.deepEqual(valid, {
    x: 640,
    y: 120,
    pillX: 1200,
    pillY: 800,
    docked: true,
    expanded: true,
  });

  const malformed = parseSavedConciergePrefs('{bad json');
  assert.deepEqual(malformed, {
    x: null,
    y: null,
    pillX: null,
    pillY: null,
    docked: false,
    expanded: false,
  });
});
