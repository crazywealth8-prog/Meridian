import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CHEMISTRY_NOTE_ID,
  CHEMISTRY_PDF_URL,
  extractSubjects,
  filterNotes,
  formatFileSize,
  MAX_PDF_UPLOAD_BYTES,
  summarizeNotesForContext,
  validateUploadedNoteFile,
  type StudyNote,
} from './notesCore.ts';

const SAMPLE_NOTES: StudyNote[] = [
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
  assert.deepEqual(subjects, ['All', 'Chemistry', 'Physics']);
});

test('filterNotes matches English and Bengali multi-token queries and subject filters', () => {
  const byBangla = filterNotes(SAMPLE_NOTES, 'রসায়ন ইউরিয়া', 'All');
  assert.equal(byBangla.length, 1);
  assert.equal(byBangla[0].id, CHEMISTRY_NOTE_ID);

  const byAnnotation = filterNotes(SAMPLE_NOTES, 'Crookes Ce2O3', 'Chemistry');
  assert.equal(byAnnotation.length, 1);

  const wrongSubject = filterNotes(SAMPLE_NOTES, 'Crookes', 'Physics');
  assert.equal(wrongSubject.length, 0);

  const physicsOnly = filterNotes(SAMPLE_NOTES, 'Carnot', 'Physics');
  assert.equal(physicsOnly.length, 1);
  assert.equal(physicsOnly[0].id, 'note_phys_1');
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
  assert.equal(summary.count, 2);
  assert.equal(summary.items[0].subject, 'Chemistry');
  assert.equal(summary.items[0].kind, 'pdf');
});
