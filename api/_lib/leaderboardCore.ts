import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { neon } from '@neondatabase/serverless';
import type { HttpLikeRequest, HttpLikeResponse } from './syncCore.ts';
import {
  MEDICAL_EXAM_CONFIG,
  computePercentile,
  sortLeaderboard,
  summarizeLeaderboard,
  validateLeaderboardSubmission,
  type LeaderboardEntry,
  type MedicalSubject,
} from '../../src/utils/medicalExamLogic.ts';

const MAX_LEADERBOARD_ENTRIES = 250;
const LOCAL_STORE_PATH = path.resolve(process.cwd(), '.meridian-leaderboard.json');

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

function readLocalLeaderboard(storePath = LOCAL_STORE_PATH): LeaderboardEntry[] {
  try {
    if (!fs.existsSync(storePath)) return [];
    const raw = fs.readFileSync(storePath, 'utf8');
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed as LeaderboardEntry[];
  } catch {
    return [];
  }
}

function writeLocalLeaderboard(entries: LeaderboardEntry[], storePath = LOCAL_STORE_PATH): void {
  try {
    fs.writeFileSync(storePath, JSON.stringify(entries.slice(0, MAX_LEADERBOARD_ENTRIES), null, 2), 'utf8');
  } catch (err) {
    console.warn('Could not persist local leaderboard file:', err);
  }
}

function normalizeSubjectMarks(raw: unknown): Record<MedicalSubject, number> {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  return {
    Biology: Number(obj.Biology ?? 0) || 0,
    Chemistry: Number(obj.Chemistry ?? 0) || 0,
    Physics: Number(obj.Physics ?? 0) || 0,
    English: Number(obj.English ?? 0) || 0,
    GK: Number(obj.GK ?? 0) || 0,
  };
}

async function fetchNeonLeaderboard(databaseUrl: string): Promise<LeaderboardEntry[]> {
  const sql = neon(databaseUrl);
  await sql`
    CREATE TABLE IF NOT EXISTS meridian_medical_leaderboard (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      college TEXT NOT NULL,
      batch TEXT NOT NULL,
      exam_code TEXT NOT NULL,
      score DOUBLE PRECISION NOT NULL,
      correct INTEGER NOT NULL,
      wrong INTEGER NOT NULL,
      skipped INTEGER NOT NULL,
      accuracy_percent DOUBLE PRECISION NOT NULL,
      time_seconds INTEGER NOT NULL,
      passed BOOLEAN NOT NULL,
      subject_marks JSONB NOT NULL,
      submitted_at TIMESTAMPTZ DEFAULT NOW()
    )
  `;

  const rows = await sql`
    SELECT
      id,
      name,
      college,
      batch,
      exam_code,
      score,
      correct,
      wrong,
      skipped,
      accuracy_percent,
      time_seconds,
      passed,
      subject_marks,
      submitted_at
    FROM meridian_medical_leaderboard
    ORDER BY score DESC, correct DESC, wrong ASC, time_seconds ASC, submitted_at ASC
    LIMIT ${MAX_LEADERBOARD_ENTRIES}
  `;

  return rows.map((row) => {
    const r = row as Record<string, unknown>;
    return {
      id: String(r.id),
      name: String(r.name),
      college: String(r.college),
      batch: String(r.batch),
      examCode: String(r.exam_code),
      score: Number(r.score),
      correct: Number(r.correct),
      wrong: Number(r.wrong),
      skipped: Number(r.skipped),
      accuracyPercent: Number(r.accuracy_percent),
      timeSeconds: Number(r.time_seconds),
      passed: Boolean(r.passed),
      subjectMarks: normalizeSubjectMarks(r.subject_marks),
      submittedAt: r.submitted_at ? new Date(r.submitted_at as string | Date).toISOString() : new Date().toISOString(),
    };
  });
}

async function insertNeonLeaderboardEntry(databaseUrl: string, entry: LeaderboardEntry): Promise<void> {
  const sql = neon(databaseUrl);
  await sql`
    CREATE TABLE IF NOT EXISTS meridian_medical_leaderboard (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      college TEXT NOT NULL,
      batch TEXT NOT NULL,
      exam_code TEXT NOT NULL,
      score DOUBLE PRECISION NOT NULL,
      correct INTEGER NOT NULL,
      wrong INTEGER NOT NULL,
      skipped INTEGER NOT NULL,
      accuracy_percent DOUBLE PRECISION NOT NULL,
      time_seconds INTEGER NOT NULL,
      passed BOOLEAN NOT NULL,
      subject_marks JSONB NOT NULL,
      submitted_at TIMESTAMPTZ DEFAULT NOW()
    )
  `;

  await sql`
    INSERT INTO meridian_medical_leaderboard (
      id, name, college, batch, exam_code, score, correct, wrong, skipped,
      accuracy_percent, time_seconds, passed, subject_marks, submitted_at
    )
    VALUES (
      ${entry.id},
      ${entry.name},
      ${entry.college},
      ${entry.batch},
      ${entry.examCode},
      ${entry.score},
      ${entry.correct},
      ${entry.wrong},
      ${entry.skipped},
      ${entry.accuracyPercent},
      ${entry.timeSeconds},
      ${entry.passed},
      ${JSON.stringify(entry.subjectMarks)}::jsonb,
      ${entry.submittedAt}::timestamptz
    )
  `;
}

export async function handleLeaderboardRequest(
  req: HttpLikeRequest,
  res: HttpLikeResponse,
  options?: { localStorePath?: string }
) {
  if (res.setHeader) {
    res.setHeader('Cache-Control', 'no-store');
  }

  const method = (req.method || 'GET').toUpperCase();
  if (method !== 'GET' && method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed. Use GET or POST.' });
  }

  const databaseUrl = (process.env.DATABASE_URL || '').trim();
  const storePath = options?.localStorePath || LOCAL_STORE_PATH;
  const usePostgres = Boolean(databaseUrl) && !options?.localStorePath;

  try {
    if (method === 'GET') {
      const rawEntries = usePostgres
        ? await fetchNeonLeaderboard(databaseUrl)
        : readLocalLeaderboard(storePath);
      const sorted = sortLeaderboard(rawEntries);
      return res.status(200).json({
        ok: true,
        storage: usePostgres ? 'postgres' : 'local',
        examCode: MEDICAL_EXAM_CONFIG.examCode,
        entries: sorted,
        summary: summarizeLeaderboard(sorted),
      });
    }

    // POST new exam result -> automatically rank & return merit position
    const body = parseBody(req.body);
    const validated = validateLeaderboardSubmission(body);
    if (!validated.ok) {
      return res.status(400).json({ ok: false, error: validated.error });
    }

    const newEntry: LeaderboardEntry = {
      id: `m100_${crypto.randomBytes(6).toString('hex')}`,
      ...validated.entry,
      submittedAt: new Date().toISOString(),
    };

    let sorted: LeaderboardEntry[];
    if (usePostgres) {
      await insertNeonLeaderboardEntry(databaseUrl, newEntry);
      sorted = sortLeaderboard(await fetchNeonLeaderboard(databaseUrl));
    } else {
      const existing = readLocalLeaderboard(storePath);
      sorted = sortLeaderboard([...existing, newEntry]).slice(0, MAX_LEADERBOARD_ENTRIES);
      writeLocalLeaderboard(sorted, storePath);
    }

    const rankIdx = sorted.findIndex((e) => e.id === newEntry.id);
    const rank = rankIdx >= 0 ? rankIdx + 1 : sorted.length;
    const totalCandidates = sorted.length;
    const percentile = computePercentile(rank, totalCandidates);

    return res.status(200).json({
      ok: true,
      storage: usePostgres ? 'postgres' : 'local',
      entry: newEntry,
      rank,
      totalCandidates,
      percentile,
      entries: sorted,
      summary: summarizeLeaderboard(sorted),
    });
  } catch (err) {
    console.error('Meridian Leaderboard API error:', err);
    return res.status(500).json({
      ok: false,
      error: 'Could not reach the leaderboard storage service right now.',
    });
  }
}
