import {
  buildUpdatesMetaLine,
  parseLatestUpdatesPayload,
  type LatestUpdatesPayload,
} from "./latestUpdatesCore";

const FEED_URL = "/latest-updates.json";

function setText(el: HTMLElement | null, value: string): void {
  if (el) el.textContent = value;
}

function renderStateMessage(
  container: HTMLElement,
  message: string,
  isError = false
): void {
  container.replaceChildren();
  const box = document.createElement("div");
  box.className = isError ? "updates-state updates-state--error" : "updates-state";
  box.setAttribute("role", isError ? "alert" : "status");
  box.textContent = message;
  container.appendChild(box);
}

function renderUpdatesPayload(
  container: HTMLElement,
  headlineEl: HTMLElement | null,
  summaryEl: HTMLElement | null,
  metaEl: HTMLElement | null,
  payload: LatestUpdatesPayload
): void {
  setText(headlineEl, payload.headline);
  setText(summaryEl, payload.summary);
  setText(metaEl, buildUpdatesMetaLine(payload));

  container.replaceChildren();

  if (payload.items.length === 0) {
    renderStateMessage(container, "No scheduled update items published yet.");
    return;
  }

  const fragment = document.createDocumentFragment();
  payload.items.forEach((item, index) => {
    const card = document.createElement("article");
    card.className = "update-card";
    card.dataset.updateId = item.id;

    const topRow = document.createElement("div");
    topRow.className = "update-card-meta";

    const indexSpan = document.createElement("span");
    indexSpan.className = "update-card-index";
    indexSpan.textContent = String(index + 1).padStart(2, "0");

    const metaText = document.createElement("span");
    metaText.className = "update-card-kicker";
    metaText.textContent = `${item.category} · ${item.tag}`;

    topRow.append(indexSpan, metaText);

    const titleEl = document.createElement("h3");
    titleEl.className = "update-card-title";
    titleEl.textContent = item.title;

    const detailEl = document.createElement("p");
    detailEl.className = "update-card-detail";
    detailEl.textContent = item.detail;

    card.append(topRow, titleEl, detailEl);
    fragment.appendChild(card);
  });

  container.appendChild(fragment);
}

async function fetchAndRenderLatestUpdates(): Promise<void> {
  const section = document.getElementById("latest-updates-section");
  const container = document.getElementById("latest-updates-container");
  const headlineEl = document.getElementById("latest-updates-headline");
  const summaryEl = document.getElementById("latest-updates-summary");
  const metaEl = document.getElementById("latest-updates-meta");
  const refreshBtn = document.getElementById("latest-updates-refresh-btn") as HTMLButtonElement | null;

  if (!section || !container) return;

  section.dataset.feedState = "loading";
  if (refreshBtn) {
    refreshBtn.disabled = true;
    refreshBtn.textContent = "Refreshing…";
  }

  if (container.childElementCount === 0) {
    renderStateMessage(container, "Loading scheduled updates from /latest-updates.json…");
  }

  try {
    const response = await fetch(FEED_URL, {
      cache: "no-store",
      headers: { Accept: "application/json" },
    });

    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    const rawJson: unknown = await response.json();
    const parsed = parseLatestUpdatesPayload(rawJson);
    if (!parsed.ok) {
      throw new Error(parsed.error);
    }

    renderUpdatesPayload(container, headlineEl, summaryEl, metaEl, parsed.data);
    section.dataset.feedState = "ready";
  } catch (err) {
    const reason = err instanceof Error ? err.message : "Unable to load updates.";
    section.dataset.feedState = "error";
    setText(metaEl, "Feed unavailable · Retry to reload /latest-updates.json");
    renderStateMessage(
      container,
      `Could not load /latest-updates.json (${reason}). Click Refresh to retry.`,
      true
    );
  } finally {
    if (refreshBtn) {
      refreshBtn.disabled = false;
      refreshBtn.textContent = "Refresh";
    }
  }
}

function initLatestUpdatesBridge(): void {
  const refreshBtn = document.getElementById("latest-updates-refresh-btn");
  if (refreshBtn && refreshBtn.dataset.bound !== "1") {
    refreshBtn.dataset.bound = "1";
    refreshBtn.addEventListener("click", () => {
      void fetchAndRenderLatestUpdates();
    });
  }

  void fetchAndRenderLatestUpdates();
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initLatestUpdatesBridge, { once: true });
} else {
  initLatestUpdatesBridge();
}
