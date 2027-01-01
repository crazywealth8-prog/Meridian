import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BIOLOGY_NOTE_ID,
  BIOLOGY_PDF_URL,
  CELL_CHEMISTRY_NOTE_ID,
  CELL_CHEMISTRY_PDF_URL,
  CHEMISTRY_NOTE_ID,
  CHEMISTRY_PDF_URL,
  extractSubjects,
  filterNotes,
  formatFileSize,
  ICT_C_PROGRAMMING_NOTE_ID,
  ICT_C_PROGRAMMING_PDF_URL,
  MAX_PDF_UPLOAD_BYTES,
  mergeSeededNotes,
  PLANT_PHYSIOLOGY_NOTE_ID,
  PLANT_PHYSIOLOGY_PDF_URL,
  summarizeNotesForContext,
  validateUploadedNoteFile,
  type StudyNote,
} from './notesCore.ts';

const SAMPLE_NOTES: StudyNote[] = [
  {
    id: PLANT_PHYSIOLOGY_NOTE_ID,
    title: 'নবম অধ্যায়: উদ্ভিদ শারীরতত্ত্ব (Plant Physiology) — Master Note',
    subject: 'Biology',
    kind: 'pdf',
    subtitle: 'HSC Biology 1st Paper · Chapter 9 · 4 Pages · MCQ & CQ Master Sheet',
    updated: '2027-01-01',
    pdfUrl: PLANT_PHYSIOLOGY_PDF_URL,
    fileName: 'udbhid_sharirtottwo_note.pdf',
    fileSizeBytes: 417925,
    pageCount: 4,
    body: 'খনিজ লবণ পরিশোষণ, প্রস্বেদন, সালোকসংশ্লেষণ C3 C4 CAM, শ্বসন ৩৬ ATP ও গাঁজন।',
    annotations: '',
  },
  {
    id: CELL_CHEMISTRY_NOTE_ID,
    title: 'অধ্যায় ৩: কোষ রসায়ন (Cell Chemistry) — MCQ & CQ Master Note',
    subject: 'Biology',
    kind: 'pdf',
    subtitle: 'HSC Biology 1st Paper · Chapter 3 · 11 Pages · MAT / DAT High-Yield',
    updated: '2027-01-01',
    pdfUrl: CELL_CHEMISTRY_PDF_URL,
    fileName: 'kosh_roshayon_note.pdf',
    fileSizeBytes: 368112,
    pageCount: 11,
    body: 'কার্বোহাইড্রেট, অ্যামিনো অ্যাসিড ও প্রোটিন, লিপিড ও কোলেস্টেরল, এনজাইম IUB OTHLIL।',
    annotations: '',
  },
  {
    id: ICT_C_PROGRAMMING_NOTE_ID,
    title: 'HSC ICT অধ্যায় ৫: C প্রোগ্রামিং সম্পূর্ণ মাস্টার হ্যান্ডবুক',
    subject: 'ICT',
    kind: 'pdf',
    subtitle: 'HSC ICT · Chapter 5 (C Programming) · 8 Pages · 11 Types + 19+ Programs',
    updated: '2027-01-01',
    pdfUrl: ICT_C_PROGRAMMING_PDF_URL,
    fileName: 'hsc_ict_ch5_complete_handbook.pdf',
    fileSizeBytes: 360484,
    pageCount: 8,
    body: 'C programming flowchart algorithm loop conversion GCD LCM palindrome fibonacci bubble sort recursion.',
    annotations: '',
  },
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
  assert.deepEqual(subjects, ['All', 'Biology', 'Chemistry', 'ICT', 'Physics']);
});

test('filterNotes matches English and Bengali multi-token queries and subject filters', () => {
  const byBangla = filterNotes(SAMPLE_NOTES, 'রসায়ন ইউরিয়া', 'All');
  assert.equal(byBangla.length, 1);
  assert.equal(byBangla[0].id, CHEMISTRY_NOTE_ID);

  const byBio = filterNotes(SAMPLE_NOTES, 'জীববিজ্ঞান HSC 27', 'Biology');
  assert.equal(byBio.length, 1);
  assert.equal(byBio[0].id, BIOLOGY_NOTE_ID);

  const byIct = filterNotes(SAMPLE_NOTES, 'fibonacci recursion', 'ICT');
  assert.equal(byIct.length, 1);
  assert.equal(byIct[0].id, ICT_C_PROGRAMMING_NOTE_ID);

  const byPlantPhys = filterNotes(SAMPLE_NOTES, 'উদ্ভিদ শারীরতত্ত্ব ATP', 'Biology');
  assert.equal(byPlantPhys.length, 1);
  assert.equal(byPlantPhys[0].id, PLANT_PHYSIOLOGY_NOTE_ID);

  const byCellChem = filterNotes(SAMPLE_NOTES, 'কোষ রসায়ন OTHLIL', 'Biology');
  assert.equal(byCellChem.length, 1);
  assert.equal(byCellChem[0].id, CELL_CHEMISTRY_NOTE_ID);

  const byAnnotation = filterNotes(SAMPLE_NOTES, 'Crookes Ce2O3', 'Chemistry');
  assert.equal(byAnnotation.length, 1);

  const wrongSubject = filterNotes(SAMPLE_NOTES, 'Crookes', 'Physics');
  assert.equal(wrongSubject.length, 0);

  const physicsOnly = filterNotes(SAMPLE_NOTES, 'Carnot', 'Physics');
  assert.equal(physicsOnly.length, 1);
  assert.equal(physicsOnly[0].id, 'note_phys_1');
});

test('mergeSeededNotes prepends new bundled PDFs for existing users without duplicating or restoring deleted seeds', () => {
  const existingPrior = [SAMPLE_NOTES[3], SAMPLE_NOTES[4]];
  const defaults = SAMPLE_NOTES.slice(0, 5);

  const migrated = mergeSeededNotes(existingPrior, defaults, []);
  assert.deepEqual(
    migrated.map((n) => n.id),
    [
      PLANT_PHYSIOLOGY_NOTE_ID,
      CELL_CHEMISTRY_NOTE_ID,
      ICT_C_PROGRAMMING_NOTE_ID,
      BIOLOGY_NOTE_ID,
      CHEMISTRY_NOTE_ID,
    ]
  );

  const dismissedIct = mergeSeededNotes(existingPrior, defaults, [ICT_C_PROGRAMMING_NOTE_ID]);
  assert.deepEqual(
    dismissedIct.map((n) => n.id),
    [
      PLANT_PHYSIOLOGY_NOTE_ID,
      CELL_CHEMISTRY_NOTE_ID,
      BIOLOGY_NOTE_ID,
      CHEMISTRY_NOTE_ID,
    ]
  );

  const alreadyHasAll = mergeSeededNotes(defaults, defaults, []);
  assert.equal(alreadyHasAll.length, 5);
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
  assert.equal(summary.count, 6);
  assert.equal(summary.items[0].subject, 'Biology');
  assert.equal(summary.items[0].kind, 'pdf');
  assert.equal(summary.items[2].subject, 'ICT');
  assert.equal(summary.items[4].subject, 'Chemistry');
});
