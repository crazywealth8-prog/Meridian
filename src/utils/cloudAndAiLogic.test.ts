import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildWorkspaceContext,
  filterPaletteItems,
  normalizeExpenseCategory,
  parseQuickCommandResponse,
  shouldApplyRemoteState,
} from './cloudAndAiLogic.ts';
import {
  claimPreviewPasscode,
  verifyPasscodeHeader,
} from '../../api/_lib/auth.ts';

test('parseQuickCommandResponse parses raw and fenced JSON actions cleanly', () => {
  const expense = parseQuickCommandResponse(
    '```json\n{"action":"log_expense","amount":150,"category":"coffee","message":"Logged 150.00 to Coffee"}\n```'
  );
  assert.equal(expense.action, 'log_expense');
  if (expense.action === 'log_expense') {
    assert.equal(expense.amount, 150);
    assert.equal(expense.category, 'Coffee');
  }

  const priority = parseQuickCommandResponse(
    '{"action":"add_priority","text":"Revise organic chemistry","slot":2}'
  );
  assert.equal(priority.action, 'add_priority');
  if (priority.action === 'add_priority') {
    assert.equal(priority.text, 'Revise organic chemistry');
    assert.equal(priority.slot, 2);
  }

  const fallback = parseQuickCommandResponse('Plain concise response without JSON.');
  assert.equal(fallback.action, 'answer');
  assert.equal(fallback.message, 'Plain concise response without JSON.');
});

test('normalizeExpenseCategory maps informal terms to Meridian ledger categories', () => {
  assert.equal(normalizeExpenseCategory('espresso latte'), 'Coffee');
  assert.equal(normalizeExpenseCategory('uber ride'), 'Transport');
  assert.equal(normalizeExpenseCategory('organic chemistry textbook'), 'Books');
  assert.equal(normalizeExpenseCategory('unknown item'), 'Other');
});

test('buildWorkspaceContext summarizes today priorities, focus minutes, rituals, and journal', () => {
  const ctx = buildWorkspaceContext(
    {
      theme: 'noir',
      priorities: [
        { text: 'Ship sync endpoint', done: true },
        { text: 'Review chemistry notes', done: false },
      ],
      focusLogs: {
        '2026-12-06': { Study: 45, 'Deep Work': 60 },
      },
      rituals: {
        morning: [
          { label: 'Sunlight', done: true },
          { label: 'Hydrate', done: true },
        ],
        evening: [
          { label: 'Read', done: false },
          { label: 'Plan', done: false },
        ],
      },
      journal: [{ date: '2026-12-06', text: 'Quiet progress.' }],
      scratchpad: 'Draft thoughts.',
    },
    '2026-12-06'
  );

  assert.equal(ctx.focus.totalMinutesToday, 105);
  assert.equal(ctx.rituals.percent, 50);
  assert.equal(ctx.priorities.length, 2);
  assert.equal(ctx.recentJournal[0].text, 'Quiet progress.');
});

test('shouldApplyRemoteState prefers newer remote timestamp and rejects stale or invalid dates', () => {
  assert.equal(shouldApplyRemoteState('2026-12-06T12:00:10.000Z', Date.parse('2026-12-06T12:00:00.000Z')), true);
  assert.equal(shouldApplyRemoteState('2026-12-06T11:59:00.000Z', Date.parse('2026-12-06T12:00:00.000Z')), false);
  assert.equal(shouldApplyRemoteState(null, 0), false);
  assert.equal(shouldApplyRemoteState('2026-12-06T12:00:00.000Z', 0), true);
});

test('filterPaletteItems matches multi-token queries across label, group, and keywords', () => {
  const items = [
    { id: 'v-focus', label: 'Focus Atelier', group: 'Navigate', keywords: 'pomodoro timer rain sound' },
    { id: 't-parchment', label: 'Warm Parchment Theme', group: 'Theme', keywords: 'light paper bronze' },
  ];
  assert.equal(filterPaletteItems(items, 'pomodoro').length, 1);
  assert.equal(filterPaletteItems(items, 'theme bronze').length, 1);
  assert.equal(filterPaletteItems(items, 'nonexistent').length, 0);
});

test('server auth verifies MERIDIAN_PASSCODE with constant-time check and supports preview bootstrap', () => {
  const prev = process.env.MERIDIAN_PASSCODE;
  const prevClaimed = globalThis._meridianClaimedPasscode;

  try {
    process.env.MERIDIAN_PASSCODE = 'swiss-monograph-2026';
    assert.equal(verifyPasscodeHeader(undefined).ok, false);
    assert.equal(verifyPasscodeHeader('wrong-passcode').status, 401);
    assert.equal(verifyPasscodeHeader('swiss-monograph-2026').ok, true);

    delete process.env.MERIDIAN_PASSCODE;
    globalThis._meridianClaimedPasscode = undefined;

    const unclaimedCheck = verifyPasscodeHeader('anything');
    assert.equal(unclaimedCheck.ok, false);
    assert.equal(unclaimedCheck.needsSetup, true);

    const claim = claimPreviewPasscode('atelier-99');
    assert.equal(claim.ok, true);
    assert.equal(claimPreviewPasscode('second-attempt').status, 409);
    assert.equal(verifyPasscodeHeader('wrong').ok, false);
    assert.equal(verifyPasscodeHeader('atelier-99').ok, true);
  } finally {
    if (prev === undefined) delete process.env.MERIDIAN_PASSCODE;
    else process.env.MERIDIAN_PASSCODE = prev;
    globalThis._meridianClaimedPasscode = prevClaimed;
  }
});
