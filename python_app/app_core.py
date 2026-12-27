"""Core logic for the full-Python Meridian mobile & desktop app.

Handles semantic version comparison, remote update checks against the Meridian
website (/app-release.json and /latest-updates.json), persistent user update
settings, and embedded Rock, Paper, Scissors gameplay.
"""

from __future__ import annotations

from dataclasses import asdict, dataclass
import json
from pathlib import Path
import random
import re
from typing import Any, Callable, Sequence
import urllib.error
import urllib.request

APP_VERSION = "1.0.0"
DEFAULT_WEBSITE_URL = "https://meridian-8fjc.vercel.app"
DEFAULT_SETTINGS_FILENAME = "meridian_app_settings.json"

RPS_CHOICES: tuple[str, ...] = ("rock", "paper", "scissors")
RPS_WINNING_PAIRS: dict[str, str] = {
    "rock": "scissors",
    "paper": "rock",
    "scissors": "paper",
}

SEMVER_RE = re.compile(r"^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?(?:\.(\d+))?")


@dataclass
class AppSettings:
    website_url: str = DEFAULT_WEBSITE_URL
    channel: str = "stable"
    auto_check_on_launch: bool = True
    sync_web_content_on_launch: bool = True
    notify_on_web_update: bool = True
    last_seen_web_version: str = ""


@dataclass
class RemoteReleaseInfo:
    app_version: str
    min_supported_version: str
    web_version: str
    channel: str
    force_update: bool
    auto_check_updates: bool
    sync_web_content_on_launch: bool
    release_notes: str
    release_tag: str
    apk_filename: str
    release_url: str
    apk_download_url: str
    updated_at: str


@dataclass
class UpdateCheckResult:
    current_app_version: str
    latest_app_version: str
    web_version: str
    app_update_available: bool
    force_update_required: bool
    web_content_updated: bool
    release_notes: str
    apk_download_url: str
    release_url: str


def parse_version_tuple(version: str) -> tuple[int, int, int, int]:
    """Parse a semantic/dotted version string like '1.2.3' or '2026.12.27.1'."""
    match = SEMVER_RE.match(version.strip())
    if not match:
        return (0, 0, 0, 0)
    parts = [int(group) if group is not None else 0 for group in match.groups()]
    return (parts[0], parts[1], parts[2], parts[3])


def is_newer_version(candidate: str, current: str) -> bool:
    """Return True if candidate version is strictly greater than current."""
    return parse_version_tuple(candidate) > parse_version_tuple(current)


def is_below_minimum(current: str, minimum: str) -> bool:
    """Return True if current installed app version is below minSupportedVersion."""
    return parse_version_tuple(current) < parse_version_tuple(minimum)


def normalize_website_url(url: str) -> str:
    """Trim whitespace and trailing slashes from the website base URL."""
    cleaned = url.strip().rstrip("/")
    if not cleaned:
        return DEFAULT_WEBSITE_URL
    if not cleaned.startswith(("http://", "https://")):
        return f"https://{cleaned}"
    return cleaned


def parse_remote_release(payload: dict[str, Any]) -> RemoteReleaseInfo:
    """Validate and normalize JSON loaded from /app-release.json."""
    if not isinstance(payload, dict):
        raise ValueError("Release payload must be a JSON object.")

    app_version = str(payload.get("appVersion") or APP_VERSION).strip()
    min_supported = str(payload.get("minSupportedVersion") or "1.0.0").strip()
    web_version = str(payload.get("webVersion") or "").strip()
    channel = str(payload.get("channel") or "stable").strip().lower()
    if channel not in {"stable", "beta"}:
        channel = "stable"

    return RemoteReleaseInfo(
        app_version=app_version,
        min_supported_version=min_supported,
        web_version=web_version,
        channel=channel,
        force_update=bool(payload.get("forceUpdate", False)),
        auto_check_updates=bool(payload.get("autoCheckUpdates", True)),
        sync_web_content_on_launch=bool(payload.get("syncWebContentOnLaunch", True)),
        release_notes=str(payload.get("releaseNotes") or "").strip(),
        release_tag=str(payload.get("releaseTag") or f"v{app_version}").strip(),
        apk_filename=str(payload.get("apkFilename") or f"meridian-v{app_version}.apk").strip(),
        release_url=str(payload.get("releaseUrl") or "").strip(),
        apk_download_url=str(payload.get("apkDownloadUrl") or "").strip(),
        updated_at=str(payload.get("updatedAt") or "").strip(),
    )


def evaluate_update_status(
    release: RemoteReleaseInfo,
    settings: AppSettings,
    current_app_version: str = APP_VERSION,
) -> UpdateCheckResult:
    """Compare installed app + last-seen web version against the live website manifest."""
    app_update = is_newer_version(release.app_version, current_app_version)
    force_required = (
        app_update
        and (
            release.force_update
            or is_below_minimum(current_app_version, release.min_supported_version)
        )
    )
    web_updated = bool(
        release.web_version
        and release.web_version != settings.last_seen_web_version
    )

    return UpdateCheckResult(
        current_app_version=current_app_version,
        latest_app_version=release.app_version,
        web_version=release.web_version,
        app_update_available=app_update,
        force_update_required=force_required,
        web_content_updated=web_updated,
        release_notes=release.release_notes,
        apk_download_url=release.apk_download_url,
        release_url=release.release_url,
    )


def load_settings(settings_path: Path) -> AppSettings:
    """Load persisted app update settings from disk with safe defaults."""
    if not settings_path.exists():
        return AppSettings()
    try:
        raw = json.loads(settings_path.read_text(encoding="utf-8"))
        if not isinstance(raw, dict):
            return AppSettings()
        channel = str(raw.get("channel") or "stable").strip().lower()
        if channel not in {"stable", "beta"}:
            channel = "stable"
        return AppSettings(
            website_url=normalize_website_url(str(raw.get("website_url") or DEFAULT_WEBSITE_URL)),
            channel=channel,
            auto_check_on_launch=bool(raw.get("auto_check_on_launch", True)),
            sync_web_content_on_launch=bool(raw.get("sync_web_content_on_launch", True)),
            notify_on_web_update=bool(raw.get("notify_on_web_update", True)),
            last_seen_web_version=str(raw.get("last_seen_web_version") or "").strip(),
        )
    except (OSError, ValueError, TypeError):
        return AppSettings()


def save_settings(settings_path: Path, settings: AppSettings) -> None:
    """Persist app update settings cleanly to disk."""
    settings_path.parent.mkdir(parents=True, exist_ok=True)
    normalized = AppSettings(
        website_url=normalize_website_url(settings.website_url),
        channel="beta" if settings.channel == "beta" else "stable",
        auto_check_on_launch=bool(settings.auto_check_on_launch),
        sync_web_content_on_launch=bool(settings.sync_web_content_on_launch),
        notify_on_web_update=bool(settings.notify_on_web_update),
        last_seen_web_version=settings.last_seen_web_version.strip(),
    )
    settings_path.write_text(
        json.dumps(asdict(normalized), indent=2) + "\n",
        encoding="utf-8",
    )


def fetch_json_url(url: str, timeout: float = 12.0) -> dict[str, Any]:
    """Fetch a JSON document over HTTP/HTTPS using Python standard library."""
    req = urllib.request.Request(
        url,
        headers={
            "Accept": "application/json",
            "Cache-Control": "no-cache",
            "User-Agent": f"MeridianPythonApp/{APP_VERSION}",
        },
    )
    with urllib.request.urlopen(req, timeout=timeout) as response:
        body = response.read().decode("utf-8")
    parsed = json.loads(body)
    if not isinstance(parsed, dict):
        raise ValueError(f"Expected JSON object from {url}")
    return parsed


def fetch_remote_release(website_url: str, timeout: float = 12.0) -> RemoteReleaseInfo:
    base = normalize_website_url(website_url)
    payload = fetch_json_url(f"{base}/app-release.json", timeout=timeout)
    return parse_remote_release(payload)


def fetch_latest_updates(website_url: str, timeout: float = 12.0) -> dict[str, Any]:
    base = normalize_website_url(website_url)
    return fetch_json_url(f"{base}/latest-updates.json", timeout=timeout)


def play_rps_round(
    player_move: str,
    rng: Callable[[Sequence[str]], str] = random.choice,
) -> tuple[str, str]:
    """Play one Rock, Paper, Scissors round and return (computer_move, result)."""
    move = player_move.strip().lower()
    if move not in RPS_WINNING_PAIRS:
        raise ValueError(f"Invalid move: {player_move!r}")
    computer_move = rng(RPS_CHOICES)
    if move == computer_move:
        return computer_move, "tie"
    if RPS_WINNING_PAIRS[move] == computer_move:
        return computer_move, "win"
    return computer_move, "lose"
