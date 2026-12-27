export interface LatestUpdateItem {
  id: string;
  category: string;
  title: string;
  detail: string;
  tag: string;
}

export interface LatestUpdatesPayload {
  generatedAt: string;
  source: string;
  model: string;
  headline: string;
  summary: string;
  items: LatestUpdateItem[];
}

export type ParseUpdatesResult =
  | { ok: true; data: LatestUpdatesPayload }
  | { ok: false; error: string };

const MAX_HEADLINE_LEN = 120;
const MAX_SUMMARY_LEN = 360;
const MAX_TITLE_LEN = 100;
const MAX_DETAIL_LEN = 320;
const MAX_ITEMS = 12;

function cleanText(value: unknown, maxLength: number): string {
  if (typeof value !== "string") return "";
  const normalized = value.replace(/\s+/g, " ").trim();
  if (normalized.length <= maxLength) return normalized;
  return `${normalized.slice(0, Math.max(0, maxLength - 1)).trimEnd()}…`;
}

export function normalizeUpdateItems(rawItems: unknown): LatestUpdateItem[] {
  if (!Array.isArray(rawItems)) return [];

  const result: LatestUpdateItem[] = [];
  for (let i = 0; i < rawItems.length && result.length < MAX_ITEMS; i += 1) {
    const candidate = rawItems[i];
    if (!candidate || typeof candidate !== "object") continue;

    const record = candidate as Record<string, unknown>;
    const title = cleanText(record.title, MAX_TITLE_LEN);
    const detail = cleanText(record.detail, MAX_DETAIL_LEN);
    if (!title || !detail) continue;

    const id = cleanText(record.id, 48) || `upd-${result.length + 1}`;
    const category = cleanText(record.category, 32) || "General";
    const tag = (cleanText(record.tag, 28) || "UPDATE").toUpperCase();

    result.push({ id, category, title, detail, tag });
  }

  return result;
}

export function parseLatestUpdatesPayload(input: unknown): ParseUpdatesResult {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { ok: false, error: "Update feed payload must be a JSON object." };
  }

  const record = input as Record<string, unknown>;
  const items = normalizeUpdateItems(record.items);
  const headline = cleanText(record.headline, MAX_HEADLINE_LEN);
  const summary = cleanText(record.summary, MAX_SUMMARY_LEN);

  if (items.length === 0 && !headline && !summary) {
    return { ok: false, error: "Update feed payload contains no displayable content." };
  }

  const generatedAt = cleanText(record.generatedAt, 64);
  const source = cleanText(record.source, 64) || "kotlin-gemini-pipeline";
  const model = cleanText(record.model, 64) || "gemini-helium";

  return {
    ok: true,
    data: {
      generatedAt,
      source,
      model,
      headline: headline || "Scheduled Workspace Briefing",
      summary: summary || "Automated updates published from the scheduled background pipeline.",
      items,
    },
  };
}

export function formatUpdateTimestamp(isoString: string, locale = "en-US"): string {
  const trimmed = isoString.trim();
  if (!trimmed) return "Pending first scheduled run";

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    return trimmed;
  }

  try {
    return new Intl.DateTimeFormat(locale, {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      timeZoneName: "short",
    }).format(parsed);
  } catch {
    return parsed.toISOString();
  }
}

export function buildUpdatesMetaLine(payload: LatestUpdatesPayload): string {
  const parts = [`Updated ${formatUpdateTimestamp(payload.generatedAt)}`];
  if (payload.model) {
    parts.push(payload.model);
  }
  if (payload.source) {
    parts.push(payload.source);
  }
  return parts.join(" · ");
}
