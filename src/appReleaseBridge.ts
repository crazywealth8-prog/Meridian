import {
  bumpPatchVersion,
  bumpWebVersionString,
  normalizeAppReleaseManifest,
  type AppReleaseManifest,
} from "../api/_lib/appReleaseCore";

const LOCAL_FALLBACK_KEY = "meridian_app_release_draft_v1";

let currentManifest: AppReleaseManifest = normalizeAppReleaseManifest({});

function byId<T extends HTMLElement>(id: string): T | null {
  return document.getElementById(id) as T | null;
}

function setText(id: string, value: string): void {
  const el = byId<HTMLElement>(id);
  if (el) el.textContent = value;
}

function setStatus(message: string, isError = false): void {
  const el = byId<HTMLElement>("app-release-status");
  if (!el) return;
  el.textContent = message;
  el.dataset.tone = isError ? "error" : "ok";
}

function renderManifest(manifest: AppReleaseManifest): void {
  currentManifest = manifest;

  setText("app-kpi-version", `v${manifest.appVersion}`);
  setText("app-kpi-web", manifest.webVersion);
  setText("app-kpi-channel", manifest.channel.toUpperCase());
  setText("app-kpi-policy", manifest.forceUpdate ? "REQUIRED" : "OPTIONAL");

  const updatedLabel = manifest.updatedAt
    ? new Date(manifest.updatedAt).toLocaleString("en-US", {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "Pending sync";
  setText(
    "app-release-meta-line",
    `Tag ${manifest.releaseTag} · Artifact ${manifest.apkFilename} · Synced ${updatedLabel}`
  );

  // Sync form inputs
  const appVerInput = byId<HTMLInputElement>("app-setting-version");
  const minVerInput = byId<HTMLInputElement>("app-setting-min-version");
  const webVerInput = byId<HTMLInputElement>("app-setting-web-version");
  const repoInput = byId<HTMLInputElement>("app-setting-repo");
  const channelSelect = byId<HTMLSelectElement>("app-setting-channel");
  const notesInput = byId<HTMLTextAreaElement>("app-setting-notes");
  const autoCheckBox = byId<HTMLInputElement>("app-setting-auto-check");
  const syncWebBox = byId<HTMLInputElement>("app-setting-sync-web");
  const forceUpdateBox = byId<HTMLInputElement>("app-setting-force-update");

  if (appVerInput) appVerInput.value = manifest.appVersion;
  if (minVerInput) minVerInput.value = manifest.minSupportedVersion;
  if (webVerInput) webVerInput.value = manifest.webVersion;
  if (repoInput) repoInput.value = manifest.githubRepo;
  if (channelSelect) channelSelect.value = manifest.channel;
  if (notesInput) notesInput.value = manifest.releaseNotes;
  if (autoCheckBox) autoCheckBox.checked = manifest.autoCheckUpdates;
  if (syncWebBox) syncWebBox.checked = manifest.syncWebContentOnLaunch;
  if (forceUpdateBox) forceUpdateBox.checked = manifest.forceUpdate;

  // Release APK link & preview
  const apkLink = byId<HTMLAnchorElement>("app-apk-download-link");
  const releasesLink = byId<HTMLAnchorElement>("app-github-releases-link");
  const urlPreview = byId<HTMLElement>("app-apk-url-preview");

  if (manifest.apkDownloadUrl) {
    if (apkLink) {
      apkLink.href = manifest.apkDownloadUrl;
      apkLink.classList.remove("is-disabled");
      apkLink.setAttribute("aria-disabled", "false");
    }
    if (releasesLink) {
      releasesLink.href = manifest.releaseUrl || manifest.apkDownloadUrl;
      releasesLink.classList.remove("is-disabled");
      releasesLink.setAttribute("aria-disabled", "false");
    }
    if (urlPreview) {
      urlPreview.textContent = manifest.apkDownloadUrl;
    }
  } else {
    if (apkLink) {
      apkLink.href = "#view-app";
      apkLink.classList.add("is-disabled");
      apkLink.setAttribute("aria-disabled", "true");
    }
    if (releasesLink) {
      releasesLink.href = "#view-app";
      releasesLink.classList.add("is-disabled");
      releasesLink.setAttribute("aria-disabled", "true");
    }
    if (urlPreview) {
      urlPreview.textContent =
        "Enter your GitHub repository (owner/repo) below or run the GitHub Actions APK workflow to populate the live Releases APK URL.";
    }
  }
}

function readFormValues(): AppReleaseManifest {
  const appVerInput = byId<HTMLInputElement>("app-setting-version");
  const minVerInput = byId<HTMLInputElement>("app-setting-min-version");
  const webVerInput = byId<HTMLInputElement>("app-setting-web-version");
  const repoInput = byId<HTMLInputElement>("app-setting-repo");
  const channelSelect = byId<HTMLSelectElement>("app-setting-channel");
  const notesInput = byId<HTMLTextAreaElement>("app-setting-notes");
  const autoCheckBox = byId<HTMLInputElement>("app-setting-auto-check");
  const syncWebBox = byId<HTMLInputElement>("app-setting-sync-web");
  const forceUpdateBox = byId<HTMLInputElement>("app-setting-force-update");

  return normalizeAppReleaseManifest(
    {
      appVersion: appVerInput?.value,
      minSupportedVersion: minVerInput?.value,
      webVersion: webVerInput?.value,
      githubRepo: repoInput?.value,
      channel: channelSelect?.value === "beta" ? "beta" : "stable",
      releaseNotes: notesInput?.value,
      autoCheckUpdates: Boolean(autoCheckBox?.checked),
      syncWebContentOnLaunch: Boolean(syncWebBox?.checked),
      forceUpdate: Boolean(forceUpdateBox?.checked),
      updatedAt: new Date().toISOString(),
    },
    currentManifest
  );
}

async function loadManifest(): Promise<void> {
  try {
    const res = await fetch("/app-release.json", {
      cache: "no-store",
      headers: { Accept: "application/json" },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const raw: unknown = await res.json();
    const manifest = normalizeAppReleaseManifest(raw);
    renderManifest(manifest);
    setStatus("Loaded live release manifest from /app-release.json.");
  } catch {
    try {
      const saved = window.localStorage.getItem(LOCAL_FALLBACK_KEY);
      if (saved) {
        renderManifest(normalizeAppReleaseManifest(JSON.parse(saved)));
        setStatus("Loaded locally saved update settings.");
        return;
      }
    } catch {
      // ignore
    }
    renderManifest(normalizeAppReleaseManifest({}));
    setStatus("Using default release settings.", true);
  }
}

async function saveUpdateSettings(event: Event): Promise<void> {
  event.preventDefault();
  const next = readFormValues();
  const saveBtn = byId<HTMLButtonElement>("app-settings-save-btn");
  if (saveBtn) {
    saveBtn.disabled = true;
    saveBtn.textContent = "Saving…";
  }

  try {
    const response = await fetch("/api/app-release", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(next),
    });

    if (response.ok) {
      const payload = (await response.json()) as { manifest?: AppReleaseManifest };
      const savedManifest = normalizeAppReleaseManifest(payload.manifest ?? next);
      try {
        window.localStorage.setItem(LOCAL_FALLBACK_KEY, JSON.stringify(savedManifest));
      } catch {
        // ignore
      }
      renderManifest(savedManifest);
      setStatus(
        `Saved to public/app-release.json & synced python_app (App v${savedManifest.appVersion} · Web ${savedManifest.webVersion}).`
      );
    } else {
      throw new Error(`HTTP ${response.status}`);
    }
  } catch {
    try {
      window.localStorage.setItem(LOCAL_FALLBACK_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
    renderManifest(next);
    setStatus(
      "Saved in browser storage (use Export JSON to commit public/app-release.json on static hosts)."
    );
  } finally {
    if (saveBtn) {
      saveBtn.disabled = false;
      saveBtn.textContent = "Save Update Settings";
    }
  }
}

function exportManifestJson(): void {
  const next = readFormValues();
  const blob = new Blob([`${JSON.stringify(next, null, 2)}\n`], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "app-release.json";
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  setStatus("Exported app-release.json — place it in public/app-release.json and push to main.");
}

function initAppReleaseBridge(): void {
  const section = byId<HTMLElement>("view-app");
  if (!section || section.dataset.appReleaseBound === "1") return;
  section.dataset.appReleaseBound = "1";

  byId<HTMLFormElement>("app-update-settings-form")?.addEventListener("submit", (e) => {
    void saveUpdateSettings(e);
  });

  byId<HTMLButtonElement>("app-bump-web-btn")?.addEventListener("click", () => {
    const input = byId<HTMLInputElement>("app-setting-web-version");
    if (!input) return;
    input.value = bumpWebVersionString(input.value || currentManifest.webVersion);
    setStatus(`Web version staged at ${input.value}. Click Save Update Settings to publish.`);
  });

  byId<HTMLButtonElement>("app-bump-apk-btn")?.addEventListener("click", () => {
    const input = byId<HTMLInputElement>("app-setting-version");
    if (!input) return;
    input.value = bumpPatchVersion(input.value || currentManifest.appVersion);
    setStatus(`APK version staged at v${input.value}. Click Save Update Settings to sync buildozer.spec.`);
  });

  byId<HTMLButtonElement>("app-check-manifest-btn")?.addEventListener("click", () => {
    void loadManifest();
  });

  byId<HTMLButtonElement>("app-export-manifest-btn")?.addEventListener("click", () => {
    exportManifestJson();
  });

  // Guard disabled download anchors before githubRepo is configured
  [byId<HTMLAnchorElement>("app-apk-download-link"), byId<HTMLAnchorElement>("app-github-releases-link")].forEach(
    (anchor) => {
      anchor?.addEventListener("click", (event) => {
        if (anchor.getAttribute("aria-disabled") === "true") {
          event.preventDefault();
          setStatus("Set your GitHub repository (owner/repo) and save first to activate Releases links.", true);
        }
      });
    }
  );

  void loadManifest();
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initAppReleaseBridge, { once: true });
} else {
  initAppReleaseBridge();
}
