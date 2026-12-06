import { neon } from '@neondatabase/serverless';
import {
  claimPreviewPasscode,
  getPasscodeStatus,
  verifyPasscodeHeader,
} from './auth.ts';

const MAX_PAYLOAD_BYTES = 2 * 1024 * 1024; // 2 MB guard

export interface HttpLikeRequest {
  method?: string;
  headers: Record<string, string | string[] | undefined>;
  query?: Record<string, string | string[] | undefined>;
  url?: string;
  body?: unknown;
}

export interface HttpLikeResponse {
  status: (code: number) => HttpLikeResponse;
  json: (body: unknown) => unknown;
  setHeader?: (name: string, value: string) => void;
}

function getQueryParam(req: HttpLikeRequest, key: string): string {
  if (req.query && key in req.query) {
    const val = req.query[key];
    return Array.isArray(val) ? String(val[0] || '') : String(val || '');
  }
  if (req.url) {
    try {
      const parsed = new URL(req.url, 'http://localhost');
      return parsed.searchParams.get(key) || '';
    } catch {
      return '';
    }
  }
  return '';
}

function parseBody(raw: unknown): Record<string, unknown> | null {
  if (!raw) return null;
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : null;
    } catch {
      return null;
    }
  }
  if (typeof raw === 'object' && !Array.isArray(raw)) {
    return raw as Record<string, unknown>;
  }
  return null;
}

export async function handleSyncRequest(req: HttpLikeRequest, res: HttpLikeResponse) {
  if (res.setHeader) {
    res.setHeader('Cache-Control', 'no-store');
  }

  const method = (req.method || 'GET').toUpperCase();

  // Lightweight status check (no sensitive data leaked)
  if (method === 'GET' && getQueryParam(req, 'status') === '1') {
    const passcodeStatus = getPasscodeStatus();
    return res.status(200).json({
      passcodeConfigured: passcodeStatus.configured,
      passcodeMode: passcodeStatus.mode,
      databaseConfigured: Boolean((process.env.DATABASE_URL || '').trim()),
      aiConfigured: Boolean(
        (process.env.GEMINI_API_KEY || '').trim() || (process.env.GROQ_API_KEY || '').trim()
      ),
    });
  }

  // One-time preview passcode bootstrap when MERIDIAN_PASSCODE env var is unset
  if (method === 'POST' && getQueryParam(req, 'setup') === '1') {
    const body = parseBody(req.body);
    const passcode = body && typeof body.passcode === 'string' ? body.passcode : '';
    const claimed = claimPreviewPasscode(passcode);
    if (!claimed.ok) {
      return res.status(claimed.status).json({ error: claimed.error });
    }
    return res.status(200).json({ ok: true, mode: 'claimed' });
  }

  if (method !== 'GET' && method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed. Use GET or POST.' });
  }

  const auth = verifyPasscodeHeader(req.headers['x-meridian-passcode']);
  if (!auth.ok || !auth.userId) {
    return res.status(auth.status).json({
      error: auth.error || 'Unauthorized.',
      needsSetup: Boolean(auth.needsSetup),
    });
  }

  const userId = auth.userId;
  const databaseUrl = (process.env.DATABASE_URL || '').trim();
  if (!databaseUrl) {
    return res.status(503).json({
      error: 'Neon Serverless Postgres is not configured on this server (set DATABASE_URL).',
      code: 'DB_UNCONFIGURED',
      userId,
    });
  }

  try {
    const sql = neon(databaseUrl);

    // Ensure table exists on first request
    await sql`
      CREATE TABLE IF NOT EXISTS meridian_state (
        id TEXT PRIMARY KEY,
        payload JSONB NOT NULL,
        updated_at TIMESTAMPTZ DEFAULT NOW()
      )
    `;

    if (method === 'GET') {
      const rows = await sql`
        SELECT payload, updated_at
        FROM meridian_state
        WHERE id = ${userId}
        LIMIT 1
      `;
      const row = rows[0] as { payload?: unknown; updated_at?: string | Date } | undefined;
      return res.status(200).json({
        userId,
        payload: row?.payload ?? null,
        updated_at: row?.updated_at ? new Date(row.updated_at).toISOString() : null,
      });
    }

    // POST upsert
    const body = parseBody(req.body);
    const payload =
      body && 'payload' in body && body.payload && typeof body.payload === 'object' && !Array.isArray(body.payload)
        ? body.payload
        : body;

    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      return res.status(400).json({ error: 'Invalid sync payload. Expected a JSON object.' });
    }

    const serialized = JSON.stringify(payload);
    if (Buffer.byteLength(serialized, 'utf8') > MAX_PAYLOAD_BYTES) {
      return res.status(413).json({ error: 'Workspace payload exceeds the 2 MB sync limit.' });
    }

    const rows = await sql`
      INSERT INTO meridian_state (id, payload, updated_at)
      VALUES (${userId}, ${serialized}::jsonb, NOW())
      ON CONFLICT (id)
      DO UPDATE SET payload = EXCLUDED.payload, updated_at = NOW()
      RETURNING updated_at
    `;

    const updatedAt = rows[0]?.updated_at
      ? new Date(rows[0].updated_at as string | Date).toISOString()
      : new Date().toISOString();

    return res.status(200).json({ ok: true, userId, updated_at: updatedAt });
  } catch (error) {
    console.error('Meridian Cloud Sync error:', error);
    return res.status(500).json({
      error: 'Cloud sync failed while communicating with Neon Postgres.',
      code: 'DB_ERROR',
    });
  }
}
