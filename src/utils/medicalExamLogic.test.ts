import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { MEDICAL_100_QUESTIONS } from '../data/medical100Questions.ts';
import {
  MEDICAL_EXAM_CONFIG,
  computePercentile,
  evaluateMedicalExam,
  formatExamClock,
  sortLeaderboard,
  summarizeLeaderboard,
  validateLeaderboardSubmission,
  type LeaderboardEntry,
} from './medicalExamLogic.ts';
import { handleLeaderboardRequest } from '../../api/_lib/leaderboardCore.ts';

test('MEDICAL_100_QUESTIONS strictly follows the 100-mark DGME HSC 26 distribution and integrity rules', () => {
  assert.equal(MEDICAL_100_QUESTIONS.length, 100);
  const counts: Record<string, number> = {
    Biology: 0,
    Chemistry: 0,
    Physics: 0,
    English: 0,
    GK: 0,
  };

  MEDICAL_100_QUESTIONS.forEach((q, idx) => {
    assert.equal(q.id, idx + 1, `Expected sequential ID ${idx + 1}`);
    assert.ok(q.stem.trim().length >= 10, `Question ${q.id} stem too short`);
    assert.equal(q.options.length, 4, `Question ${q.id} must have 4 options`);
    const uniqueOpts = new Set(q.options.map((o) => o.trim().toLowerCase()));
    assert.equal(uniqueOpts.size, 4, `Question ${q.id} options must be distinct`);
    assert.ok(q.answerIndex >= 0 && q.answerIndex <= 3, `Question ${q.id} invalid answerIndex`);
    assert.ok(q.explanation.trim().length >= 8, `Question ${q.id} missing explanation`);
    counts[q.subject] += 1;
  });

  assert.deepEqual(counts, MEDICAL_EXAM_CONFIG.subjectQuotas);
});

test('evaluateMedicalExam applies +1 / -0.25 negative marking, pass cutoff, and subject breakdowns accurately', () => {
  const answers: Record<number, number> = {};
  // Answer first 60 correctly, next 20 wrong, leave 20 skipped -> 60 - (20 * 0.25) = 55.00
  for (let i = 0; i < 60; i++) {
    const q = MEDICAL_100_QUESTIONS[i];
    answers[q.id] = q.answerIndex;
  }
  for (let i = 60; i < 80; i++) {
    const q = MEDICAL_100_QUESTIONS[i];
    answers[q.id] = (q.answerIndex + 1) % 4;
  }

  const result = evaluateMedicalExam(MEDICAL_100_QUESTIONS, answers, 2480);
  assert.equal(result.correct, 60);
  assert.equal(result.wrong, 20);
  assert.equal(result.skipped, 20);
  assert.equal(result.score, 55);
  assert.equal(result.accuracyPercent, 75);
  assert.equal(result.passed, true);
  assert.equal(result.bySubject.Biology.marks, 30);
  assert.equal(result.bySubject.Chemistry.marks, 25);
  assert.equal(result.bySubject.Physics.correct, 5);
  assert.equal(result.bySubject.Physics.wrong, 15);
  assert.equal(result.bySubject.Physics.marks, 1.25);
  assert.equal(formatExamClock(3599), '59:59');
});

test('sortLeaderboard enforces DGME tie-breaking (score, correct, wrong, Biology marks, time)', () => {
  const mk = (overrides: Partial<LeaderboardEntry>): LeaderboardEntry => ({
    id: 'id',
    name: 'Student',
    college: 'DMC Prep',
    batch: 'HSC ’26',
    examCode: MEDICAL_EXAM_CONFIG.examCode,
    score: 70,
    correct: 72,
    wrong: 8,
    skipped: 20,
    accuracyPercent: 90,
    timeSeconds: 2400,
    passed: true,
    subjectMarks: { Biology: 24, Chemistry: 18, Physics: 14, English: 9, GK: 5 },
    submittedAt: '2026-12-16T10:00:00.000Z',
    ...overrides,
  });

  const sorted = sortLeaderboard([
    mk({ id: 'slow', name: 'Slow', score: 75, correct: 76, wrong: 4, timeSeconds: 3100 }),
    mk({ id: 'bioHigh', name: 'BioHigh', score: 75, correct: 76, wrong: 4, subjectMarks: { Biology: 28, Chemistry: 17, Physics: 15, English: 10, GK: 5 }, timeSeconds: 3200 }),
    mk({ id: 'top', name: 'Top', score: 82.5, correct: 84, wrong: 6, skipped: 10 }),
  ]);

  assert.deepEqual(
    sorted.map((s) => s.id),
    ['top', 'bioHigh', 'slow']
  );
  assert.equal(computePercentile(1, 10), 100);
  assert.equal(computePercentile(10, 10), 0);
  const summary = summarizeLeaderboard(sorted);
  assert.equal(summary.totalCandidates, 3);
  assert.equal(summary.highestScore, 82.5);
  assert.equal(summary.passRate, 100);
});

test('validateLeaderboardSubmission rejects tampered score math and sanitizes valid entries', () => {
  const tampered = validateLeaderboardSubmission({
    name: 'Cheater',
    score: 99,
    correct: 50,
    wrong: 10,
    skipped: 40,
    timeSeconds: 1200,
  });
  assert.equal(tampered.ok, false);

  const valid = validateLeaderboardSubmission({
    name: '  Arafat   Rahman  ',
    college: 'Notre Dame College',
    batch: 'HSC ’26',
    score: 71.5,
    correct: 74,
    wrong: 10,
    skipped: 16,
    timeSeconds: 2840,
    subjectMarks: { Biology: 26, Chemistry: 19, Physics: 13.5, English: 8, GK: 5 },
  });
  assert.equal(valid.ok, true);
  if (valid.ok) {
    assert.equal(valid.entry.name, 'Arafat Rahman');
    assert.equal(valid.entry.passed, true);
  }
});

test('handleLeaderboardRequest automatically persists and ranks submissions across candidates', async () => {
  const tmpFile = path.join(os.tmpdir(), `meridian-lb-test-${Date.now()}.json`);
  const createMockRes = () => {
    let statusCode = 200;
    let body: unknown = null;
    return {
      status(code: number) {
        statusCode = code;
        return this;
      },
      json(payload: unknown) {
        body = payload;
        return this;
      },
      get result() {
        return { statusCode, body: body as Record<string, unknown> };
      },
    };
  };

  try {
    const r1 = createMockRes();
    await handleLeaderboardRequest(
      {
        method: 'POST',
        headers: {},
        body: {
          name: 'Nusrat Jahan',
          college: 'Viqarunnisa Noon College',
          score: 68.75,
          correct: 71,
          wrong: 9,
          skipped: 20,
          timeSeconds: 2600,
          subjectMarks: { Biology: 25, Chemistry: 18, Physics: 12.75, English: 8, GK: 5 },
        },
      },
      r1,
      { localStorePath: tmpFile }
    );
    assert.equal(r1.result.statusCode, 200);
    assert.equal(r1.result.body.rank, 1);

    const r2 = createMockRes();
    await handleLeaderboardRequest(
      {
        method: 'POST',
        headers: {},
        body: {
          name: 'Tanvir Ahmed',
          college: 'Dhaka College',
          score: 79.25,
          correct: 81,
          wrong: 7,
          skipped: 12,
          timeSeconds: 2950,
          subjectMarks: { Biology: 28, Chemistry: 20, Physics: 15.25, English: 10, GK: 6 },
        },
      },
      r2,
      { localStorePath: tmpFile }
    );
    assert.equal(r2.result.statusCode, 200);
    assert.equal(r2.result.body.rank, 1);
    assert.equal(r2.result.body.totalCandidates, 2);

    const rGet = createMockRes();
    await handleLeaderboardRequest({ method: 'GET', headers: {} }, rGet, { localStorePath: tmpFile });
    assert.equal(rGet.result.statusCode, 200);
    const entries = rGet.result.body.entries as LeaderboardEntry[];
    assert.equal(entries.length, 2);
    assert.equal(entries[0].name, 'Tanvir Ahmed');
    assert.equal(entries[1].name, 'Nusrat Jahan');
  } finally {
    if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
  }
});
