/**
 * Pure 30-day 100% free usage event logic mirrored in index.html.
 */

export const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

export interface OfferCountdown {
  expired: boolean;
  days: number;
  hours: number;
  minutes: number;
  seconds: number;
  formatted: string;
}

export function createOfferWindow(startMs: number, durationDays = 30): {
  startedAt: number;
  expiresAt: number;
} {
  const safeStart = Number.isFinite(startMs) ? startMs : Date.now();
  const safeDays = Math.max(1, Math.floor(durationDays));
  return {
    startedAt: safeStart,
    expiresAt: safeStart + safeDays * 24 * 60 * 60 * 1000,
  };
}

export function computeOfferCountdown(expiresAtMs: number, nowMs: number): OfferCountdown {
  const diff = Math.max(0, Math.floor((expiresAtMs - nowMs) / 1000));
  if (diff <= 0) {
    return {
      expired: true,
      days: 0,
      hours: 0,
      minutes: 0,
      seconds: 0,
      formatted: '00d 00h 00m 00s',
    };
  }
  const days = Math.floor(diff / 86400);
  const hours = Math.floor((diff % 86400) / 3600);
  const minutes = Math.floor((diff % 3600) / 60);
  const seconds = diff % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return {
    expired: false,
    days,
    hours,
    minutes,
    seconds,
    formatted: `${pad(days)}d ${pad(hours)}h ${pad(minutes)}m ${pad(seconds)}s`,
  };
}

export function formatPassCode(seedNumber: number): string {
  const normalized = Math.abs(Math.floor(seedNumber)) % 9000 + 1000;
  return `MRD-30D-${normalized}`;
}
