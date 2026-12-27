"""Unit tests for the Meridian full-Python app core and update manager."""

from __future__ import annotations

from pathlib import Path
import tempfile
import unittest

from python_app.app_core import (
    AppSettings,
    evaluate_update_status,
    is_below_minimum,
    is_newer_version,
    load_settings,
    normalize_website_url,
    parse_remote_release,
    parse_version_tuple,
    play_rps_round,
    save_settings,
)


class AppCoreTests(unittest.TestCase):
    def test_version_parsing_and_comparison(self) -> None:
        self.assertEqual(parse_version_tuple("1.2.3"), (1, 2, 3, 0))
        self.assertEqual(parse_version_tuple("v2026.12.27.4"), (2026, 12, 27, 4))
        self.assertTrue(is_newer_version("1.1.0", "1.0.0"))
        self.assertFalse(is_newer_version("1.0.0", "1.0.0"))
        self.assertTrue(is_below_minimum("1.0.0", "1.2.0"))
        self.assertFalse(is_below_minimum("1.2.0", "1.2.0"))

    def test_evaluate_update_status_detects_apk_and_web_updates(self) -> None:
        release = parse_remote_release(
            {
                "appVersion": "1.2.0",
                "minSupportedVersion": "1.1.0",
                "webVersion": "2026.12.27.3",
                "channel": "stable",
                "forceUpdate": False,
                "releaseNotes": "Added offline sync.",
                "apkDownloadUrl": "https://github.com/org/meridian/releases/download/v1.2.0/meridian-v1.2.0.apk",
            }
        )
        settings = AppSettings(last_seen_web_version="2026.12.27.1")
        status = evaluate_update_status(release, settings, current_app_version="1.0.0")

        self.assertTrue(status.app_update_available)
        self.assertTrue(status.force_update_required)
        self.assertTrue(status.web_content_updated)
        self.assertEqual(status.latest_app_version, "1.2.0")

    def test_settings_persistence_round_trip(self) -> None:
        with tempfile.TemporaryDirectory() as tmpdir:
            path = Path(tmpdir) / "settings.json"
            original = AppSettings(
                website_url="meridian.example.com/",
                channel="beta",
                auto_check_on_launch=False,
                sync_web_content_on_launch=True,
                notify_on_web_update=False,
                last_seen_web_version="2026.12.27.2",
            )
            save_settings(path, original)
            loaded = load_settings(path)
            self.assertEqual(loaded.website_url, "https://meridian.example.com")
            self.assertEqual(loaded.channel, "beta")
            self.assertFalse(loaded.auto_check_on_launch)
            self.assertEqual(loaded.last_seen_web_version, "2026.12.27.2")

    def test_normalize_website_url(self) -> None:
        self.assertEqual(normalize_website_url("https://example.com///"), "https://example.com")
        self.assertEqual(normalize_website_url("example.com"), "https://example.com")

    def test_play_rps_round(self) -> None:
        cpu, res = play_rps_round("rock", rng=lambda _: "scissors")
        self.assertEqual((cpu, res), ("scissors", "win"))
        cpu, res = play_rps_round("paper", rng=lambda _: "paper")
        self.assertEqual((cpu, res), ("paper", "tie"))
        with self.assertRaises(ValueError):
            play_rps_round("laser")


if __name__ == "__main__":
    unittest.main()
