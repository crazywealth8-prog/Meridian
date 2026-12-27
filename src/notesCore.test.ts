import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BIOLOGY_NOTE_ID,
  BIOLOGY_PDF_URL,
  CHEMISTRY_NOTE_ID,
  CHEMISTRY_PDF_URL,
  extractSubjects,
  filterNotes,
  formatFileSize,
  MAX_PDF_UPLOAD_BYTES,
  mergeSeededNotes,
  summarizeNotesForContext,
  validateUploadedNoteFile,
  type StudyNote,
} from './notesCore.ts';

const SAMPLE_NOTES: StudyNote[] = [
  {
    id: BIOLOGY_NOTE_ID,
    title: 'জীববিজ্ঞান (Biology) — Compressed Test Suggestion (HSC 27)',
    subject: 'Biology',
    kind: 'pdf',
    subtitle: 'HSC 27 · ১ম ও ২য় পত্র | CQ + MCQ · 30 Pages · ASG Compressed Note',
    updated: '2026-12-27',
    pdfUrl: BIOLOGY_PDF_URL,
    fileName: 'biology_hsc27_compressed_test_suggestion.pdf',
    fileSizeBytes: 2480534,
    pageCount: 30,
    body: 'জীববিজ্ঞান ১ম ও ২য় পত্র টেস্ট সাজেশন HSC 27: কোষ ও এর গঠন, কোষ বিভাজন, অণুজীব, উদ্ভিদ শারীরতত্ত্ব, জীবপ্রযুক্তি, মানব শারীরতত্ত্ব, জিনতত্ত্ব ও বিবর্তন, ৭ দিনের প্ল্যান।',
    annotations: '',
  },
  {
    id: CHEMISTRY_NOTE_ID,
    title: 'অর্থনৈতিক রসায়ন (Economic Chemistry) — Quick Revision Notebook',
    subject: 'Chemistry',
    kind: 'pdf',
    subtitle: 'HSC Chemistry 2nd Paper · Chapter 5 · MAT/DAT',
    updated: '2026-12-25',
    pdfUrl: CHEMISTRY_PDF_URL,
    fileName: 'economic_chemistry_quick_notebook.pdf',
    pageCount: 3,
    body: '৫.১ প্রাকৃতিক গ্যাসক্ষেত্র, ৫.২ কয়লা, ৫.৪ ইউরিয়া সার, ৫.১২ ন্যানো-পার্টিকেল',
    annotations: 'Revise Crookes glass Ce2O3 and Haber process conditions.',
  },
  {
    id: 'note_phys_1',
    title: 'Thermodynamics Formula Sheet',
    subject: 'Physics',
    kind: 'text',
    updated: '2026-12-24',
    body: 'First law: dQ = dU + PdV. Carnot efficiency: 1 - T2/T1.',
  },
];

test('extractSubjects returns All followed by sorted unique subjects', () => {
  const subjects = extractSubjects([
    ...SAMPLE_NOTES,
    {
      id: 'note_chem_2',
      title: 'Organic Reactions',
      subject: 'chemistry',
      kind: 'text',
      updated: '2026-12-25',
      body: 'Aldol condensation',
    },
  ]);
  assert.deepEqual(subjects, ['All', 'Biology', 'Chemistry', 'Physics']);
});

test('filterNotes matches English and Bengali multi-token queries and subject filters', () => {
  const byBangla = filterNotes(SAMPLE_NOTES, 'রসায়ন ইউরিয়া', 'All');
  assert.equal(byBangla.length, 1);
  assert.equal(byBangla[0].id, CHEMISTRY_NOTE_ID);

  const byBio = filterNotes(SAMPLE_NOTES, 'জীববিজ্ঞান HSC 27', 'Biology');
  assert.equal(byBio.length, 1);
  assert.equal(byBio[0].id, BIOLOGY_NOTE_ID);

  const byAnnotation = filterNotes(SAMPLE_NOTES, 'Crookes Ce2O3', 'Chemistry');
  assert.equal(byAnnotation.length, 1);

  const wrongSubject = filterNotes(SAMPLE_NOTES, 'Crookes', 'Physics');
  assert.equal(wrongSubject.length, 0);

  const physicsOnly = filterNotes(SAMPLE_NOTES, 'Carnot', 'Physics');
  assert.equal(physicsOnly.length, 1);
  assert.equal(physicsOnly[0].id, 'note_phys_1');
});

test('mergeSeededNotes prepends new bundled PDFs for existing users without duplicating or restoring deleted seeds', () => {
  const existingOnlyChem = [SAMPLE_NOTES[1]];
  const defaults = [SAMPLE_NOTES[0], SAMPLE_NOTES[1]];

  const migrated = mergeSeededNotes(existingOnlyChem, defaults, []);
  assert.deepEqual(
    migrated.map((n) => n.id),
    [BIOLOGY_NOTE_ID, CHEMISTRY_NOTE_ID]
  );

  const dismissedBio = mergeSeededNotes(existingOnlyChem, defaults, [BIOLOGY_NOTE_ID]);
  assert.deepEqual(
    dismissedBio.map((n) => n.id),
    [CHEMISTRY_NOTE_ID]
  );

  const alreadyHasBoth = mergeSeededNotes(defaults, defaults, []);
  assert.equal(alreadyHasBoth.length, 2);
});

test('validateUploadedNoteFile accepts PDF/TXT/MD, derives clean title, and rejects unsupported/oversized files', () => {
  const pdfOk = validateUploadedNoteFile(
    'organic_chemistry_ch2_notes.pdf',
    'application/pdf',
    450_000
  );
  assert.equal(pdfOk.ok, true);
  assert.equal(pdfOk.kind, 'pdf');
  assert.equal(pdfOk.title, 'organic chemistry ch2 notes');

  const mdOk = validateUploadedNoteFile('biology-summary.md', '', 1200);
  assert.equal(mdOk.ok, true);
  assert.equal(mdOk.kind, 'text');
  assert.equal(mdOk.title, 'biology summary');

  const badExt = validateUploadedNoteFile('archive.zip', 'application/zip', 1024);
  assert.equal(badExt.ok, false);

  const tooBig = validateUploadedNoteFile(
    'huge_book.pdf',
    'application/pdf',
    MAX_PDF_UPLOAD_BYTES + 1
  );
  assert.equal(tooBig.ok, false);
});

test('formatFileSize and summarizeNotesForContext format metadata cleanly', () => {
  assert.equal(formatFileSize(512), '512 B');
  assert.equal(formatFileSize(1536), '1.5 KB');
  assert.equal(formatFileSize(2 * 1024 * 1024), '2.00 MB');

  const summary = summarizeNotesForContext(SAMPLE_NOTES);
  assert.equal(summary.count, 3);
  assert.equal(summary.items[0].subject, 'Biology');
  assert.equal(summary.items[0].kind, 'pdf');
  assert.equal(summary.items[1].subject, 'Chemistry');
});
