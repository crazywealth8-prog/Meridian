export type NoteKind = 'pdf' | 'text';

export interface StudyNote {
  id: string;
  title: string;
  subject: string;
  kind: NoteKind;
  subtitle?: string;
  updated: string;
  /** Static public URL (e.g. /assets/aistudio/...) for pre-uploaded PDFs */
  pdfUrl?: string;
  /** True when PDF binary is stored in client IndexedDB under key `id` */
  storedInIndexedDb?: boolean;
  fileName?: string;
  fileSizeBytes?: number;
  pageCount?: number;
  /** Main text body for text notes, or extracted revision highlights for PDFs */
  body: string;
  /** Personal user margin annotations on PDF notes */
  annotations?: string;
}

export const CHEMISTRY_PDF_URL =
  '/assets/aistudio/economic_chemistry_quick_notebook_3f731f66.pdf';

export const CHEMISTRY_NOTE_ID = 'note_chem_economic_pdf';

export const BIOLOGY_PDF_URL =
  '/assets/aistudio/________________________HSC_27_________________becd2f62.pdf';

export const BIOLOGY_NOTE_ID = 'note_bio_hsc27_suggestion_pdf';

export const PLANT_PHYSIOLOGY_PDF_URL =
  '/assets/aistudio/udbhid_sharirtottwo_note_d76c840c.pdf';

export const PLANT_PHYSIOLOGY_NOTE_ID = 'note_bio_ch9_plant_physiology_pdf';

export const CELL_CHEMISTRY_PDF_URL =
  '/assets/aistudio/kosh_roshayon_note_f6ab952c.pdf';

export const CELL_CHEMISTRY_NOTE_ID = 'note_bio_ch3_cell_chemistry_pdf';

export const ICT_C_PROGRAMMING_PDF_URL =
  '/assets/aistudio/hsc_ict_ch5_complete_handbook_4d007eff.pdf';

export const ICT_C_PROGRAMMING_NOTE_ID = 'note_ict_ch5_c_programming_pdf';

export const MAX_PDF_UPLOAD_BYTES = 25 * 1024 * 1024; // 25 MB

export function mergeSeededNotes(
  existingNotes: readonly StudyNote[],
  defaultNotes: readonly StudyNote[],
  dismissedSeedIds: readonly string[] = []
): StudyNote[] {
  const existingIds = new Set(existingNotes.map((n) => n.id));
  const dismissed = new Set(dismissedSeedIds);
  const missingSeeds = defaultNotes.filter(
    (seed) => !existingIds.has(seed.id) && !dismissed.has(seed.id)
  );
  return [...missingSeeds, ...existingNotes];
}

export function formatFileSize(bytes?: number): string {
  if (!Number.isFinite(bytes) || !bytes || bytes <= 0) return '';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function extractSubjects(notes: readonly StudyNote[]): string[] {
  const seen = new Set<string>();
  const subjects: string[] = [];
  for (const note of notes) {
    const subj = (note.subject || 'General').trim();
    if (!subj) continue;
    const key = subj.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      subjects.push(subj);
    }
  }
  subjects.sort((a, b) => a.localeCompare(b));
  return ['All', ...subjects];
}

export function filterNotes(
  notes: readonly StudyNote[],
  query: string,
  subject: string
): StudyNote[] {
  const normalizedSubject = (subject || 'All').trim().toLowerCase();
  const tokens = (query || '')
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);

  return notes.filter((note) => {
    if (normalizedSubject && normalizedSubject !== 'all') {
      const noteSubj = (note.subject || 'General').trim().toLowerCase();
      if (noteSubj !== normalizedSubject) return false;
    }
    if (tokens.length === 0) return true;

    const haystack = [
      note.title,
      note.subject,
      note.subtitle || '',
      note.fileName || '',
      note.body || '',
      note.annotations || '',
    ]
      .join(' ')
      .toLowerCase();

    return tokens.every((tok) => haystack.includes(tok));
  });
}

export interface UploadedFileValidation {
  ok: boolean;
  kind?: NoteKind;
  title?: string;
  error?: string;
}

export function validateUploadedNoteFile(
  fileName: string,
  mimeType: string,
  sizeBytes: number
): UploadedFileValidation {
  const cleanName = (fileName || '').trim();
  const lowerName = cleanName.toLowerCase();
  const lowerMime = (mimeType || '').toLowerCase();

  const isPdf = lowerMime === 'application/pdf' || lowerName.endsWith('.pdf');
  const isText =
    lowerMime.startsWith('text/') ||
    lowerName.endsWith('.txt') ||
    lowerName.endsWith('.md') ||
    lowerName.endsWith('.markdown');

  if (!isPdf && !isText) {
    return {
      ok: false,
      error: 'Please upload a PDF (.pdf), Markdown (.md), or text (.txt) file.',
    };
  }

  if (sizeBytes > MAX_PDF_UPLOAD_BYTES) {
    return {
      ok: false,
      error: 'File exceeds the 25 MB browser storage limit.',
    };
  }

  const baseTitle = cleanName
    .replace(/\.(pdf|txt|md|markdown)$/i, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  return {
    ok: true,
    kind: isPdf ? 'pdf' : 'text',
    title: baseTitle || (isPdf ? 'Untitled PDF Note' : 'Untitled Note'),
  };
}

export function summarizeNotesForContext(notes: readonly StudyNote[]): {
  count: number;
  items: Array<{
    title: string;
    subject: string;
    kind: NoteKind;
    subtitle?: string;
  }>;
} {
  return {
    count: notes.length,
    items: notes.slice(0, 12).map((n) => ({
      title: n.title,
      subject: n.subject,
      kind: n.kind,
      subtitle: n.subtitle,
    })),
  };
}
