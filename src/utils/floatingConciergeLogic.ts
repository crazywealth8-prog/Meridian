export interface FloatingCoords {
  x: number;
  y: number;
}

export interface FloatingConciergePrefs {
  x: number | null;
  y: number | null;
  pillX: number | null;
  pillY: number | null;
  docked: boolean;
  expanded: boolean;
}

export function clampFloatingPosition(
  x: number,
  y: number,
  elemWidth: number,
  elemHeight: number,
  viewportWidth: number,
  viewportHeight: number,
  margin = 12
): FloatingCoords {
  const safeW = Math.max(0, elemWidth);
  const safeH = Math.max(0, elemHeight);
  const maxX = Math.max(margin, viewportWidth - safeW - margin);
  const maxY = Math.max(margin, viewportHeight - safeH - margin);
  return {
    x: Math.round(Math.min(Math.max(margin, x), maxX)),
    y: Math.round(Math.min(Math.max(margin, y), maxY)),
  };
}

export function computeDefaultPosition(
  elemWidth: number,
  elemHeight: number,
  viewportWidth: number,
  viewportHeight: number,
  margin = 24
): FloatingCoords {
  return clampFloatingPosition(
    viewportWidth - elemWidth - margin,
    viewportHeight - elemHeight - margin,
    elemWidth,
    elemHeight,
    viewportWidth,
    viewportHeight,
    12
  );
}

export function computeDockedPosition(
  elemWidth: number,
  elemHeight: number,
  viewportWidth: number,
  viewportHeight: number,
  headerHeight = 56,
  margin = 16
): FloatingCoords {
  const x = Math.max(margin, viewportWidth - elemWidth - margin);
  const preferredY = headerHeight + 16;
  const maxY = Math.max(preferredY, viewportHeight - elemHeight - margin);
  return {
    x: Math.round(x),
    y: Math.round(Math.min(preferredY, maxY)),
  };
}

export function isDragMovement(
  startX: number,
  startY: number,
  endX: number,
  endY: number,
  threshold = 5
): boolean {
  const dx = endX - startX;
  const dy = endY - startY;
  return Math.hypot(dx, dy) >= threshold;
}

export function parseSavedConciergePrefs(rawJson: string | null | undefined): FloatingConciergePrefs {
  const fallback: FloatingConciergePrefs = {
    x: null,
    y: null,
    pillX: null,
    pillY: null,
    docked: false,
    expanded: false,
  };
  if (!rawJson || typeof rawJson !== 'string') return fallback;
  try {
    const parsed = JSON.parse(rawJson) as Record<string, unknown>;
    return {
      x: typeof parsed.x === 'number' && Number.isFinite(parsed.x) ? parsed.x : null,
      y: typeof parsed.y === 'number' && Number.isFinite(parsed.y) ? parsed.y : null,
      pillX: typeof parsed.pillX === 'number' && Number.isFinite(parsed.pillX) ? parsed.pillX : null,
      pillY: typeof parsed.pillY === 'number' && Number.isFinite(parsed.pillY) ? parsed.pillY : null,
      docked: Boolean(parsed.docked),
      expanded: Boolean(parsed.expanded),
    };
  } catch {
    return fallback;
  }
}
