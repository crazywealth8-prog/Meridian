import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import nodemailer from 'nodemailer';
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

export type DeliveryMode = 'gmail' | 'email';

export interface CodeDeliveryContext {
  gmailAccessToken?: string;
  fetchImpl?: typeof fetch;
}

export interface CodeDeliveryResult {
  deliveryMode: DeliveryMode;
  provider: 'gmail' | 'resend' | 'brevo' | 'smtp';
  messageId?: string;
}

export class MailDeliveryError extends Error {
  statusCode: number;
  code: 'EMAIL_NOT_CONFIGURED' | 'GMAIL_UNAUTHORIZED' | 'DELIVERY_FAILED';

  constructor(
    statusCode: number,
    code: 'EMAIL_NOT_CONFIGURED' | 'GMAIL_UNAUTHORIZED' | 'DELIVERY_FAILED',
    message: string
  ) {
    super(message);
    this.name = 'MailDeliveryError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

export function sanitizeHeaderValue(value: string): string {
  return String(value || '')
    .replace(/[\r\n\0-\x1f\x7f]+/g, ' ')
    .trim()
    .slice(0, 200);
}

function escapeHtmlBasic(value: string): string {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildGmailRawMessage(params: {
  toEmail: string;
  recipientName: string;
  code: string;
  purpose: 'signup' | 'login';
}): string {
  const safeTo = sanitizeHeaderValue(params.toEmail);
  if (!isValidEmail(safeTo)) {
    throw new MailDeliveryError(400, 'DELIVERY_FAILED', 'Invalid recipient email address.');
  }
  const safeCode = String(params.code || '').replace(/\D/g, '').slice(0, 6);
  const safeName = sanitizeHeaderValue(params.recipientName) || 'Member';
  const actionLabel = params.purpose === 'signup' ? 'account verification' : 'sign-in verification';
  const subject = sanitizeHeaderValue(
    params.purpose === 'signup'
      ? `Meridian Verification Code: ${safeCode}`
      : `Meridian Sign-In Code: ${safeCode}`
  );
  const boundary = `meridian_${crypto.randomBytes(12).toString('hex')}`;

  const plainText = [
    `Hello ${safeName},`,
    '',
    `Your single-use Meridian ${actionLabel} code is: ${safeCode}`,
    '',
    'This code expires in 5 minutes and can only be used once.',
    'If you did not request this verification code, you can safely ignore this email.',
  ].join('\r\n');

  const htmlBody = [
    '<!DOCTYPE html><html><body style="margin:0;padding:24px;background:#0b0b0d;color:#f3f3f1;font-family:-apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif;">',
    '<div style="max-width:460px;margin:0 auto;padding:28px;border:1px solid #26262a;border-radius:10px;background:#121215;">',
    '<div style="font-size:11px;letter-spacing:0.18em;text-transform:uppercase;color:#c9a96e;margin-bottom:10px;">MERIDIAN SECURITY</div>',
    `<h2 style="margin:0 0 12px;font-size:20px;font-weight:600;color:#ffffff;">${params.purpose === 'signup' ? 'Verify Your Account' : 'Sign-In Verification'}</h2>`,
    `<p style="margin:0 0 18px;font-size:14px;line-height:1.55;color:#a1a1aa;">Hello ${escapeHtmlBasic(safeName)}, enter the single-use 6-digit code below to unlock Meridian:</p>`,
    `<div style="padding:16px 20px;border:1px solid rgba(201,169,110,0.4);border-radius:8px;background:#19181c;text-align:center;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:32px;font-weight:700;letter-spacing:0.32em;color:#e5c88c;">${safeCode}</div>`,
    '<p style="margin:18px 0 0;font-size:12px;line-height:1.5;color:#71717a;">This code expires in 5 minutes and is valid for one attempt session only. If you did not request it, ignore this message.</p>',
    '</div></body></html>',
  ].join('');

  const mime = [
    `To: ${safeTo}`,
    `Subject: ${subject}`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: 7bit',
    '',
    plainText,
    '',
    `--${boundary}`,
    'Content-Type: text/html; charset="UTF-8"',
    'Content-Transfer-Encoding: 7bit',
    '',
    htmlBody,
    '',
    `--${boundary}--`,
  ].join('\r\n');

  return Buffer.from(mime, 'utf8').toString('base64url');
}

export function getServerMailProvider(): 'resend' | 'brevo' | 'smtp' | null {
  const resendKey = (process.env.RESEND_API_KEY || '').trim();
  if (resendKey && !resendKey.startsWith('MY_')) return 'resend';

  const brevoKey = (process.env.BREVO_API_KEY || '').trim();
  if (brevoKey && !brevoKey.startsWith('MY_')) return 'brevo';

  const gmailUser = (process.env.GMAIL_USER || '').trim();
  const gmailPass = (process.env.GMAIL_APP_PASSWORD || '').trim();
  if (gmailUser && gmailPass && !gmailPass.startsWith('MY_')) return 'smtp';

  const smtpHost = (process.env.SMTP_HOST || '').trim();
  const smtpUser = (process.env.SMTP_USER || '').trim();
  const smtpPass = (process.env.SMTP_PASS || '').trim();
  if (smtpHost && smtpUser && smtpPass && !smtpPass.startsWith('MY_')) return 'smtp';

  return null;
}

function extractGmailAccessToken(req: HttpLikeRequest): string {
  const customHeader = req.headers['x-gmail-access-token'];
  const customVal = Array.isArray(customHeader) ? customHeader[0] || '' : customHeader || '';
  const candidate = customVal.trim() || extractBearerToken(req);
  if (!candidate || candidate.length > 4096 || /[\r\n\s]/.test(candidate)) {
    return '';
  }
  return candidate;
}

export async function dispatchVerificationCode(
  email: string,
  name: string,
  code: string,
  purpose: 'signup' | 'login',
  context: CodeDeliveryContext = {}
): Promise<CodeDeliveryResult> {
  const fetchFn = context.fetchImpl || fetch;
  const safeName = sanitizeHeaderValue(name) || 'Member';
  const subject = sanitizeHeaderValue(
    purpose === 'signup'
      ? `Meridian Verification Code: ${code}`
      : `Meridian Sign-In Code: ${code}`
  );
  const plainText = `Hello ${safeName},\n\nYour single-use Meridian verification code is: ${code}\n\nThis code expires in 5 minutes. If you did not request this sign-in, ignore this email.`;

  // 1. Real delivery via user's connected Gmail account (Gmail API)
  const gmailToken = (context.gmailAccessToken || '').trim();
  if (gmailToken) {
    const raw = buildGmailRawMessage({
      toEmail: email,
      recipientName: safeName,
      code,
      purpose,
    });
    const response = await fetchFn('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${gmailToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ raw }),
    });
    if (response.status === 401 || response.status === 403) {
      throw new MailDeliveryError(
        401,
        'GMAIL_UNAUTHORIZED',
        'Your Gmail connection expired or lacks send permission. Please click "Sign in with Google" again.'
      );
    }
    if (!response.ok) {
      let detail = '';
      try {
        const errJson = (await response.json()) as { error?: { message?: string } };
        detail = errJson?.error?.message ? ` (${errJson.error.message})` : '';
      } catch {
        // ignore JSON parse failure
      }
      throw new MailDeliveryError(
        502,
        'DELIVERY_FAILED',
        `Gmail could not deliver the verification email${detail}. Please try again.`
      );
    }
    let messageId: string | undefined;
    try {
      const okJson = (await response.json()) as { id?: string };
      if (okJson && typeof okJson.id === 'string') {
        messageId = okJson.id;
      }
    } catch {
      // optional metadata
    }
    return { deliveryMode: 'gmail', provider: 'gmail', messageId };
  }

  // 2. Server-side Resend API
  const resendKey = (process.env.RESEND_API_KEY || '').trim();
  const resendFrom = (process.env.RESEND_FROM_EMAIL || 'Meridian Security <onboarding@resend.dev>').trim();
  if (resendKey && !resendKey.startsWith('MY_')) {
    const response = await fetchFn('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resendKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        from: resendFrom,
        to: [email],
        subject,
        text: plainText,
      }),
    });
    if (!response.ok) {
      throw new MailDeliveryError(
        502,
        'DELIVERY_FAILED',
        'Could not send verification email via configured Resend provider.'
      );
    }
    return { deliveryMode: 'email', provider: 'resend' };
  }

  // 3. Server-side Brevo API
  const brevoKey = (process.env.BREVO_API_KEY || '').trim();
  const brevoFrom = (process.env.BREVO_FROM_EMAIL || '').trim();
  if (brevoKey && !brevoKey.startsWith('MY_')) {
    const response = await fetchFn('https://api.brevo.com/v3/smtp/email', {
      method: 'POST',
      headers: {
        'api-key': brevoKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        sender: { name: 'Meridian Security', email: brevoFrom || email },
        to: [{ email, name: safeName }],
        subject,
        textContent: plainText,
      }),
    });
    if (!response.ok) {
      throw new MailDeliveryError(
        502,
        'DELIVERY_FAILED',
        'Could not send verification email via configured Brevo provider.'
      );
    }
    return { deliveryMode: 'email', provider: 'brevo' };
  }

  // 4. Server-side Gmail App Password or generic SMTP via Nodemailer
  const gmailUser = (process.env.GMAIL_USER || '').trim();
  const gmailPass = (process.env.GMAIL_APP_PASSWORD || '').trim();
  const smtpHost = (process.env.SMTP_HOST || '').trim();
  const smtpPort = Number(process.env.SMTP_PORT || 587);
  const smtpUser = (process.env.SMTP_USER || '').trim();
  const smtpPass = (process.env.SMTP_PASS || '').trim();
  const smtpFrom = (process.env.SMTP_FROM || gmailUser || smtpUser).trim();

  if ((gmailUser && gmailPass && !gmailPass.startsWith('MY_')) || (smtpHost && smtpUser && smtpPass && !smtpPass.startsWith('MY_'))) {
    const transporter =
      gmailUser && gmailPass
        ? nodemailer.createTransport({
            service: 'gmail',
            auth: { user: gmailUser, pass: gmailPass },
          })
        : nodemailer.createTransport({
            host: smtpHost,
            port: smtpPort,
            secure: smtpPort === 465,
            auth: { user: smtpUser, pass: smtpPass },
          });

    const info = await transporter.sendMail({
      from: smtpFrom.includes('<') ? smtpFrom : `Meridian Security <${smtpFrom}>`,
      to: email,
      subject,
      text: plainText,
    });
    return { deliveryMode: 'email', provider: 'smtp', messageId: info?.messageId };
  }

  // 5. Fail closed: never leak a fake on-screen OTP when no real email transport is active
  throw new MailDeliveryError(
    503,
    'EMAIL_NOT_CONFIGURED',
    'No email delivery channel is active. Click "Sign in with Google" to send real 6-digit verification codes via Gmail.'
  );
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
  fetchImpl?: typeof fetch;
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
    // GET /api/auth -> Verify active Bearer session token + report server email provider readiness
    if (method === 'GET') {
      const serverProvider = getServerMailProvider();
      const token = extractBearerToken(req);
      if (!token) {
        res.status(200).json({
          ok: true,
          authenticated: false,
          storage: store.mode,
          emailConfigured: Boolean(serverProvider),
          emailProvider: serverProvider,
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
        emailConfigured: Boolean(serverProvider),
        emailProvider: serverProvider,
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

    // 1. REGISTER (Creates unverified account + sends mandatory 6-digit verification email)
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
      const gmailAccessToken = extractGmailAccessToken(req);

      // Dispatch real email BEFORE persisting challenge so failed delivery leaves no orphan state
      const delivery = await deliverFn(user.email, user.name, code, 'signup', {
        gmailAccessToken,
        fetchImpl: options.fetchImpl,
      });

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

      res.status(200).json({
        ok: true,
        step: 'verify',
        purpose: 'signup',
        challengeId,
        maskedEmail: maskEmailAddress(user.email),
        expiresInSeconds: Math.floor(CHALLENGE_TTL_MS / 1000),
        resendCooldownSeconds: Math.floor(CHALLENGE_RESEND_COOLDOWN_MS / 1000),
        deliveryMode: delivery.deliveryMode,
        provider: delivery.provider,
      });
      return;
    }

    // 2. LOGIN (Strict password check + brute-force lockout + mandatory 6-digit email verification)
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

      // Reset failure counter on valid password, then require Step 2 email verification code
      await store.saveUser({
        ...user,
        failedAttempts: 0,
        lockedUntil: 0,
      });

      const purpose: 'signup' | 'login' = user.verified ? 'login' : 'signup';
      const challengeId = crypto.randomBytes(18).toString('hex');
      const code = String(crypto.randomInt(100000, 1000000));
      const gmailAccessToken = extractGmailAccessToken(req);

      const delivery = await deliverFn(user.email, user.name, code, purpose, {
        gmailAccessToken,
        fetchImpl: options.fetchImpl,
      });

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

      res.status(200).json({
        ok: true,
        step: 'verify',
        purpose,
        challengeId,
        maskedEmail: maskEmailAddress(user.email),
        expiresInSeconds: Math.floor(CHALLENGE_TTL_MS / 1000),
        resendCooldownSeconds: Math.floor(CHALLENGE_RESEND_COOLDOWN_MS / 1000),
        deliveryMode: delivery.deliveryMode,
        provider: delivery.provider,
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

    // 4. RESEND (Issues fresh 6-digit code via real email after cooldown)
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
      const gmailAccessToken = extractGmailAccessToken(req);

      const delivery = await deliverFn(user.email, user.name, newCode, existing.purpose, {
        gmailAccessToken,
        fetchImpl: options.fetchImpl,
      });

      const updated: AuthChallengeRecord = {
        ...existing,
        codeHash: hashChallengeCode(existing.challengeId, newCode),
        attempts: 0,
        expiresAt: now + CHALLENGE_TTL_MS,
        resendAvailableAt: now + CHALLENGE_RESEND_COOLDOWN_MS,
      };
      await store.saveChallenge(updated);

      res.status(200).json({
        ok: true,
        challengeId: existing.challengeId,
        maskedEmail: maskEmailAddress(user.email),
        expiresInSeconds: Math.floor(CHALLENGE_TTL_MS / 1000),
        resendCooldownSeconds: Math.floor(CHALLENGE_RESEND_COOLDOWN_MS / 1000),
        deliveryMode: delivery.deliveryMode,
        provider: delivery.provider,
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
    if (err instanceof MailDeliveryError) {
      res.status(err.statusCode).json({
        ok: false,
        error: err.message,
        emailNotConfigured: err.code === 'EMAIL_NOT_CONFIGURED',
        gmailReauthRequired: err.code === 'GMAIL_UNAUTHORIZED',
      });
      return;
    }
    console.error('Meridian /api/auth error:', err);
    res.status(500).json({
      ok: false,
      error: 'Authentication service encountered an error. Please try again.',
    });
  }
}

