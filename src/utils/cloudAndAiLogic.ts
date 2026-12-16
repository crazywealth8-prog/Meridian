import { summarizeCurationsForContext, type CurationsState } from './curationsLogic';

export const ALLOWED_EXPENSE_CATEGORIES = [
  'Dining',
  'Coffee',
  'Provisions',
  'Transport',
  'Books',
  'Workspace',
  'Health',
  'Other',
] as const;

export type ExpenseCategory = (typeof ALLOWED_EXPENSE_CATEGORIES)[number];

export type QuickCommandAction =
  | { action: 'log_expense'; amount: number; category: ExpenseCategory; note?: string; message?: string }
  | { action: 'add_priority'; text: string; slot?: number; message?: string }
  | { action: 'add_journal'; text: string; message?: string }
  | { action: 'append_scratchpad'; text: string; message?: string }
  | { action: 'switch_view'; view: 'home' | 'focus' | 'rituals' | 'vault' | 'ledger' | 'gym' | 'curations'; message?: string }
  | { action: 'set_theme'; theme: 'noir' | 'parchment' | 'celebration' | 'victory'; message?: string }
  | { action: 'answer'; message: string };

export function normalizeExpenseCategory(raw: string | undefined): ExpenseCategory {
  if (!raw || typeof raw !== 'string') return 'Other';
  const cleaned = raw.trim().toLowerCase();
  const exact = ALLOWED_EXPENSE_CATEGORIES.find((c) => c.toLowerCase() === cleaned);
  if (exact) return exact;
  if (/coffee|espresso|latte|cafe|tea|matcha/.test(cleaned)) return 'Coffee';
  if (/food|lunch|dinner|breakfast|meal|restaurant|dining|snack/.test(cleaned)) return 'Dining';
  if (/grocer|market|provision|supermarket/.test(cleaned)) return 'Provisions';
  if (/uber|taxi|train|transit|metro|bus|fuel|gas|flight|transport/.test(cleaned)) return 'Transport';
  if (/book|journal|paper|magazine|course|study|textbook/.test(cleaned)) return 'Books';
  if (/desk|software|cloud|domain|office|workspace|hardware/.test(cleaned)) return 'Workspace';
  if (/gym|med|pharmacy|doctor|health|wellness/.test(cleaned)) return 'Health';
  return 'Other';
}

export function extractJsonObjectString(raw: string): string | null {
  const trimmed = raw.trim();
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenceMatch ? fenceMatch[1].trim() : trimmed;
  const firstBrace = candidate.indexOf('{');
  const lastBrace = candidate.lastIndexOf('}');
  if (firstBrace === -1 || lastBrace === -1 || lastBrace <= firstBrace) {
    return null;
  }
  return candidate.slice(firstBrace, lastBrace + 1);
}

export function parseQuickCommandResponse(rawReply: string): QuickCommandAction {
  const jsonStr = extractJsonObjectString(rawReply);
  if (!jsonStr) {
    return { action: 'answer', message: rawReply.trim() || 'No response received.' };
  }

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(jsonStr) as Record<string, unknown>;
  } catch {
    return { action: 'answer', message: rawReply.trim() };
  }

  const action = typeof parsed.action === 'string' ? parsed.action.trim() : '';
  const message = typeof parsed.message === 'string' ? parsed.message.trim() : undefined;

  if (action === 'log_expense') {
    const amount = Number(parsed.amount);
    if (!Number.isFinite(amount) || amount <= 0) {
      return { action: 'answer', message: message || 'Specify a valid positive expense amount.' };
    }
    const category = normalizeExpenseCategory(
      typeof parsed.category === 'string'
        ? parsed.category
        : typeof parsed.note === 'string'
          ? parsed.note
          : undefined
    );
    return {
      action: 'log_expense',
      amount: Math.round(amount * 100) / 100,
      category,
      note: typeof parsed.note === 'string' ? parsed.note.trim() : undefined,
      message,
    };
  }

  if (action === 'add_priority') {
    const text = typeof parsed.text === 'string' ? parsed.text.trim() : '';
    if (!text) {
      return { action: 'answer', message: message || 'Specify text for the priority.' };
    }
    const slotNum = Number(parsed.slot);
    const slot = Number.isInteger(slotNum) && slotNum >= 1 && slotNum <= 3 ? slotNum : undefined;
    return { action: 'add_priority', text: text.slice(0, 140), slot, message };
  }

  if (action === 'add_journal') {
    const text = typeof parsed.text === 'string' ? parsed.text.trim() : '';
    if (!text) {
      return { action: 'answer', message: message || 'Specify a journal line to record.' };
    }
    return { action: 'add_journal', text: text.slice(0, 220), message };
  }

  if (action === 'append_scratchpad') {
    const text = typeof parsed.text === 'string' ? parsed.text.trim() : '';
    if (!text) {
      return { action: 'answer', message: message || 'Specify text to append to scratchpad.' };
    }
    return { action: 'append_scratchpad', text: text.slice(0, 2000), message };
  }

  if (action === 'switch_view') {
    const view = typeof parsed.view === 'string' ? parsed.view.trim() : '';
    if (['home', 'focus', 'rituals', 'vault', 'ledger', 'gym', 'curations'].includes(view)) {
      return {
        action: 'switch_view',
        view: view as 'home' | 'focus' | 'rituals' | 'vault' | 'ledger' | 'gym' | 'curations',
        message,
      };
    }
  }

  if (action === 'set_theme') {
    const theme = typeof parsed.theme === 'string' ? parsed.theme.trim() : '';
    if (theme === 'noir' || theme === 'parchment' || theme === 'celebration' || theme === 'victory') {
      return { action: 'set_theme', theme, message };
    }
  }

  return {
    action: 'answer',
    message: message || rawReply.trim(),
  };
}

export interface WorkspaceStateLike {
  theme?: string;
  priorities?: Array<{ text: string; done: boolean }>;
  scratchpad?: string;
  focusLogs?: Record<string, Record<string, number>>;
  rituals?: {
    morning?: Array<{ label: string; done: boolean }>;
    evening?: Array<{ label: string; done: boolean }>;
  };
  expenses?: Array<{ amount: number; category: string; date: string }>;
  journal?: Array<{ date: string; text: string }>;
  curations?: CurationsState;
}

export function buildWorkspaceContext(state: WorkspaceStateLike, todayKey: string) {
  const priorities = (state.priorities || []).map((p, idx) => ({
    slot: idx + 1,
    text: p.text,
    done: Boolean(p.done),
  }));

  const todayFocusMap = (state.focusLogs && state.focusLogs[todayKey]) || {};
  const focusMinutesToday = Object.values(todayFocusMap).reduce(
    (sum, n) => sum + (Number.isFinite(n) ? Number(n) : 0),
    0
  );

  const morning = state.rituals?.morning || [];
  const evening = state.rituals?.evening || [];
  const allRituals = [...morning, ...evening];
  const ritualsDone = allRituals.filter((r) => r.done).length;
  const ritualsPercent = allRituals.length
    ? Math.round((ritualsDone / allRituals.length) * 100)
    : 0;

  const recentJournal = (state.journal || []).slice(0, 5);
  const recentExpenses = (state.expenses || []).slice(0, 8);
  const scratchpadExcerpt = (state.scratchpad || '').slice(0, 1800);
  const curations = summarizeCurationsForContext(state.curations);

  return {
    today: todayKey,
    theme: state.theme || 'noir',
    priorities,
    focus: {
      totalMinutesToday: focusMinutesToday,
      byCategory: todayFocusMap,
    },
    rituals: {
      completed: ritualsDone,
      total: allRituals.length,
      percent: ritualsPercent,
    },
    recentExpenses,
    recentJournal,
    scratchpadExcerpt,
    curations,
  };
}

export function shouldApplyRemoteState(
  remoteUpdatedAtIso: string | null | undefined,
  localUpdatedAtMs: number
): boolean {
  if (!remoteUpdatedAtIso) return false;
  const remoteMs = Date.parse(remoteUpdatedAtIso);
  if (!Number.isFinite(remoteMs)) return false;
  if (!Number.isFinite(localUpdatedAtMs) || localUpdatedAtMs <= 0) return true;
  return remoteMs > localUpdatedAtMs;
}

export interface PaletteItem {
  id: string;
  label: string;
  group: string;
  keywords: string;
  hint?: string;
}

export function filterPaletteItems(items: PaletteItem[], query: string): PaletteItem[] {
  const q = query.trim().toLowerCase();
  if (!q) return items;
  return items.filter((item) => {
    const hay = `${item.label} ${item.group} ${item.keywords}`.toLowerCase();
    return q.split(/\s+/).every((part) => hay.includes(part));
  });
}
