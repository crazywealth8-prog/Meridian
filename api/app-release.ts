import fs from "node:fs";
import path from "node:path";
import {
  normalizeAppReleaseManifest,
  type AppReleaseManifest,
} from "./_lib/appReleaseCore.ts";
import type { HttpLikeRequest, HttpLikeResponse } from "./_lib/syncCore.ts";

const MANIFEST_PATH = path.resolve(process.cwd(), "public/app-release.json");
const BUILDOZER_SPEC_PATH = path.resolve(process.cwd(), "python_app/buildozer.spec");
const APP_CORE_PATH = path.resolve(process.cwd(), "python_app/app_core.py");

function readManifestFile(): AppReleaseManifest {
  try {
    const raw = JSON.parse(fs.readFileSync(MANIFEST_PATH, "utf8")) as unknown;
    return normalizeAppReleaseManifest(raw);
  } catch {
    return normalizeAppReleaseManifest({});
  }
}

function syncPythonAppVersionFiles(appVersion: string): void {
  try {
    if (fs.existsSync(BUILDOZER_SPEC_PATH)) {
      const spec = fs.readFileSync(BUILDOZER_SPEC_PATH, "utf8");
      const updated = spec.replace(/^version\s*=\s*.*$/m, `version = ${appVersion}`);
      fs.writeFileSync(BUILDOZER_SPEC_PATH, updated, "utf8");
    }
    if (fs.existsSync(APP_CORE_PATH)) {
      const core = fs.readFileSync(APP_CORE_PATH, "utf8");
      const updated = core.replace(
        /^APP_VERSION\s*=\s*"[^"]*"$/m,
        `APP_VERSION = "${appVersion}"`
      );
      fs.writeFileSync(APP_CORE_PATH, updated, "utf8");
    }
  } catch {
    // Best-effort sync on writable filesystems
  }
}

export default async function handler(
  req: HttpLikeRequest,
  res: HttpLikeResponse
): Promise<void> {
  const method = (req.method || "GET").toUpperCase();

  if (method === "GET") {
    res.status(200).json(readManifestFile());
    return;
  }

  if (method !== "POST") {
    res.status(405).json({ error: "Method not allowed." });
    return;
  }

  const body =
    typeof req.body === "string"
      ? (() => {
          try {
            return JSON.parse(req.body) as Record<string, unknown>;
          } catch {
            return {};
          }
        })()
      : (req.body as Record<string, unknown> | undefined) || {};

  const current = readManifestFile();
  const next = normalizeAppReleaseManifest(
    { ...body, updatedAt: new Date().toISOString() },
    current
  );

  try {
    fs.mkdirSync(path.dirname(MANIFEST_PATH), { recursive: true });
    fs.writeFileSync(MANIFEST_PATH, `${JSON.stringify(next, null, 2)}\n`, "utf8");
    syncPythonAppVersionFiles(next.appVersion);
    res.status(200).json({ saved: true, syncedPythonFiles: true, manifest: next });
  } catch (err) {
    res.status(500).json({
      error:
        err instanceof Error
          ? err.message
          : "Failed to persist public/app-release.json.",
    });
  }
}
