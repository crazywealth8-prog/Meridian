import crypto from 'node:crypto';

interface ClaimedPasscodeRecord {
  salt: string;
  hashHex: string;
}

declare global {
  var _meridianClaimedPasscode: ClaimedPasscodeRecord | undefined;
}

export interface PasscodeStatus {
  configured: boolean;
  mode: 'env' | 'claimed' | 'unclaimed';
}

export interface PasscodeCheckResult {
  ok: boolean;
  status: number;
  error?: string;
  needsSetup?: boolean;
}

function sha256Buffer(value: string): Buffer {
  return crypto.createHash('sha256').update(value, 'utf8').digest();
}

export function getEnvPasscode(): string {
  return (process.env.MERIDIAN_PASSCODE || '').trim();
}

export function getPasscodeStatus(): PasscodeStatus {
  if (getEnvPasscode().length > 0) {
    return { configured: true, mode: 'env' };
  }
  if (globalThis._meridianClaimedPasscode) {
    return { configured: true, mode: 'claimed' };
  }
  return { configured: false, mode: 'unclaimed' };
}

export function claimPreviewPasscode(rawPasscode: string): { ok: boolean; status: number; error?: string } {
  if (getEnvPasscode().length > 0) {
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
  globalThis._meridianClaimedPasscode = { salt, hashHex: derived };
  return { ok: true, status: 200 };
}

export function extractHeaderValue(header: string | string[] | undefined): string {
  if (Array.isArray(header)) return (header[0] || '').trim();
  return typeof header === 'string' ? header.trim() : '';
}

export function verifyPasscodeHeader(header: string | string[] | undefined): PasscodeCheckResult {
  const provided = extractHeaderValue(header);
  const envPasscode = getEnvPasscode();

  if (envPasscode.length > 0) {
    if (!provided) {
      return { ok: false, status: 401, error: 'Missing Meridian passcode.' };
    }
    const expectedDigest = sha256Buffer(envPasscode);
    const providedDigest = sha256Buffer(provided);
    if (!crypto.timingSafeEqual(expectedDigest, providedDigest)) {
      return { ok: false, status: 401, error: 'Invalid Meridian passcode.' };
    }
    return { ok: true, status: 200 };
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
    return { ok: true, status: 200 };
  }

  return {
    ok: false,
    status: 401,
    needsSetup: true,
    error: 'Passcode not yet configured. Set MERIDIAN_PASSCODE or claim a preview passcode in Cloud Sync.',
  };
}
