#!/usr/bin/env python3
"""Synchronize public/app-release.json with python_app/buildozer.spec and python_app/app_core.py.

Used both by GitHub Actions when publishing a new Python APK release and whenever
website updates bump webVersion or appVersion.
"""

from __future__ import annotations

import argparse
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import re


ROOT = Path(__file__).resolve().parent.parent
MANIFEST_PATH = ROOT / "public" / "app-release.json"
BUILDOZER_SPEC_PATH = ROOT / "python_app" / "buildozer.spec"
APP_CORE_PATH = ROOT / "python_app" / "app_core.py"


def compute_sha256(file_path: Path) -> str:
    digest = hashlib.sha256()
    with file_path.open("rb") as handle:
        for chunk in iter(lambda: handle.read(65536), b""):
            digest.update(chunk)
    return digest.hexdigest()


def bump_web_version(current: str, now: datetime | None = None) -> str:
    dt = now or datetime.now(timezone.utc)
    prefix = f"{dt.year}.{dt.month:02d}.{dt.day:02d}"
    match = re.match(r"^(\d{4}\.\d{2}\.\d{2})\.(\d+)$", current.strip())
    if match and match.group(1) == prefix:
        return f"{prefix}.{int(match.group(2)) + 1}"
    return f"{prefix}.1"


def sync_python_sources(app_version: str) -> None:
    if BUILDOZER_SPEC_PATH.exists():
        spec_text = BUILDOZER_SPEC_PATH.read_text(encoding="utf-8")
        updated_spec = re.sub(
            r"(?m)^version\s*=\s*.*$",
            f"version = {app_version}",
            spec_text,
        )
        BUILDOZER_SPEC_PATH.write_text(updated_spec, encoding="utf-8")

    if APP_CORE_PATH.exists():
        core_text = APP_CORE_PATH.read_text(encoding="utf-8")
        updated_core = re.sub(
            r'(?m)^APP_VERSION\s*=\s*"[^"]*"$',
            f'APP_VERSION = "{app_version}"',
            core_text,
        )
        APP_CORE_PATH.write_text(updated_core, encoding="utf-8")


def main() -> None:
    parser = argparse.ArgumentParser(description="Sync Meridian release manifest and Python APK version.")
    parser.add_argument("--app-version", default="", help="Override appVersion (e.g. 1.0.1)")
    parser.add_argument("--bump-web", action="store_true", help="Bump webVersion for today")
    parser.add_argument("--github-repo", default="", help="GitHub owner/repo slug")
    parser.add_argument("--apk-path", default="", help="Path to built APK for SHA-256 checksum")
    parser.add_argument("--channel", default="", choices=["", "stable", "beta"], help="Release channel")
    parser.add_argument("--release-notes", default="", help="Optional release notes override")
    args = parser.parse_args()

    manifest = json.loads(MANIFEST_PATH.read_text(encoding="utf-8"))

    if args.app_version.strip():
        manifest["appVersion"] = args.app_version.strip().lstrip("v")
    if args.bump_web:
        manifest["webVersion"] = bump_web_version(str(manifest.get("webVersion") or ""))
    if args.channel:
        manifest["channel"] = args.channel
    if args.release_notes.strip():
        manifest["releaseNotes"] = args.release_notes.strip()

    app_version = str(manifest.get("appVersion") or "1.0.0").strip()
    release_tag = f"v{app_version}"
    apk_filename = f"meridian-{release_tag}.apk"

    manifest["releaseTag"] = release_tag
    manifest["apkFilename"] = apk_filename

    repo = args.github_repo.strip() or str(manifest.get("githubRepo") or "").strip()
    if repo:
        manifest["githubRepo"] = repo
        manifest["releaseUrl"] = f"https://github.com/{repo}/releases/tag/{release_tag}"
        manifest["apkDownloadUrl"] = (
            f"https://github.com/{repo}/releases/download/{release_tag}/{apk_filename}"
        )

    if args.apk_path.strip():
        apk_file = Path(args.apk_path.strip())
        if apk_file.exists():
            manifest["apkSha256"] = compute_sha256(apk_file)

    manifest["updatedAt"] = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")

    MANIFEST_PATH.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    sync_python_sources(app_version)
    print(f"Synced manifest: appVersion={app_version}, webVersion={manifest['webVersion']}, tag={release_tag}")


if __name__ == "__main__":
    main()
