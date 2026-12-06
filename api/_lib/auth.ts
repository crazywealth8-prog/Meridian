import crypto from 'node:crypto';

interface ClaimedPasscodeRecord {
  userId: string;
  salt: string;
  hashHex: string;
}

declare global {
  var _meridianClaimedPasscode: ClaimedPasscodeRecord | undefined;
}

export interface PasscodeEntry {
  userId: string;
  passcode: string;
}

export interface PasscodeStatus {
  configured: boolean;
  mode: 'env' | 'claimed' | 'unclaimed';
  userCount?: number;
}

export interface PasscodeCheckResult {
  ok: boolean;
  status: number;
  userId?: string;
  error?: string;
  needsSetup?: boolean;
}

function sha256Buffer(value: string): Buffer {
  return crypto.createHash('sha256').update(value, 'utf8').digest();
}

function sanitizeUserId(raw: string): string {
  const cleaned = raw.trim().replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 64);
  return cleaned;
}

export function getEnvPasscode(): string {
  return (process.env.MERIDIAN_PASSCODE || '').trim();
}

export function parsePasscodeEntries(rawEnv: string): PasscodeEntry[] {
  const trimmedEnv = (rawEnv || '').trim();
  if (!trimmedEnv) return [];

  const entries: PasscodeEntry[] = [];
  const parts = trimmedEnv.split(',');

  for (const part of parts) {
    const token = part.trim();
    if (!token) continue;

    const colonIdx = token.indexOf(':');
    if (colonIdx === -1) {
      // Backward-compatible single plain passcode without ":"
      entries.push({ userId: 'primary', passcode: token });
    } else {
      const userId = sanitizeUserId(token.slice(0, colonIdx));
      const passcode = token.slice(colonIdx + 1).trim();
      if (userId && passcode) {
        entries.push({ userId, passcode });
      }
    }
  }

  return entries;
}

export function getPasscodeStatus(): PasscodeStatus {
  const entries = parsePasscodeEntries(getEnvPasscode());
  if (entries.length > 0) {
    return { configured: true, mode: 'env', userCount: entries.length };
  }
  if (globalThis._meridianClaimedPasscode) {
    return { configured: true, mode: 'claimed', userCount: 1 };
  }
  return { configured: false, mode: 'unclaimed', userCount: 0 };
}

export function claimPreviewPasscode(rawPasscode: string): { ok: boolean; status: number; error?: string } {
  if (parsePasscodeEntries(getEnvPasscode()).length > 0) {
    return {
      ok: false,
      status: 409,
      error: 'Passcode is already managed by server environment configuration.',
    };
  }
  if (globalThis._meridianClaimedPasscode) {
    return {
      ok: false,
      status: 409,
      error: 'Preview passcode has already been claimed on this server instance.',
    };
  }
  const trimmed = typeof rawPasscode === 'string' ? rawPasscode.trim() : '';
  if (trimmed.length < 4 || trimmed.length > 128) {
    return {
      ok: false,
      status: 400,
      error: 'Passcode must be between 4 and 128 characters.',
    };
  }
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(trimmed, salt, 32).toString('hex');
  globalThis._meridianClaimedPasscode = { userId: 'primary', salt, hashHex: derived };
  return { ok: true, status: 200 };
}

export function extractHeaderValue(header: string | string[] | undefined): string {
  if (Array.isArray(header)) return (header[0] || '').trim();
  return typeof header === 'string' ? header.trim() : '';
}

export function verifyPasscodeHeader(header: string | string[] | undefined): PasscodeCheckResult {
  const provided = extractHeaderValue(header);
  const envEntries = parsePasscodeEntries(getEnvPasscode());

  if (envEntries.length > 0) {
    if (!provided) {
      return { ok: false, status: 401, error: 'Missing Meridian passcode.' };
    }
    const providedDigest = sha256Buffer(provided);
    let matchedUserId: string | null = null;

    // Evaluate every configured entry in constant time to avoid timing leaks
    for (const entry of envEntries) {
      const expectedDigest = sha256Buffer(entry.passcode);
      if (crypto.timingSafeEqual(expectedDigest, providedDigest) && matchedUserId === null) {
        matchedUserId = entry.userId;
      }
    }

    if (!matchedUserId) {
      return { ok: false, status: 401, error: 'Invalid Meridian passcode.' };
    }
    return { ok: true, status: 200, userId: matchedUserId };
  }

  const claimed = globalThis._meridianClaimedPasscode;
  if (claimed) {
    if (!provided) {
      return { ok: false, status: 401, error: 'Missing Meridian passcode.' };
    }
    const derived = crypto.scryptSync(provided, claimed.salt, 32);
    const expected = Buffer.from(claimed.hashHex, 'hex');
    if (derived.length !== expected.length || !crypto.timingSafeEqual(derived, expected)) {
      return { ok: false, status: 401, error: 'Invalid Meridian passcode.' };
    }
    return { ok: true, status: 200, userId: claimed.userId || 'primary' };
  }

  return {
    ok: false,
    status: 401,
    needsSetup: true,
    error: 'Passcode not yet configured. Set MERIDIAN_PASSCODE or claim a preview passcode in Cloud Sync.',
  };
}
