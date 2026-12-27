export type ReleaseChannel = "stable" | "beta";

export interface AppReleaseManifest {
  appVersion: string;
  minSupportedVersion: string;
  webVersion: string;
  channel: ReleaseChannel;
  forceUpdate: boolean;
  autoCheckUpdates: boolean;
  syncWebContentOnLaunch: boolean;
  releaseNotes: string;
  githubRepo: string;
  releaseTag: string;
  apkFilename: string;
  releaseUrl: string;
  apkDownloadUrl: string;
  apkSha256: string;
  updatedAt: string;
}

const SEMVER_RE = /^\d+\.\d+\.\d+$/;
const GITHUB_REPO_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

export function sanitizeSemver(raw: unknown, fallback = "1.0.0"): string {
  if (typeof raw !== "string") return fallback;
  const cleaned = raw.trim().replace(/^v/i, "");
  return SEMVER_RE.test(cleaned) ? cleaned : fallback;
}

export function sanitizeGithubRepo(raw: unknown): string {
  if (typeof raw !== "string") return "";
  let cleaned = raw.trim();
  cleaned = cleaned.replace(/^https?:\/\/github\.com\//i, "");
  cleaned = cleaned.replace(/\.git$/i, "").replace(/\/+$/g, "");
  const parts = cleaned.split("/").filter(Boolean);
  if (parts.length >= 2) {
    cleaned = `${parts[0]}/${parts[1]}`;
  }
  return GITHUB_REPO_RE.test(cleaned) ? cleaned : "";
}

export function bumpPatchVersion(version: string): string {
  const safe = sanitizeSemver(version, "1.0.0");
  const [major, minor, patch] = safe.split(".").map(Number);
  return `${major}.${minor}.${patch + 1}`;
}

export function bumpWebVersionString(
  current: string,
  now: Date = new Date()
): string {
  const yyyy = now.getUTCFullYear();
  const mm = String(now.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(now.getUTCDate()).padStart(2, "0");
  const todayPrefix = `${yyyy}.${mm}.${dd}`;
  const match = current.trim().match(/^(\d{4}\.\d{2}\.\d{2})\.(\d+)$/);
  if (match && match[1] === todayPrefix) {
    return `${todayPrefix}.${Number(match[2]) + 1}`;
  }
  return `${todayPrefix}.1`;
}

export function buildReleaseUrls(
  githubRepo: string,
  appVersion: string
): {
  releaseTag: string;
  apkFilename: string;
  releaseUrl: string;
  apkDownloadUrl: string;
} {
  const cleanVersion = sanitizeSemver(appVersion, "1.0.0");
  const releaseTag = `v${cleanVersion}`;
  const apkFilename = `meridian-${releaseTag}.apk`;
  const repo = sanitizeGithubRepo(githubRepo);

  if (!repo) {
    return {
      releaseTag,
      apkFilename,
      releaseUrl: "",
      apkDownloadUrl: "",
    };
  }

  return {
    releaseTag,
    apkFilename,
    releaseUrl: `https://github.com/${repo}/releases/tag/${releaseTag}`,
    apkDownloadUrl: `https://github.com/${repo}/releases/download/${releaseTag}/${apkFilename}`,
  };
}

export function normalizeAppReleaseManifest(
  input: unknown,
  existing?: Partial<AppReleaseManifest>,
  nowIso: string = new Date().toISOString()
): AppReleaseManifest {
  const record =
    input && typeof input === "object" && !Array.isArray(input)
      ? (input as Record<string, unknown>)
      : {};

  const appVersion = sanitizeSemver(
    record.appVersion ?? existing?.appVersion,
    "1.0.0"
  );
  const minSupportedVersion = sanitizeSemver(
    record.minSupportedVersion ?? existing?.minSupportedVersion,
    "1.0.0"
  );
  const rawWebVersion =
    typeof record.webVersion === "string" && record.webVersion.trim()
      ? record.webVersion.trim().slice(0, 32)
      : existing?.webVersion || bumpWebVersionString("");

  const channel: ReleaseChannel =
    record.channel === "beta"
      ? "beta"
      : record.channel === "stable"
        ? "stable"
        : existing?.channel === "beta"
          ? "beta"
          : "stable";

  const githubRepo = sanitizeGithubRepo(
    record.githubRepo !== undefined ? record.githubRepo : existing?.githubRepo
  );

  const derived = buildReleaseUrls(githubRepo, appVersion);

  const releaseNotes =
    typeof record.releaseNotes === "string"
      ? record.releaseNotes.trim().slice(0, 600)
      : existing?.releaseNotes || "";

  const apkSha256 =
    typeof record.apkSha256 === "string"
      ? record.apkSha256.trim().slice(0, 128)
      : existing?.apkSha256 || "";

  return {
    appVersion,
    minSupportedVersion,
    webVersion: rawWebVersion,
    channel,
    forceUpdate:
      typeof record.forceUpdate === "boolean"
        ? record.forceUpdate
        : Boolean(existing?.forceUpdate),
    autoCheckUpdates:
      typeof record.autoCheckUpdates === "boolean"
        ? record.autoCheckUpdates
        : existing?.autoCheckUpdates !== false,
    syncWebContentOnLaunch:
      typeof record.syncWebContentOnLaunch === "boolean"
        ? record.syncWebContentOnLaunch
        : existing?.syncWebContentOnLaunch !== false,
    releaseNotes,
    githubRepo,
    releaseTag: derived.releaseTag,
    apkFilename: derived.apkFilename,
    releaseUrl:
      derived.releaseUrl ||
      (typeof record.releaseUrl === "string" ? record.releaseUrl.trim() : ""),
    apkDownloadUrl:
      derived.apkDownloadUrl ||
      (typeof record.apkDownloadUrl === "string"
        ? record.apkDownloadUrl.trim()
        : ""),
    apkSha256,
    updatedAt:
      typeof record.updatedAt === "string" && record.updatedAt.trim()
        ? record.updatedAt.trim()
        : nowIso,
  };
}
