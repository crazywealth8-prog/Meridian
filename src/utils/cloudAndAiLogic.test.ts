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
  parsePasscodeEntries,
  verifyPasscodeHeader,
} from '../../api/_lib/auth.ts';
import {
  buildMeridianSystemInstruction,
  MAX_CUSTOM_KNOWLEDGE_CHARS,
  sanitizeCustomKnowledge,
} from '../../api/_lib/meridianKnowledge.ts';
import { handleSyncRequest } from '../../api/_lib/syncCore.ts';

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

test('parsePasscodeEntries supports multi-user pairs, colons in secrets, and legacy single passcode', () => {
  assert.deepEqual(parsePasscodeEntries('pranta:1234, rahim:5678 , alex:ab:cd'), [
    { userId: 'pranta', passcode: '1234' },
    { userId: 'rahim', passcode: '5678' },
    { userId: 'alex', passcode: 'ab:cd' },
  ]);
  assert.deepEqual(parsePasscodeEntries('single-secret-99'), [
    { userId: 'primary', passcode: 'single-secret-99' },
  ]);
  assert.deepEqual(parsePasscodeEntries(' , :missingUser , emptyPass: , '), []);
});

test('server auth verifies multi-user MERIDIAN_PASSCODE, legacy single passcode, and preview bootstrap', () => {
  const prev = process.env.MERIDIAN_PASSCODE;
  const prevClaimed = globalThis._meridianClaimedPasscode;

  try {
    // 1. Multi-user comma-separated pairs
    process.env.MERIDIAN_PASSCODE = 'pranta:1234,rahim:5678';
    assert.equal(verifyPasscodeHeader(undefined).ok, false);
    assert.equal(verifyPasscodeHeader('pranta:1234').status, 401);
    assert.equal(verifyPasscodeHeader('wrong').status, 401);

    const prantaRes = verifyPasscodeHeader('1234');
    assert.equal(prantaRes.ok, true);
    assert.equal(prantaRes.userId, 'pranta');

    const rahimRes = verifyPasscodeHeader('5678');
    assert.equal(rahimRes.ok, true);
    assert.equal(rahimRes.userId, 'rahim');

    // 2. Backward-compatible plain passcode -> userId: 'primary'
    process.env.MERIDIAN_PASSCODE = 'swiss-monograph-2026';
    assert.equal(verifyPasscodeHeader('wrong-passcode').status, 401);
    const legacyRes = verifyPasscodeHeader('swiss-monograph-2026');
    assert.equal(legacyRes.ok, true);
    assert.equal(legacyRes.userId, 'primary');

    // 3. Preview bootstrap claim -> userId: 'primary'
    delete process.env.MERIDIAN_PASSCODE;
    globalThis._meridianClaimedPasscode = undefined;

    const unclaimedCheck = verifyPasscodeHeader('anything');
    assert.equal(unclaimedCheck.ok, false);
    assert.equal(unclaimedCheck.needsSetup, true);

    const claim = claimPreviewPasscode('atelier-99');
    assert.equal(claim.ok, true);
    assert.equal(claimPreviewPasscode('second-attempt').status, 409);
    assert.equal(verifyPasscodeHeader('wrong').ok, false);
    const claimedRes = verifyPasscodeHeader('atelier-99');
    assert.equal(claimedRes.ok, true);
    assert.equal(claimedRes.userId, 'primary');
  } finally {
    if (prev === undefined) delete process.env.MERIDIAN_PASSCODE;
    else process.env.MERIDIAN_PASSCODE = prev;
    globalThis._meridianClaimedPasscode = prevClaimed;
  }
});

test('handleSyncRequest returns isolated userId per authenticated passcode and rejects invalid passcodes', async () => {
  const prevPass = process.env.MERIDIAN_PASSCODE;
  const prevDb = process.env.DATABASE_URL;

  try {
    process.env.MERIDIAN_PASSCODE = 'pranta:1234,rahim:5678';
    delete process.env.DATABASE_URL;

    const createMockRes = () => {
      let statusCode = 200;
      let payload: unknown = null;
      return {
        status(code: number) {
          statusCode = code;
          return this;
        },
        json(body: unknown) {
          payload = body;
          return this;
        },
        getResult: () => ({ statusCode, payload: payload as Record<string, unknown> }),
      };
    };

    const unauthRes = createMockRes();
    await handleSyncRequest({ method: 'GET', headers: { 'x-meridian-passcode': 'nope' } }, unauthRes);
    assert.equal(unauthRes.getResult().statusCode, 401);

    const prantaRes = createMockRes();
    await handleSyncRequest({ method: 'GET', headers: { 'x-meridian-passcode': '1234' } }, prantaRes);
    assert.equal(prantaRes.getResult().statusCode, 503);
    assert.equal(prantaRes.getResult().payload.userId, 'pranta');

    const rahimRes = createMockRes();
    await handleSyncRequest({ method: 'GET', headers: { 'x-meridian-passcode': '5678' } }, rahimRes);
    assert.equal(rahimRes.getResult().statusCode, 503);
    assert.equal(rahimRes.getResult().payload.userId, 'rahim');
  } finally {
    if (prevPass === undefined) delete process.env.MERIDIAN_PASSCODE;
    else process.env.MERIDIAN_PASSCODE = prevPass;
    if (prevDb === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = prevDb;
  }
});

test('buildMeridianSystemInstruction grounds both modes on Meridian features and bounds custom owner facts', () => {
  const deepInstruction = buildMeridianSystemInstruction('deep');
  assert.match(deepInstruction, /01 Command/);
  assert.match(deepInstruction, /02 Focus Atelier/);
  assert.match(deepInstruction, /03 Rituals/);
  assert.match(deepInstruction, /04 Local Vault/);
  assert.match(deepInstruction, /05 Ledger & Journal/);
  assert.match(deepInstruction, /06 Mind Gym/);
  assert.match(deepInstruction, /07 Curations/);
  assert.match(deepInstruction, /Obsidian Noir/);
  assert.match(deepInstruction, /Warm Parchment/);
  assert.match(deepInstruction, /Celebration Gala/);
  assert.match(deepInstruction, /30-DAY 100% FREE USAGE EVENT/);
  assert.match(deepInstruction, /Neon Serverless Postgres/);
  assert.match(deepInstruction, /Never invent integrations/);
  assert.doesNotMatch(deepInstruction, /OWNER-PROVIDED WEBSITE FACTS/);

  const fastInstruction = buildMeridianSystemInstruction('fast', '  Owner: Pranta.\r\nSupport email: hello@meridian.studio  ');
  assert.match(fastInstruction, /ONLY valid raw JSON/);
  assert.match(fastInstruction, /home \(Command Center\)/);
  assert.match(fastInstruction, /atelier \(Focus & Study Atelier\)/);
  assert.match(fastInstruction, /curations \(Curations\)/);
  assert.match(fastInstruction, /OWNER-PROVIDED WEBSITE FACTS/);
  assert.match(fastInstruction, /Owner: Pranta\.\nSupport email: hello@meridian\.studio/);

  const navCurations = parseQuickCommandResponse('{"action":"switch_view","view":"curations"}');
  assert.deepEqual(navCurations, { action: 'switch_view', view: 'curations', message: undefined });

  const oversized = 'A'.repeat(MAX_CUSTOM_KNOWLEDGE_CHARS + 500);
  const sanitized = sanitizeCustomKnowledge(oversized);
  assert.equal(sanitized.length, MAX_CUSTOM_KNOWLEDGE_CHARS);
  assert.equal(sanitizeCustomKnowledge(null), '');
  assert.equal(sanitizeCustomKnowledge(12345), '');
});

