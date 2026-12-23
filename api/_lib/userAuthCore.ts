import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { neon, type NeonQueryFunction } from '@neondatabase/serverless';
import type { HttpLikeRequest, HttpLikeResponse } from './syncCore.ts';

export interface AuthUserRecord {
  id: string;
  email: string;
  name: string;
  salt: string;
  passwordHash: string;
  verified: boolean;
  failedAttempts: number;
  lockedUntil: number;
  createdAt: string;
  lastLoginAt: string | null;
}

export interface AuthChallengeRecord {
  challengeId: string;
  userId: string;
  email: string;
  purpose: 'signup' | 'login';
  codeHash: string;
  attempts: number;
  maxAttempts: number;
  expiresAt: number;
  resendAvailableAt: number;
}

export interface AuthSessionRecord {
  sid: string;
  userId: string;
  email: string;
  name: string;
  verified: boolean;
  issuedAt: number;
  expiresAt: number;
}

export interface PasswordValidationResult {
  valid: boolean;
  checks: {
    minLength: boolean;
    hasUpper: boolean;
    hasLower: boolean;
    hasNumber: boolean;
    hasSpecial: boolean;
  };
  error?: string;
}

export const MAX_PASSWORD_FAILURES = 5;
export const LOCKOUT_DURATION_MS = 15 * 60 * 1000; // 15 minutes
export const CHALLENGE_TTL_MS = 5 * 60 * 1000; // 5 minutes
export const CHALLENGE_MAX_ATTEMPTS = 5;
export const CHALLENGE_RESEND_COOLDOWN_MS = 30 * 1000; // 30 seconds
export const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours

const WORKSPACE_ROOT = path.resolve(process.cwd());
const LOCAL_USERS_PATH = path.resolve(WORKSPACE_ROOT, '.meridian-auth-users.json');

declare global {
  var _meridianSessionSecret: Buffer | undefined;
  var _meridianAuthUsersMem: Map<string, AuthUserRecord> | undefined;
  var _meridianAuthChallengesMem: Map<string, AuthChallengeRecord> | undefined;
  var _meridianAuthSessionsMem: Map<string, AuthSessionRecord> | undefined;
}

function getSessionSecret(): Buffer {
  const envSecret = (process.env.AUTH_SESSION_SECRET || '').trim();
  if (envSecret.length >= 16) {
    return crypto.createHash('sha256').update(envSecret, 'utf8').digest();
  }
  if (!globalThis._meridianSessionSecret) {
    globalThis._meridianSessionSecret = crypto.randomBytes(32);
  }
  return globalThis._meridianSessionSecret;
}

function getChallengesMap(): Map<string, AuthChallengeRecord> {
  if (!globalThis._meridianAuthChallengesMem) {
    globalThis._meridianAuthChallengesMem = new Map();
  }
  return globalThis._meridianAuthChallengesMem;
}

function getSessionsMap(): Map<string, AuthSessionRecord> {
  if (!globalThis._meridianAuthSessionsMem) {
    globalThis._meridianAuthSessionsMem = new Map();
  }
  return globalThis._meridianAuthSessionsMem;
}

function ensureSafeLocalPath(targetPath: string): string {
  const resolved = path.resolve(targetPath);
  if (!resolved.startsWith(WORKSPACE_ROOT + path.sep)) {
    throw new Error('Unsafe storage path outside workspace.');
  }
  return resolved;
}

function loadLocalUsersMap(): Map<string, AuthUserRecord> {
  if (globalThis._meridianAuthUsersMem) {
    return globalThis._meridianAuthUsersMem;
  }
  const map = new Map<string, AuthUserRecord>();
  try {
    const safePath = ensureSafeLocalPath(LOCAL_USERS_PATH);
    if (fs.existsSync(safePath)) {
      const raw = fs.readFileSync(safePath, 'utf8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        for (const row of parsed) {
          if (row && typeof row.email === 'string' && typeof row.passwordHash === 'string') {
            map.set(row.email, row as AuthUserRecord);
          }
        }
      }
    }
  } catch {
    // start fresh if file unavailable or malformed
  }
  globalThis._meridianAuthUsersMem = map;
  return map;
}

function persistLocalUsersMap(map: Map<string, AuthUserRecord>): void {
  try {
    const safePath = ensureSafeLocalPath(LOCAL_USERS_PATH);
    const serialized = JSON.stringify(Array.from(map.values()), null, 2);
    fs.writeFileSync(safePath, serialized, { encoding: 'utf8', mode: 0o600 });
  } catch {
    // non-fatal on read-only serverless filesystems
  }
}

export function normalizeEmail(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().toLowerCase().slice(0, 160);
}

export function isValidEmail(email: string): boolean {
  if (!email || email.length > 160) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email);
}

export function sanitizeDisplayName(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/\s+/g, ' ').trim().slice(0, 80);
}

export function validatePasswordStrength(password: unknown): PasswordValidationResult {
  const value = typeof password === 'string' ? password : '';
  const checks = {
    minLength: value.length >= 10 && value.length <= 128,
    hasUpper: /[A-Z]/.test(value),
    hasLower: /[a-z]/.test(value),
    hasNumber: /[0-9]/.test(value),
    hasSpecial: /[^A-Za-z0-9\s]/.test(value),
  };
  const valid =
    checks.minLength &&
    checks.hasUpper &&
    checks.hasLower &&
    checks.hasNumber &&
    checks.hasSpecial;

  if (!valid) {
    return {
      valid: false,
      checks,
      error:
        'Password must be 10–128 characters and include uppercase, lowercase, number, and symbol.',
    };
  }
  return { valid: true, checks };
}

export function hashPassword(password: string, salt?: string): { salt: string; hashHex: string } {
  const actualSalt = salt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, actualSalt, 32).toString('hex');
  return { salt: actualSalt, hashHex: derived };
}

export function verifyPassword(password: string, salt: string, expectedHashHex: string): boolean {
  try {
    const derived = crypto.scryptSync(password, salt, 32);
    const expected = Buffer.from(expectedHashHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

function hashChallengeCode(challengeId: string, code: string): string {
  return crypto
    .createHash('sha256')
    .update(`${challengeId}:${code.trim()}`, 'utf8')
    .digest('hex');
}

function signSessionToken(sid: string): string {
  const sig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(sid, 'utf8')
    .digest('base64url');
  return `${sid}.${sig}`;
}

function verifyAndExtractSid(token: string): string | null {
  if (!token || typeof token !== 'string') return null;
  const dotIdx = token.indexOf('.');
  if (dotIdx <= 0 || dotIdx !== token.lastIndexOf('.')) return null;
  const sid = token.slice(0, dotIdx);
  const providedSig = token.slice(dotIdx + 1);
  if (!/^[a-f0-9]{32,64}$/.test(sid)) return null;

  const expectedSig = crypto
    .createHmac('sha256', getSessionSecret())
    .update(sid, 'utf8')
    .digest('base64url');

  const a = Buffer.from(providedSig, 'utf8');
  const b = Buffer.from(expectedSig, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }
  return sid;
}

function extractBearerToken(req: HttpLikeRequest): string {
  const raw = req.headers['authorization'];
  const val = Array.isArray(raw) ? raw[0] || '' : raw || '';
  const match = val.trim().match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : '';
}

function parseJsonBody(body: unknown): Record<string, unknown> {
  if (body && typeof body === 'object' && !Array.isArray(body)) {
    return body as Record<string, unknown>;
  }
  if (typeof body === 'string') {
    try {
      const parsed = JSON.parse(body);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      return {};
    }
  }
  return {};
}

export interface AuthStore {
  mode: 'postgres' | 'local';
  findUserByEmail(email: string): Promise<AuthUserRecord | null>;
  findUserById(userId: string): Promise<AuthUserRecord | null>;
  saveUser(user: AuthUserRecord): Promise<void>;
  saveChallenge(challenge: AuthChallengeRecord): Promise<void>;
  getChallenge(challengeId: string): Promise<AuthChallengeRecord | null>;
  deleteChallenge(challengeId: string): Promise<void>;
  saveSession(session: AuthSessionRecord): Promise<void>;
  getSession(sid: string): Promise<AuthSessionRecord | null>;
  deleteSession(sid: string): Promise<void>;
}

function createLocalAuthStore(): AuthStore {
  return {
    mode: 'local',
    async findUserByEmail(email: string) {
      const users = loadLocalUsersMap();
      return users.get(email) || null;
    },
    async findUserById(userId: string) {
      const users = loadLocalUsersMap();
      for (const user of users.values()) {
        if (user.id === userId) return user;
      }
      return null;
    },
    async saveUser(user: AuthUserRecord) {
      const users = loadLocalUsersMap();
      users.set(user.email, user);
      persistLocalUsersMap(users);
    },
    async saveChallenge(challenge: AuthChallengeRecord) {
      const map = getChallengesMap();
      const now = Date.now();
      for (const [key, item] of map.entries()) {
        if (item.expiresAt < now) map.delete(key);
      }
      map.set(challenge.challengeId, challenge);
    },
    async getChallenge(challengeId: string) {
      return getChallengesMap().get(challengeId) || null;
    },
    async deleteChallenge(challengeId: string) {
      getChallengesMap().delete(challengeId);
    },
    async saveSession(session: AuthSessionRecord) {
      const map = getSessionsMap();
      const now = Date.now();
      for (const [key, item] of map.entries()) {
        if (item.expiresAt < now) map.delete(key);
      }
      map.set(session.sid, session);
    },
    async getSession(sid: string) {
      return getSessionsMap().get(sid) || null;
    },
    async deleteSession(sid: string) {
      getSessionsMap().delete(sid);
    },
  };
}

let pgSchemaReady = false;

async function ensurePgAuthSchema(sql: NeonQueryFunction<false, false>): Promise<void> {
  if (pgSchemaReady) return;
  await sql`
    CREATE TABLE IF NOT EXISTS meridian_users (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      salt TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      verified BOOLEAN NOT NULL DEFAULT FALSE,
      failed_attempts INTEGER NOT NULL DEFAULT 0,
      locked_until BIGINT NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      last_login_at TIMESTAMPTZ
    );
  `;
  await sql`
    CREATE TABLE IF NOT EXISTS meridian_auth_challenges (
      challenge_id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      email TEXT NOT NULL,
      purpose TEXT NOT NULL,
      code_hash TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      max_attempts INTEGER NOT NULL DEFAULT 5,
      expires_at BIGINT NOT NULL,
      resend_available_at BIGINT NOT NULL
    );
  `;
  await sql`
    CREATE TABLE IF NOT EXISTS meridian_auth_sessions (
      sid TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      email TEXT NOT NULL,
      name TEXT NOT NULL,
      verified BOOLEAN NOT NULL DEFAULT TRUE,
      issued_at BIGINT NOT NULL,
      expires_at BIGINT NOT NULL
    );
  `;
  pgSchemaReady = true;
}

function createPostgresAuthStore(databaseUrl: string): AuthStore {
  const sql = neon(databaseUrl);

  function mapUserRow(row: Record<string, unknown>): AuthUserRecord {
    return {
      id: String(row.id),
      email: String(row.email),
      name: String(row.name),
      salt: String(row.salt),
      passwordHash: String(row.password_hash),
      verified: Boolean(row.verified),
      failedAttempts: Number(row.failed_attempts || 0),
      lockedUntil: Number(row.locked_until || 0),
      createdAt:
        row.created_at instanceof Date ? row.created_at.toISOString() : String(row.created_at || ''),
      lastLoginAt: row.last_login_at
        ? row.last_login_at instanceof Date
          ? row.last_login_at.toISOString()
          : String(row.last_login_at)
        : null,
    };
  }

  return {
    mode: 'postgres',
    async findUserByEmail(email: string) {
      await ensurePgAuthSchema(sql);
      const rows = (await sql`
        SELECT id, email, name, salt, password_hash, verified, failed_attempts, locked_until, created_at, last_login_at
        FROM meridian_users
        WHERE email = ${email}
        LIMIT 1;
      `) as Array<Record<string, unknown>>;
      return rows.length ? mapUserRow(rows[0]) : null;
    },
    async findUserById(userId: string) {
      await ensurePgAuthSchema(sql);
      const rows = (await sql`
        SELECT id, email, name, salt, password_hash, verified, failed_attempts, locked_until, created_at, last_login_at
        FROM meridian_users
        WHERE id = ${userId}
        LIMIT 1;
      `) as Array<Record<string, unknown>>;
      return rows.length ? mapUserRow(rows[0]) : null;
    },
    async saveUser(user: AuthUserRecord) {
      await ensurePgAuthSchema(sql);
      await sql`
        INSERT INTO meridian_users (
          id, email, name, salt, password_hash, verified, failed_attempts, locked_until, created_at, last_login_at
        )
        VALUES (
          ${user.id},
          ${user.email},
          ${user.name},
          ${user.salt},
          ${user.passwordHash},
          ${user.verified},
          ${user.failedAttempts},
          ${user.lockedUntil},
          ${user.createdAt},
          ${user.lastLoginAt}
        )
        ON CONFLICT (id)
        DO UPDATE SET
          name = EXCLUDED.name,
          salt = EXCLUDED.salt,
          password_hash = EXCLUDED.password_hash,
          verified = EXCLUDED.verified,
          failed_attempts = EXCLUDED.failed_attempts,
          locked_until = EXCLUDED.locked_until,
          last_login_at = EXCLUDED.last_login_at;
      `;
    },
    async saveChallenge(c: AuthChallengeRecord) {
      await ensurePgAuthSchema(sql);
      await sql`
        INSERT INTO meridian_auth_challenges (
          challenge_id, user_id, email, purpose, code_hash, attempts, max_attempts, expires_at, resend_available_at
        )
        VALUES (
          ${c.challengeId},
          ${c.userId},
          ${c.email},
          ${c.purpose},
          ${c.codeHash},
          ${c.attempts},
          ${c.maxAttempts},
          ${c.expiresAt},
          ${c.resendAvailableAt}
        )
        ON CONFLICT (challenge_id)
        DO UPDATE SET
          code_hash = EXCLUDED.code_hash,
          attempts = EXCLUDED.attempts,
          expires_at = EXCLUDED.expires_at,
          resend_available_at = EXCLUDED.resend_available_at;
      `;
    },
    async getChallenge(challengeId: string) {
      await ensurePgAuthSchema(sql);
      const rows = (await sql`
        SELECT challenge_id, user_id, email, purpose, code_hash, attempts, max_attempts, expires_at, resend_available_at
        FROM meridian_auth_challenges
        WHERE challenge_id = ${challengeId}
        LIMIT 1;
      `) as Array<Record<string, unknown>>;
      if (!rows.length) return null;
      const r = rows[0];
      return {
        challengeId: String(r.challenge_id),
        userId: String(r.user_id),
        email: String(r.email),
        purpose: r.purpose === 'signup' ? 'signup' : 'login',
        codeHash: String(r.code_hash),
        attempts: Number(r.attempts || 0),
        maxAttempts: Number(r.max_attempts || CHALLENGE_MAX_ATTEMPTS),
        expiresAt: Number(r.expires_at || 0),
        resendAvailableAt: Number(r.resend_available_at || 0),
      };
    },
    async deleteChallenge(challengeId: string) {
      await ensurePgAuthSchema(sql);
      await sql`DELETE FROM meridian_auth_challenges WHERE challenge_id = ${challengeId};`;
    },
    async saveSession(s: AuthSessionRecord) {
      await ensurePgAuthSchema(sql);
      await sql`
        INSERT INTO meridian_auth_sessions (sid, user_id, email, name, verified, issued_at, expires_at)
        VALUES (${s.sid}, ${s.userId}, ${s.email}, ${s.name}, ${s.verified}, ${s.issuedAt}, ${s.expiresAt})
        ON CONFLICT (sid)
        DO UPDATE SET expires_at = EXCLUDED.expires_at;
      `;
    },
    async getSession(sid: string) {
      await ensurePgAuthSchema(sql);
      const rows = (await sql`
        SELECT sid, user_id, email, name, verified, issued_at, expires_at
        FROM meridian_auth_sessions
        WHERE sid = ${sid}
        LIMIT 1;
      `) as Array<Record<string, unknown>>;
      if (!rows.length) return null;
      const r = rows[0];
      return {
        sid: String(r.sid),
        userId: String(r.user_id),
        email: String(r.email),
        name: String(r.name),
        verified: Boolean(r.verified),
        issuedAt: Number(r.issued_at || 0),
        expiresAt: Number(r.expires_at || 0),
      };
    },
    async deleteSession(sid: string) {
      await ensurePgAuthSchema(sql);
      await sql`DELETE FROM meridian_auth_sessions WHERE sid = ${sid};`;
    },
  };
}

function getDefaultAuthStore(): AuthStore {
  const dbUrl = (process.env.DATABASE_URL || '').trim();
  if (dbUrl && !dbUrl.includes('ep-example')) {
    return createPostgresAuthStore(dbUrl);
  }
  return createLocalAuthStore();
}

export interface CodeDeliveryResult {
  deliveryMode: 'email' | 'preview-channel';
  previewCode?: string;
}

async function dispatchVerificationCode(
  email: string,
  name: string,
  code: string,
  purpose: 'signup' | 'login'
): Promise<CodeDeliveryResult> {
  const resendKey = (process.env.RESEND_API_KEY || '').trim();
  const fromEmail = (process.env.RESEND_FROM_EMAIL || 'Meridian Security <onboarding@resend.dev>').trim();

  if (resendKey && !resendKey.startsWith('MY_')) {
    const subject =
      purpose === 'signup'
        ? `Meridian Verification Code: ${code}`
        : `Meridian Sign-In Verification Code: ${code}`;
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: fromEmail,
        to: [email],
        subject,
        text: `Hello ${name || 'Member'},\n\nYour single-use Meridian verification code is: ${code}\n\nThis code expires in 5 minutes. If you did not request this sign-in, ignore this email.`,
      }),
    });
    if (!response.ok) {
      throw new Error('Could not send verification email via configured mail provider.');
    }
    return { deliveryMode: 'email' };
  }

  return {
    deliveryMode: 'preview-channel',
    previewCode: code,
  };
}

export function maskEmailAddress(email: string): string {
  const parts = email.split('@');
  if (parts.length !== 2) return email;
  const local = parts[0];
  const domain = parts[1];
  if (local.length <= 2) return `${local[0] || '*'}***@${domain}`;
  return `${local.slice(0, 2)}${'*'.repeat(Math.min(5, local.length - 2))}@${domain}`;
}

export interface HandleUserAuthOptions {
  store?: AuthStore;
  now?: () => number;
  deliverCode?: typeof dispatchVerificationCode;
}

export async function handleUserAuthRequest(
  req: HttpLikeRequest,
  res: HttpLikeResponse,
  options: HandleUserAuthOptions = {}
): Promise<void> {
  res.setHeader?.('Cache-Control', 'no-store');
  const method = (req.method || 'GET').toUpperCase();
  const store = options.store || getDefaultAuthStore();
  const nowFn = options.now || (() => Date.now());
  const deliverFn = options.deliverCode || dispatchVerificationCode;

  if (method === 'OPTIONS') {
    res.status(204).json({});
    return;
  }

  try {
    // GET /api/auth -> Verify active Bearer session token
    if (method === 'GET') {
      const token = extractBearerToken(req);
      if (!token) {
        res.status(200).json({
          ok: true,
          authenticated: false,
          storage: store.mode,
          emailConfigured: Boolean((process.env.RESEND_API_KEY || '').trim()),
        });
        return;
      }

      const sid = verifyAndExtractSid(token);
      if (!sid) {
        res.status(401).json({
          ok: false,
          authenticated: false,
          error: 'Invalid or tampered session token.',
        });
        return;
      }

      const session = await store.getSession(sid);
      if (!session || session.expiresAt <= nowFn()) {
        if (session) await store.deleteSession(sid);
        res.status(401).json({
          ok: false,
          authenticated: false,
          error: 'Session has expired. Please sign in and verify again.',
        });
        return;
      }

      res.status(200).json({
        ok: true,
        authenticated: true,
        storage: store.mode,
        user: {
          id: session.userId,
          email: session.email,
          name: session.name,
          verified: session.verified,
        },
        expiresAt: new Date(session.expiresAt).toISOString(),
      });
      return;
    }

    if (method !== 'POST') {
      res.status(405).json({ ok: false, error: 'Method not allowed.' });
      return;
    }

    const body = parseJsonBody(req.body);
    const action = typeof body.action === 'string' ? body.action.trim().toLowerCase() : '';
    const now = nowFn();

    // 1. REGISTER (Creates unverified account + sends mandatory 6-digit verification code)
    if (action === 'register') {
      const email = normalizeEmail(body.email);
      const name = sanitizeDisplayName(body.name);
      const password = typeof body.password === 'string' ? body.password : '';

      if (!name || name.length < 2) {
        res.status(400).json({ ok: false, error: 'Please enter your full name (at least 2 characters).' });
        return;
      }
      if (!isValidEmail(email)) {
        res.status(400).json({ ok: false, error: 'Please enter a valid email address.' });
        return;
      }
      const pwCheck = validatePasswordStrength(password);
      if (!pwCheck.valid) {
        res.status(400).json({ ok: false, error: pwCheck.error, checks: pwCheck.checks });
        return;
      }

      const existing = await store.findUserByEmail(email);
      if (existing && existing.verified) {
        res.status(409).json({
          ok: false,
          error: 'An account with this email already exists. Please sign in instead.',
        });
        return;
      }

      const hashed = hashPassword(password);
      const user: AuthUserRecord = {
        id: existing ? existing.id : `usr_${crypto.randomBytes(10).toString('hex')}`,
        email,
        name,
        salt: hashed.salt,
        passwordHash: hashed.hashHex,
        verified: false,
        failedAttempts: 0,
        lockedUntil: 0,
        createdAt: existing ? existing.createdAt : new Date(now).toISOString(),
        lastLoginAt: null,
      };
      await store.saveUser(user);

      const challengeId = crypto.randomBytes(18).toString('hex');
      const code = String(crypto.randomInt(100000, 1000000));
      const challenge: AuthChallengeRecord = {
        challengeId,
        userId: user.id,
        email: user.email,
        purpose: 'signup',
        codeHash: hashChallengeCode(challengeId, code),
        attempts: 0,
        maxAttempts: CHALLENGE_MAX_ATTEMPTS,
        expiresAt: now + CHALLENGE_TTL_MS,
        resendAvailableAt: now + CHALLENGE_RESEND_COOLDOWN_MS,
      };
      await store.saveChallenge(challenge);

      const delivery = await deliverFn(user.email, user.name, code, 'signup');
      res.status(200).json({
        ok: true,
        step: 'verify',
        purpose: 'signup',
        challengeId,
        maskedEmail: maskEmailAddress(user.email),
        expiresInSeconds: Math.floor(CHALLENGE_TTL_MS / 1000),
        resendCooldownSeconds: Math.floor(CHALLENGE_RESEND_COOLDOWN_MS / 1000),
        deliveryMode: delivery.deliveryMode,
        ...(delivery.previewCode ? { previewCode: delivery.previewCode } : {}),
      });
      return;
    }

    // 2. LOGIN (Strict password check + brute-force lockout + mandatory 6-digit verification challenge)
    if (action === 'login') {
      const email = normalizeEmail(body.email);
      const password = typeof body.password === 'string' ? body.password : '';

      if (!isValidEmail(email) || !password) {
        res.status(400).json({ ok: false, error: 'Enter a valid email address and password.' });
        return;
      }

      const user = await store.findUserByEmail(email);
      if (!user) {
        res.status(401).json({ ok: false, error: 'Invalid email address or password.' });
        return;
      }

      if (user.lockedUntil > now) {
        const remainingSeconds = Math.ceil((user.lockedUntil - now) / 1000);
        res.status(429).json({
          ok: false,
          locked: true,
          remainingSeconds,
          error: `Account temporarily locked after repeated failed attempts. Try again in ${Math.ceil(remainingSeconds / 60)} min.`,
        });
        return;
      }

      const validPw = verifyPassword(password, user.salt, user.passwordHash);
      if (!validPw) {
        const nextFails = user.failedAttempts + 1;
        const lockedUntil = nextFails >= MAX_PASSWORD_FAILURES ? now + LOCKOUT_DURATION_MS : 0;
        await store.saveUser({
          ...user,
          failedAttempts: nextFails,
          lockedUntil,
        });
        if (lockedUntil > 0) {
          res.status(429).json({
            ok: false,
            locked: true,
            remainingSeconds: Math.ceil(LOCKOUT_DURATION_MS / 1000),
            error: 'Too many failed password attempts. Account locked for 15 minutes.',
          });
          return;
        }
        const left = MAX_PASSWORD_FAILURES - nextFails;
        res.status(401).json({
          ok: false,
          attemptsRemaining: left,
          error: `Invalid email address or password. ${left} attempt${left === 1 ? '' : 's'} remaining before lockout.`,
        });
        return;
      }

      // Reset failure counter on valid password, then require Step 2 verification code
      await store.saveUser({
        ...user,
        failedAttempts: 0,
        lockedUntil: 0,
      });

      const purpose: 'signup' | 'login' = user.verified ? 'login' : 'signup';
      const challengeId = crypto.randomBytes(18).toString('hex');
      const code = String(crypto.randomInt(100000, 1000000));
      const challenge: AuthChallengeRecord = {
        challengeId,
        userId: user.id,
        email: user.email,
        purpose,
        codeHash: hashChallengeCode(challengeId, code),
        attempts: 0,
        maxAttempts: CHALLENGE_MAX_ATTEMPTS,
        expiresAt: now + CHALLENGE_TTL_MS,
        resendAvailableAt: now + CHALLENGE_RESEND_COOLDOWN_MS,
      };
      await store.saveChallenge(challenge);

      const delivery = await deliverFn(user.email, user.name, code, purpose);
      res.status(200).json({
        ok: true,
        step: 'verify',
        purpose,
        challengeId,
        maskedEmail: maskEmailAddress(user.email),
        expiresInSeconds: Math.floor(CHALLENGE_TTL_MS / 1000),
        resendCooldownSeconds: Math.floor(CHALLENGE_RESEND_COOLDOWN_MS / 1000),
        deliveryMode: delivery.deliveryMode,
        ...(delivery.previewCode ? { previewCode: delivery.previewCode } : {}),
      });
      return;
    }

    // 3. VERIFY (Validates single-use 6-digit code in constant time -> mints signed Bearer session token)
    if (action === 'verify') {
      const challengeId = typeof body.challengeId === 'string' ? body.challengeId.trim() : '';
      const rawCode = typeof body.code === 'string' ? body.code.replace(/\D/g, '').trim() : '';

      if (!challengeId || rawCode.length !== 6) {
        res.status(400).json({ ok: false, error: 'Enter the complete 6-digit verification code.' });
        return;
      }

      const challenge = await store.getChallenge(challengeId);
      if (!challenge) {
        res.status(401).json({
          ok: false,
          expired: true,
          error: 'Verification challenge not found or already used. Please sign in again.',
        });
        return;
      }

      if (challenge.expiresAt <= now) {
        await store.deleteChallenge(challengeId);
        res.status(401).json({
          ok: false,
          expired: true,
          error: 'Verification code expired. Request a new code or sign in again.',
        });
        return;
      }

      if (challenge.attempts >= challenge.maxAttempts) {
        await store.deleteChallenge(challengeId);
        res.status(429).json({
          ok: false,
          expired: true,
          error: 'Maximum verification attempts exceeded. Please sign in again.',
        });
        return;
      }

      const providedHash = hashChallengeCode(challengeId, rawCode);
      const a = Buffer.from(providedHash, 'hex');
      const b = Buffer.from(challenge.codeHash, 'hex');
      const matches = a.length === b.length && crypto.timingSafeEqual(a, b);

      if (!matches) {
        const nextAttempts = challenge.attempts + 1;
        if (nextAttempts >= challenge.maxAttempts) {
          await store.deleteChallenge(challengeId);
          res.status(429).json({
            ok: false,
            expired: true,
            error: 'Too many invalid verification codes. Challenge revoked — please sign in again.',
          });
          return;
        }
        await store.saveChallenge({ ...challenge, attempts: nextAttempts });
        const left = challenge.maxAttempts - nextAttempts;
        res.status(401).json({
          ok: false,
          attemptsRemaining: left,
          error: `Incorrect verification code. ${left} attempt${left === 1 ? '' : 's'} remaining.`,
        });
        return;
      }

      // Single-use: burn challenge immediately
      await store.deleteChallenge(challengeId);

      const user = await store.findUserById(challenge.userId);
      if (!user) {
        res.status(401).json({ ok: false, error: 'Account could not be verified.' });
        return;
      }

      const verifiedUser: AuthUserRecord = {
        ...user,
        verified: true,
        failedAttempts: 0,
        lockedUntil: 0,
        lastLoginAt: new Date(now).toISOString(),
      };
      await store.saveUser(verifiedUser);

      const sid = crypto.randomBytes(24).toString('hex');
      const session: AuthSessionRecord = {
        sid,
        userId: verifiedUser.id,
        email: verifiedUser.email,
        name: verifiedUser.name,
        verified: true,
        issuedAt: now,
        expiresAt: now + SESSION_TTL_MS,
      };
      await store.saveSession(session);

      const token = signSessionToken(sid);
      res.status(200).json({
        ok: true,
        authenticated: true,
        token,
        user: {
          id: verifiedUser.id,
          email: verifiedUser.email,
          name: verifiedUser.name,
          verified: true,
        },
        expiresAt: new Date(session.expiresAt).toISOString(),
      });
      return;
    }

    // 4. RESEND (Issues fresh 6-digit code after cooldown)
    if (action === 'resend') {
      const challengeId = typeof body.challengeId === 'string' ? body.challengeId.trim() : '';
      if (!challengeId) {
        res.status(400).json({ ok: false, error: 'Missing verification challenge.' });
        return;
      }
      const existing = await store.getChallenge(challengeId);
      if (!existing) {
        res.status(401).json({
          ok: false,
          expired: true,
          error: 'Verification session expired. Please sign in again.',
        });
        return;
      }
      if (existing.resendAvailableAt > now) {
        const waitSec = Math.ceil((existing.resendAvailableAt - now) / 1000);
        res.status(429).json({
          ok: false,
          waitSeconds: waitSec,
          error: `Please wait ${waitSec}s before requesting a new verification code.`,
        });
        return;
      }

      const user = await store.findUserById(existing.userId);
      if (!user) {
        res.status(401).json({ ok: false, error: 'Account not found.' });
        return;
      }

      const newCode = String(crypto.randomInt(100000, 1000000));
      const updated: AuthChallengeRecord = {
        ...existing,
        codeHash: hashChallengeCode(existing.challengeId, newCode),
        attempts: 0,
        expiresAt: now + CHALLENGE_TTL_MS,
        resendAvailableAt: now + CHALLENGE_RESEND_COOLDOWN_MS,
      };
      await store.saveChallenge(updated);

      const delivery = await deliverFn(user.email, user.name, newCode, existing.purpose);
      res.status(200).json({
        ok: true,
        challengeId: existing.challengeId,
        maskedEmail: maskEmailAddress(user.email),
        expiresInSeconds: Math.floor(CHALLENGE_TTL_MS / 1000),
        resendCooldownSeconds: Math.floor(CHALLENGE_RESEND_COOLDOWN_MS / 1000),
        deliveryMode: delivery.deliveryMode,
        ...(delivery.previewCode ? { previewCode: delivery.previewCode } : {}),
      });
      return;
    }

    // 5. LOGOUT (Revokes active Bearer session on server)
    if (action === 'logout') {
      const token = extractBearerToken(req);
      const sid = verifyAndExtractSid(token);
      if (sid) {
        await store.deleteSession(sid);
      }
      res.status(200).json({ ok: true, authenticated: false });
      return;
    }

    res.status(400).json({ ok: false, error: 'Unsupported auth action.' });
  } catch (err) {
    console.error('Meridian /api/auth error:', err);
    res.status(500).json({
      ok: false,
      error: 'Authentication service encountered an error. Please try again.',
    });
  }
}
