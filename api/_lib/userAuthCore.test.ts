import test from 'node:test';
import assert from 'node:assert/strict';
import {
  handleUserAuthRequest,
  validatePasswordStrength,
  maskEmailAddress,
  CHALLENGE_RESEND_COOLDOWN_MS,
  LOCKOUT_DURATION_MS,
  type AuthStore,
  type AuthUserRecord,
  type AuthChallengeRecord,
  type AuthSessionRecord,
} from './userAuthCore.ts';
import type { HttpLikeRequest, HttpLikeResponse } from './syncCore.ts';

function createMemoryStore(): AuthStore {
  const users = new Map<string, AuthUserRecord>();
  const challenges = new Map<string, AuthChallengeRecord>();
  const sessions = new Map<string, AuthSessionRecord>();

  return {
    mode: 'local',
    async findUserByEmail(email) {
      return users.get(email) || null;
    },
    async findUserById(userId) {
      for (const u of users.values()) {
        if (u.id === userId) return u;
      }
      return null;
    },
    async saveUser(u) {
      users.set(u.email, { ...u });
    },
    async saveChallenge(c) {
      challenges.set(c.challengeId, { ...c });
    },
    async getChallenge(id) {
      return challenges.get(id) || null;
    },
    async deleteChallenge(id) {
      challenges.delete(id);
    },
    async saveSession(s) {
      sessions.set(s.sid, { ...s });
    },
    async getSession(sid) {
      return sessions.get(sid) || null;
    },
    async deleteSession(sid) {
      sessions.delete(sid);
    },
  };
}

function createMockRes() {
  const state: { statusCode: number; body: Record<string, unknown> | null; headers: Record<string, string> } = {
    statusCode: 200,
    body: null,
    headers: {},
  };
  const res: HttpLikeResponse = {
    setHeader(name: string, value: string) {
      state.headers[name.toLowerCase()] = value;
    },
    status(code: number) {
      state.statusCode = code;
      return res;
    },
    json(payload: unknown) {
      state.body = payload as Record<string, unknown>;
    },
  };
  return { res, state };
}

test('validatePasswordStrength enforces 10+ chars, upper, lower, number, and symbol', () => {
  assert.equal(validatePasswordStrength('short1!A').valid, false);
  assert.equal(validatePasswordStrength('lowercaseonly1!').valid, false);
  assert.equal(validatePasswordStrength('UPPERCASEONLY1!').valid, false);
  assert.equal(validatePasswordStrength('NoNumbersHere!').valid, false);
  assert.equal(validatePasswordStrength('NoSymbolHere12').valid, false);
  assert.equal(validatePasswordStrength('Meridian#2026').valid, true);
  assert.equal(maskEmailAddress('tanvir.ahmed@example.com'), 'ta*****@example.com');
});

test('strict registration, 6-digit verification, session check, login 2FA, and logout work end-to-end', async () => {
  const store = createMemoryStore();
  let clock = 1_700_000_000_000;
  let lastDispatchedCode = '';

  const opts = {
    store,
    now: () => clock,
    deliverCode: async (_email: string, _name: string, code: string) => {
      lastDispatchedCode = code;
      return { deliveryMode: 'preview-channel' as const, previewCode: code };
    },
  };

  // 1. Weak password rejected
  {
    const req: HttpLikeRequest = {
      method: 'POST',
      headers: {},
      body: { action: 'register', name: 'Pranta', email: 'pranta@meridian.app', password: 'weak' },
    };
    const { res, state } = createMockRes();
    await handleUserAuthRequest(req, res, opts);
    assert.equal(state.statusCode, 400);
    assert.equal(state.body?.ok, false);
  }

  // 2. Strong registration creates unverified account & issues 6-digit challenge
  let challengeId = '';
  {
    const req: HttpLikeRequest = {
      method: 'POST',
      headers: {},
      body: {
        action: 'register',
        name: 'Pranta',
        email: 'pranta@meridian.app',
        password: 'Meridian@2026',
      },
    };
    const { res, state } = createMockRes();
    await handleUserAuthRequest(req, res, opts);
    assert.equal(state.statusCode, 200);
    assert.equal(state.body?.step, 'verify');
    assert.match(lastDispatchedCode, /^\d{6}$/);
    challengeId = String(state.body?.challengeId);
  }

  // 3. Wrong verification code rejected without granting token
  {
    const wrongCode = lastDispatchedCode === '000000' ? '111111' : '000000';
    const req: HttpLikeRequest = {
      method: 'POST',
      headers: {},
      body: { action: 'verify', challengeId, code: wrongCode },
    };
    const { res, state } = createMockRes();
    await handleUserAuthRequest(req, res, opts);
    assert.equal(state.statusCode, 401);
    assert.equal(state.body?.attemptsRemaining, 4);
  }

  // 4. Correct 6-digit code verifies account and mints Bearer session token
  let sessionToken = '';
  {
    const req: HttpLikeRequest = {
      method: 'POST',
      headers: {},
      body: { action: 'verify', challengeId, code: lastDispatchedCode },
    };
    const { res, state } = createMockRes();
    await handleUserAuthRequest(req, res, opts);
    assert.equal(state.statusCode, 200);
    assert.equal(state.body?.authenticated, true);
    sessionToken = String(state.body?.token || '');
    assert.ok(sessionToken.includes('.'));
  }

  // 5. Replaying same verification challenge fails (single-use)
  {
    const req: HttpLikeRequest = {
      method: 'POST',
      headers: {},
      body: { action: 'verify', challengeId, code: lastDispatchedCode },
    };
    const { res, state } = createMockRes();
    await handleUserAuthRequest(req, res, opts);
    assert.equal(state.statusCode, 401);
  }

  // 6. GET /api/auth validates Bearer token
  {
    const req: HttpLikeRequest = {
      method: 'GET',
      headers: { authorization: `Bearer ${sessionToken}` },
    };
    const { res, state } = createMockRes();
    await handleUserAuthRequest(req, res, opts);
    assert.equal(state.statusCode, 200);
    assert.equal(state.body?.authenticated, true);
  }

  // 7. Logout revokes session token immediately
  {
    const req: HttpLikeRequest = {
      method: 'POST',
      headers: { authorization: `Bearer ${sessionToken}` },
      body: { action: 'logout' },
    };
    const { res, state } = createMockRes();
    await handleUserAuthRequest(req, res, opts);
    assert.equal(state.statusCode, 200);

    const checkReq: HttpLikeRequest = {
      method: 'GET',
      headers: { authorization: `Bearer ${sessionToken}` },
    };
    const check = createMockRes();
    await handleUserAuthRequest(checkReq, check.res, opts);
    assert.equal(check.state.statusCode, 401);
  }

  // 8. Resend cooldown enforced on login 2FA
  {
    const loginReq: HttpLikeRequest = {
      method: 'POST',
      headers: {},
      body: { action: 'login', email: 'pranta@meridian.app', password: 'Meridian@2026' },
    };
    const loginRes = createMockRes();
    await handleUserAuthRequest(loginReq, loginRes.res, opts);
    assert.equal(loginRes.state.statusCode, 200);
    const loginCid = String(loginRes.state.body?.challengeId);

    // Immediate resend blocked
    const earlyResend = createMockRes();
    await handleUserAuthRequest(
      { method: 'POST', headers: {}, body: { action: 'resend', challengeId: loginCid } },
      earlyResend.res,
      opts
    );
    assert.equal(earlyResend.state.statusCode, 429);

    // After cooldown resend succeeds
    clock += CHALLENGE_RESEND_COOLDOWN_MS + 1000;
    const validResend = createMockRes();
    await handleUserAuthRequest(
      { method: 'POST', headers: {}, body: { action: 'resend', challengeId: loginCid } },
      validResend.res,
      opts
    );
    assert.equal(validResend.state.statusCode, 200);
  }
});

test('strict brute-force lockout engages after 5 failed password attempts and clears after 15 minutes', async () => {
  const store = createMemoryStore();
  let clock = 1_700_000_000_000;
  let code = '';
  const opts = {
    store,
    now: () => clock,
    deliverCode: async (_email: string, _name: string, c: string) => {
      code = c;
      return { deliveryMode: 'preview-channel' as const, previewCode: c };
    },
  };

  // Register & verify user
  const reg = createMockRes();
  await handleUserAuthRequest(
    {
      method: 'POST',
      headers: {},
      body: { action: 'register', name: 'Nadia', email: 'nadia@meridian.app', password: 'Strong@Password1' },
    },
    reg.res,
    opts
  );
  const ver = createMockRes();
  await handleUserAuthRequest(
    { method: 'POST', headers: {}, body: { action: 'verify', challengeId: reg.state.body?.challengeId, code } },
    ver.res,
    opts
  );
  assert.equal(ver.state.statusCode, 200);

  // 4 wrong passwords -> 401
  for (let i = 0; i < 4; i++) {
    const attempt = createMockRes();
    await handleUserAuthRequest(
      { method: 'POST', headers: {}, body: { action: 'login', email: 'nadia@meridian.app', password: 'WrongPassword!1' } },
      attempt.res,
      opts
    );
    assert.equal(attempt.state.statusCode, 401);
  }

  // 5th wrong password -> 429 locked
  const fifth = createMockRes();
  await handleUserAuthRequest(
    { method: 'POST', headers: {}, body: { action: 'login', email: 'nadia@meridian.app', password: 'WrongPassword!1' } },
    fifth.res,
    opts
  );
  assert.equal(fifth.state.statusCode, 429);
  assert.equal(fifth.state.body?.locked, true);

  // Even correct password blocked while locked
  const blockedCorrect = createMockRes();
  await handleUserAuthRequest(
    { method: 'POST', headers: {}, body: { action: 'login', email: 'nadia@meridian.app', password: 'Strong@Password1' } },
    blockedCorrect.res,
    opts
  );
  assert.equal(blockedCorrect.state.statusCode, 429);

  // After lockout window expires, correct password succeeds into 2FA verification
  clock += LOCKOUT_DURATION_MS + 1000;
  const unlocked = createMockRes();
  await handleUserAuthRequest(
    { method: 'POST', headers: {}, body: { action: 'login', email: 'nadia@meridian.app', password: 'Strong@Password1' } },
    unlocked.res,
    opts
  );
  assert.equal(unlocked.state.statusCode, 200);
  assert.equal(unlocked.state.body?.step, 'verify');
});
