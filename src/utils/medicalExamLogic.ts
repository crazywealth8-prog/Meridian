export type MedicalSubject = 'Biology' | 'Chemistry' | 'Physics' | 'English' | 'GK';

export interface MedicalQuestion {
  id: number; // 1..100
  subject: MedicalSubject;
  paper: string; // e.g., "Botany", "Zoology", "1st Paper", "2nd Paper", "Grammar", "Liberation War"
  stem: string;
  options: [string, string, string, string];
  answerIndex: 0 | 1 | 2 | 3;
  explanation: string;
}

export interface SubjectBreakdown {
  subject: MedicalSubject;
  total: number;
  correct: number;
  wrong: number;
  skipped: number;
  marks: number;
}

export interface MedicalExamEvaluation {
  totalQuestions: number;
  correct: number;
  wrong: number;
  skipped: number;
  score: number; // rounded to 2 decimals: correct - wrong * 0.25
  accuracyPercent: number; // correct / (correct + wrong) * 100, or 0
  passed: boolean; // score >= 40
  timeSeconds: number;
  bySubject: Record<MedicalSubject, SubjectBreakdown>;
}

export interface LeaderboardEntry {
  id: string;
  name: string;
  college: string;
  batch: string;
  examCode: string;
  score: number;
  correct: number;
  wrong: number;
  skipped: number;
  accuracyPercent: number;
  timeSeconds: number;
  passed: boolean;
  subjectMarks: Record<MedicalSubject, number>;
  submittedAt: string;
}

export interface LeaderboardSummary {
  totalCandidates: number;
  averageScore: number;
  highestScore: number;
  passRate: number;
}

export const MEDICAL_EXAM_CONFIG = {
  examCode: 'HSC26-MED-100-A',
  title: 'Government Medical College Admission Model Test',
  session: 'Session 2026–27 (HSC ’26)',
  setCode: 'SET-A (ক)',
  fullMarks: 100,
  durationSeconds: 3600, // 60 minutes
  passMark: 40,
  negativeMark: 0.25,
  subjectOrder: ['Biology', 'Chemistry', 'Physics', 'English', 'GK'] as MedicalSubject[],
  subjectQuotas: {
    Biology: 30,
    Chemistry: 25,
    Physics: 20,
    English: 15,
    GK: 10,
  } as Record<MedicalSubject, number>,
};

export function evaluateMedicalExam(
  questions: readonly MedicalQuestion[],
  answers: Record<number, number | undefined>,
  timeSeconds: number
): MedicalExamEvaluation {
  const bySubject: Record<MedicalSubject, SubjectBreakdown> = {
    Biology: { subject: 'Biology', total: 0, correct: 0, wrong: 0, skipped: 0, marks: 0 },
    Chemistry: { subject: 'Chemistry', total: 0, correct: 0, wrong: 0, skipped: 0, marks: 0 },
    Physics: { subject: 'Physics', total: 0, correct: 0, wrong: 0, skipped: 0, marks: 0 },
    English: { subject: 'English', total: 0, correct: 0, wrong: 0, skipped: 0, marks: 0 },
    GK: { subject: 'GK', total: 0, correct: 0, wrong: 0, skipped: 0, marks: 0 },
  };

  let correct = 0;
  let wrong = 0;
  let skipped = 0;

  for (const q of questions) {
    const bucket = bySubject[q.subject];
    bucket.total += 1;
    const picked = answers[q.id];
    if (picked === undefined || picked === null || picked < 0 || picked > 3) {
      skipped += 1;
      bucket.skipped += 1;
    } else if (picked === q.answerIndex) {
      correct += 1;
      bucket.correct += 1;
    } else {
      wrong += 1;
      bucket.wrong += 1;
    }
  }

  for (const subj of MEDICAL_EXAM_CONFIG.subjectOrder) {
    const b = bySubject[subj];
    b.marks = Number((b.correct - b.wrong * MEDICAL_EXAM_CONFIG.negativeMark).toFixed(2));
  }

  const score = Number((correct - wrong * MEDICAL_EXAM_CONFIG.negativeMark).toFixed(2));
  const attempted = correct + wrong;
  const accuracyPercent = attempted > 0 ? Number(((correct / attempted) * 100).toFixed(1)) : 0;
  const safeTime = Math.max(1, Math.min(7200, Math.round(Number.isFinite(timeSeconds) ? timeSeconds : 0)));

  return {
    totalQuestions: questions.length,
    correct,
    wrong,
    skipped,
    score,
    accuracyPercent,
    passed: score >= MEDICAL_EXAM_CONFIG.passMark,
    timeSeconds: safeTime,
    bySubject,
  };
}

/**
 * Official DGME-style merit comparator:
 * 1. Higher net score
 * 2. More correct answers
 * 3. Fewer wrong answers
 * 4. Higher Biology score (classic MBBS tie-breaker)
 * 5. Faster completion time
 * 6. Earlier submission timestamp
 */
export function compareLeaderboardEntries(a: LeaderboardEntry, b: LeaderboardEntry): number {
  if (b.score !== a.score) return b.score - a.score;
  if (b.correct !== a.correct) return b.correct - a.correct;
  if (a.wrong !== b.wrong) return a.wrong - b.wrong;
  const bioDiff = (b.subjectMarks?.Biology ?? 0) - (a.subjectMarks?.Biology ?? 0);
  if (bioDiff !== 0) return bioDiff;
  if (a.timeSeconds !== b.timeSeconds) return a.timeSeconds - b.timeSeconds;
  return String(a.submittedAt).localeCompare(String(b.submittedAt));
}

export function sortLeaderboard(entries: readonly LeaderboardEntry[]): LeaderboardEntry[] {
  return [...entries].sort(compareLeaderboardEntries);
}

export function summarizeLeaderboard(entries: readonly LeaderboardEntry[]): LeaderboardSummary {
  if (!entries.length) {
    return {
      totalCandidates: 0,
      averageScore: 0,
      highestScore: 0,
      passRate: 0,
    };
  }
  let sum = 0;
  let max = -Infinity;
  let passedCount = 0;
  for (const e of entries) {
    sum += e.score;
    if (e.score > max) max = e.score;
    if (e.passed) passedCount += 1;
  }
  return {
    totalCandidates: entries.length,
    averageScore: Number((sum / entries.length).toFixed(2)),
    highestScore: Number(max.toFixed(2)),
    passRate: Number(((passedCount / entries.length) * 100).toFixed(1)),
  };
}

export function computePercentile(rank: number, totalCandidates: number): number {
  if (totalCandidates <= 1 || rank <= 1) return 100;
  const clampedRank = Math.max(1, Math.min(totalCandidates, rank));
  return Number((((totalCandidates - clampedRank) / (totalCandidates - 1)) * 100).toFixed(1));
}

export function formatExamClock(seconds: number): string {
  const s = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function sanitizeCandidateText(value: unknown, maxLen: number): string {
  if (typeof value !== 'string') return '';
  return value.replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

export function validateLeaderboardSubmission(
  raw: unknown
): { ok: true; entry: Omit<LeaderboardEntry, 'id' | 'submittedAt'> } | { ok: false; error: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'Invalid submission payload.' };
  }
  const obj = raw as Record<string, unknown>;
  const name = sanitizeCandidateText(obj.name, 60);
  if (name.length < 2) {
    return { ok: false, error: 'Candidate name must be at least 2 characters.' };
  }
  const college = sanitizeCandidateText(obj.college, 80) || 'HSC ’26 Candidate';
  const batch = sanitizeCandidateText(obj.batch, 24) || 'HSC ’26';
  const examCode = sanitizeCandidateText(obj.examCode, 40) || MEDICAL_EXAM_CONFIG.examCode;

  const correct = Math.round(Number(obj.correct));
  const wrong = Math.round(Number(obj.wrong));
  const skipped = Math.round(Number(obj.skipped));

  if (
    !Number.isFinite(correct) ||
    !Number.isFinite(wrong) ||
    !Number.isFinite(skipped) ||
    correct < 0 ||
    wrong < 0 ||
    skipped < 0 ||
    correct + wrong + skipped !== 100
  ) {
    return { ok: false, error: 'Question counts must sum to exactly 100.' };
  }

  const expectedScore = Number((correct - wrong * MEDICAL_EXAM_CONFIG.negativeMark).toFixed(2));
  const submittedScore = Number(obj.score);
  if (!Number.isFinite(submittedScore) || Math.abs(submittedScore - expectedScore) > 0.02) {
    return { ok: false, error: 'Score does not match the +1 / -0.25 marking scheme.' };
  }

  const timeSeconds = Math.round(Number(obj.timeSeconds));
  if (!Number.isFinite(timeSeconds) || timeSeconds < 1 || timeSeconds > 7200) {
    return { ok: false, error: 'Invalid exam duration.' };
  }

  const rawMarks = (obj.subjectMarks && typeof obj.subjectMarks === 'object'
    ? obj.subjectMarks
    : {}) as Record<string, unknown>;

  const clampMark = (val: unknown, max: number): number => {
    const n = Number(val);
    if (!Number.isFinite(n)) return 0;
    return Number(Math.max(-max * 0.25, Math.min(max, n)).toFixed(2));
  };

  const subjectMarks: Record<MedicalSubject, number> = {
    Biology: clampMark(rawMarks.Biology, 30),
    Chemistry: clampMark(rawMarks.Chemistry, 25),
    Physics: clampMark(rawMarks.Physics, 20),
    English: clampMark(rawMarks.English, 15),
    GK: clampMark(rawMarks.GK, 10),
  };

  const attempted = correct + wrong;
  const accuracyPercent = attempted > 0 ? Number(((correct / attempted) * 100).toFixed(1)) : 0;

  return {
    ok: true,
    entry: {
      name,
      college,
      batch,
      examCode,
      score: expectedScore,
      correct,
      wrong,
      skipped,
      accuracyPercent,
      timeSeconds,
      passed: expectedScore >= MEDICAL_EXAM_CONFIG.passMark,
      subjectMarks,
    },
  };
}
