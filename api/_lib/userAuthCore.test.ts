import test from 'node:test';
import assert from 'node:assert/strict';
import {
  handleUserAuthRequest,
  validatePasswordStrength,
  maskEmailAddress,
  buildGmailRawMessage,
  sanitizeHeaderValue,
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

test('buildGmailRawMessage encodes RFC 2822 MIME message and strips header injection attempts', () => {
  assert.equal(sanitizeHeaderValue('Hello\r\nBcc: evil@attacker.com'), 'Hello Bcc: evil@attacker.com');

  const raw = buildGmailRawMessage({
    toEmail: 'crazywealth8@gmail.com',
    recipientName: 'Pranta\r\nBcc: attacker@evil.test',
    code: '482910',
    purpose: 'signup',
  });

  const decoded = Buffer.from(raw, 'base64url').toString('utf8');
  assert.match(decoded, /^To: crazywealth8@gmail\.com\r\n/);
  assert.match(decoded, /Subject: Meridian Verification Code: 482910\r\n/);
  assert.ok(decoded.includes('482910'));
  // Ensure no injected Bcc header line exists
  assert.equal(/^Bcc:/im.test(decoded), false);
});

test('real Gmail API dispatch sends OTP email without leaking code to HTTP response and handles 401/503 cleanly', async () => {
  const store = createMemoryStore();
  let capturedUrl = '';
  let capturedAuth = '';
  let capturedRaw = '';

  const mockFetch = (async (input: string | URL | Request, init?: RequestInit) => {
    capturedUrl = String(input);
    const headers = (init?.headers || {}) as Record<string, string>;
    capturedAuth = headers.Authorization || headers.authorization || '';
    const parsed = JSON.parse(String(init?.body || '{}')) as { raw?: string };
    capturedRaw = parsed.raw || '';
    return new Response(JSON.stringify({ id: 'gmail_msg_123' }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;

  // 1. Without Gmail token and without server mail env vars -> fail closed 503
  {
    const req: HttpLikeRequest = {
      method: 'POST',
      headers: {},
      body: {
        action: 'register',
        name: 'Pranta',
        email: 'crazywealth8@gmail.com',
        password: 'Meridian@2026',
      },
    };
    const { res, state } = createMockRes();
    await handleUserAuthRequest(req, res, { store, fetchImpl: mockFetch });
    assert.equal(state.statusCode, 503);
    assert.equal(state.body?.emailNotConfigured, true);
    assert.equal('previewCode' in (state.body || {}), false);
  }

  // 2. With valid Gmail Bearer token -> sends real Gmail API request and NEVER returns previewCode
  let challengeId = '';
  {
    const req: HttpLikeRequest = {
      method: 'POST',
      headers: { authorization: 'Bearer ya29.test-gmail-token' },
      body: {
        action: 'register',
        name: 'Pranta',
        email: 'crazywealth8@gmail.com',
        password: 'Meridian@2026',
      },
    };
    const { res, state } = createMockRes();
    await handleUserAuthRequest(req, res, { store, fetchImpl: mockFetch });
    assert.equal(state.statusCode, 200);
    assert.equal(state.body?.deliveryMode, 'gmail');
    assert.equal(state.body?.provider, 'gmail');
    assert.equal('previewCode' in (state.body || {}), false);
    assert.equal(capturedUrl, 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send');
    assert.equal(capturedAuth, 'Bearer ya29.test-gmail-token');
    challengeId = String(state.body?.challengeId || '');

    // Extract the real 6-digit OTP from the outgoing Gmail MIME email and verify it unlocks the account
    const decodedEmail = Buffer.from(capturedRaw, 'base64url').toString('utf8');
    const codeMatch = decodedEmail.match(/code is:\s*(\d{6})/);
    assert.ok(codeMatch && codeMatch[1]);

    const verifyRes = createMockRes();
    await handleUserAuthRequest(
      {
        method: 'POST',
        headers: {},
        body: { action: 'verify', challengeId, code: codeMatch[1] },
      },
      verifyRes.res,
      { store }
    );
    assert.equal(verifyRes.state.statusCode, 200);
    assert.equal(verifyRes.state.body?.authenticated, true);
  }

  // 3. Expired Gmail token (401 from Gmail API) returns 401 with gmailReauthRequired
  {
    const unauthorizedFetch = (async () =>
      new Response(JSON.stringify({ error: { code: 401, message: 'Invalid Credentials' } }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' },
      })) as typeof fetch;

    const req: HttpLikeRequest = {
      method: 'POST',
      headers: { authorization: 'Bearer ya29.expired-token' },
      body: {
        action: 'login',
        email: 'crazywealth8@gmail.com',
        password: 'Meridian@2026',
      },
    };
    const { res, state } = createMockRes();
    await handleUserAuthRequest(req, res, { store, fetchImpl: unauthorizedFetch });
    assert.equal(state.statusCode, 401);
    assert.equal(state.body?.gmailReauthRequired, true);
  }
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
      return { deliveryMode: 'gmail' as const, provider: 'gmail' as const };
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
      return { deliveryMode: 'gmail' as const, provider: 'gmail' as const };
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
