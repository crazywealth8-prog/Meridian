import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  buildReleaseUrls,
  bumpPatchVersion,
  bumpWebVersionString,
  normalizeAppReleaseManifest,
  sanitizeGithubRepo,
} from "./appReleaseCore";

test("bundled public/app-release.json normalizes cleanly", () => {
  const path = resolve(process.cwd(), "public/app-release.json");
  const raw = JSON.parse(readFileSync(path, "utf8")) as unknown;
  const manifest = normalizeAppReleaseManifest(raw);

  assert.equal(manifest.appVersion, "1.0.0");
  assert.equal(manifest.releaseTag, "v1.0.0");
  assert.equal(manifest.apkFilename, "meridian-v1.0.0.apk");
  assert.equal(manifest.channel, "stable");
  assert.equal(manifest.autoCheckUpdates, true);
});

test("sanitizeGithubRepo extracts owner/repo from slugs and full GitHub URLs", () => {
  assert.equal(sanitizeGithubRepo("crazywealth/meridian"), "crazywealth/meridian");
  assert.equal(
    sanitizeGithubRepo("https://github.com/crazywealth/meridian.git"),
    "crazywealth/meridian"
  );
  assert.equal(sanitizeGithubRepo("not-a-valid-repo"), "");
});

test("bumpPatchVersion and bumpWebVersionString increment versions accurately", () => {
  assert.equal(bumpPatchVersion("1.0.0"), "1.0.1");
  assert.equal(bumpPatchVersion("v2.3.9"), "2.3.10");

  const fixedDate = new Date("2026-12-27T17:00:00Z");
  assert.equal(bumpWebVersionString("2026.12.27.1", fixedDate), "2026.12.27.2");
  assert.equal(bumpWebVersionString("2026.12.26.4", fixedDate), "2026.12.27.1");
});

test("buildReleaseUrls constructs GitHub Releases tag and APK download URLs", () => {
  const urls = buildReleaseUrls("crazywealth/meridian", "1.2.0");
  assert.equal(urls.releaseTag, "v1.2.0");
  assert.equal(urls.apkFilename, "meridian-v1.2.0.apk");
  assert.equal(
    urls.releaseUrl,
    "https://github.com/crazywealth/meridian/releases/tag/v1.2.0"
  );
  assert.equal(
    urls.apkDownloadUrl,
    "https://github.com/crazywealth/meridian/releases/download/v1.2.0/meridian-v1.2.0.apk"
  );
});
