#!/usr/bin/env python3
"""Meridian — Full Python Android & Desktop App (Kivy).

Builds into an Android APK via Buildozer (.github/workflows/build-python-apk-release.yml)
and syncs live website briefings + release update settings from /app-release.json
and /latest-updates.json.
"""

from __future__ import annotations

from pathlib import Path
import threading
import webbrowser

from kivy.app import App
from kivy.clock import Clock
from kivy.core.window import Window
from kivy.graphics import Color, Rectangle
from kivy.metrics import dp
from kivy.uix.boxlayout import BoxLayout
from kivy.uix.button import Button
from kivy.uix.gridlayout import GridLayout
from kivy.uix.label import Label
from kivy.uix.scrollview import ScrollView
from kivy.uix.switch import Switch
from kivy.uix.tabbedpanel import TabbedPanel, TabbedPanelItem
from kivy.uix.textinput import TextInput

from app_core import (
    APP_VERSION,
    DEFAULT_SETTINGS_FILENAME,
    AppSettings,
    RemoteReleaseInfo,
    evaluate_update_status,
    fetch_latest_updates,
    fetch_remote_release,
    load_settings,
    normalize_website_url,
    play_rps_round,
    save_settings,
)

# Neo-Terminal Olive / Lime Palette matching Meridian Web
BG_OBSIDIAN = (0.039, 0.047, 0.035, 1)      # #0A0C09
SURFACE_CARD = (0.067, 0.078, 0.063, 1)     # #111410
BTN_OLIVE = (0.247, 0.384, 0.071, 1)        # #3F6212
BTN_DARK = (0.090, 0.110, 0.082, 1)         # #171C15
TEXT_PRIMARY = (0.847, 0.886, 0.835, 1)     # #D8E2D5
TEXT_HEADING = (0.941, 0.961, 0.933, 1)     # #F0F5EE
TEXT_MUTED = (0.478, 0.525, 0.467, 1)       # #7A8677
ACCENT_LIME = (0.518, 0.800, 0.086, 1)      # #84CC16


def styled_button(text: str, primary: bool = True, height: int = 44) -> Button:
    btn = Button(
        text=text.upper(),
        size_hint_y=None,
        height=dp(height),
        background_normal="",
        background_color=BTN_OLIVE if primary else BTN_DARK,
        color=(0.925, 0.988, 0.796, 1) if primary else TEXT_PRIMARY,
        bold=True,
        font_size=dp(12),
    )
    return btn


class CardBox(BoxLayout):
    """Flat Neo-Terminal surface container."""

    def __init__(self, **kwargs):
        super().__init__(**kwargs)
        with self.canvas.before:
            Color(*SURFACE_CARD)
            self._bg = Rectangle(pos=self.pos, size=self.size)
        self.bind(pos=self._sync_bg, size=self._sync_bg)

    def _sync_bg(self, *_args):
        self._bg.pos = self.pos
        self._bg.size = self.size


class MeridianPythonApp(App):
    title = f"Meridian v{APP_VERSION}"

    def build(self):
        Window.clearcolor = BG_OBSIDIAN
        self.settings_path = Path(self.user_data_dir) / DEFAULT_SETTINGS_FILENAME
        self.settings: AppSettings = load_settings(self.settings_path)
        self.latest_release: RemoteReleaseInfo | None = None

        # Rock Paper Scissors scoreboard state
        self.rps_wins = 0
        self.rps_losses = 0
        self.rps_ties = 0
        self.rps_streak = 0

        root = BoxLayout(orientation="vertical", padding=dp(12), spacing=dp(10))

        # Top header
        header = BoxLayout(orientation="horizontal", size_hint_y=None, height=dp(42), spacing=dp(8))
        title_label = Label(
            text=f"MERIDIAN  ·  v{APP_VERSION}",
            color=ACCENT_LIME,
            bold=True,
            font_size=dp(16),
            halign="left",
            valign="middle",
        )
        title_label.bind(size=lambda inst, val: setattr(inst, "text_size", val))

        open_web_btn = styled_button("Open Web", primary=False, height=36)
        open_web_btn.size_hint_x = None
        open_web_btn.width = dp(104)
        open_web_btn.bind(on_release=lambda *_: webbrowser.open(self.settings.website_url))

        header.add_widget(title_label)
        header.add_widget(open_web_btn)
        root.add_widget(header)

        # Update notification banner (shown when a newer APK or website update is detected)
        self.banner_box = CardBox(
            orientation="horizontal",
            size_hint_y=None,
            height=0,
            opacity=0,
            padding=dp(10),
            spacing=dp(8),
        )
        self.banner_label = Label(
            text="",
            color=TEXT_HEADING,
            font_size=dp(12),
            halign="left",
            valign="middle",
        )
        self.banner_label.bind(size=lambda inst, val: setattr(inst, "text_size", val))
        self.banner_action_btn = styled_button("Download APK", primary=True, height=34)
        self.banner_action_btn.size_hint_x = None
        self.banner_action_btn.width = dp(126)
        self.banner_action_btn.bind(on_release=self._open_release_download)
        self.banner_box.add_widget(self.banner_label)
        self.banner_box.add_widget(self.banner_action_btn)
        root.add_widget(self.banner_box)

        # Tabs
        tabs = TabbedPanel(
            do_default_tab=False,
            tab_height=dp(40),
            background_color=BG_OBSIDIAN,
        )
        tabs.add_widget(self._build_updates_tab())
        tabs.add_widget(self._build_rps_tab())
        tabs.add_widget(self._build_notes_tab())
        tabs.add_widget(self._build_settings_tab())
        root.add_widget(tabs)

        if self.settings.auto_check_on_launch:
            Clock.schedule_once(lambda _dt: self.check_for_updates_async(), 0.4)
        if self.settings.sync_web_content_on_launch:
            Clock.schedule_once(lambda _dt: self.refresh_briefing_async(), 0.6)

        return root

    def _build_updates_tab(self) -> TabbedPanelItem:
        tab = TabbedPanelItem(text="BRIEFING")
        layout = BoxLayout(orientation="vertical", padding=dp(8), spacing=dp(10))

        top_bar = BoxLayout(size_hint_y=None, height=dp(44), spacing=dp(8))
        self.briefing_headline = Label(
            text="Scheduled Website Briefing",
            color=TEXT_HEADING,
            bold=True,
            font_size=dp(15),
            halign="left",
            valign="middle",
        )
        self.briefing_headline.bind(size=lambda inst, val: setattr(inst, "text_size", val))
        refresh_btn = styled_button("Refresh", primary=True, height=38)
        refresh_btn.size_hint_x = None
        refresh_btn.width = dp(96)
        refresh_btn.bind(on_release=lambda *_: self.refresh_briefing_async())
        top_bar.add_widget(self.briefing_headline)
        top_bar.add_widget(refresh_btn)
        layout.add_widget(top_bar)

        self.briefing_meta = Label(
            text="Syncing /latest-updates.json...",
            color=TEXT_MUTED,
            font_size=dp(11),
            size_hint_y=None,
            height=dp(20),
            halign="left",
            valign="middle",
        )
        self.briefing_meta.bind(size=lambda inst, val: setattr(inst, "text_size", val))
        layout.add_widget(self.briefing_meta)

        scroll = ScrollView()
        self.briefing_list = BoxLayout(
            orientation="vertical",
            spacing=dp(8),
            size_hint_y=None,
        )
        self.briefing_list.bind(minimum_height=self.briefing_list.setter("height"))
        scroll.add_widget(self.briefing_list)
        layout.add_widget(scroll)

        tab.add_widget(layout)
        return tab

    def _build_rps_tab(self) -> TabbedPanelItem:
        tab = TabbedPanelItem(text="RPS GAME")
        layout = BoxLayout(orientation="vertical", padding=dp(8), spacing=dp(12))

        self.rps_score_label = Label(
            text="YOU: 0   ·   CPU: 0   ·   TIES: 0   ·   STREAK: 0",
            color=ACCENT_LIME,
            bold=True,
            font_size=dp(13),
            size_hint_y=None,
            height=dp(32),
        )
        layout.add_widget(self.rps_score_label)

        arena = CardBox(orientation="vertical", padding=dp(14), spacing=dp(8), size_hint_y=None, height=dp(132))
        self.rps_outcome_label = Label(
            text="READY TO PLAY",
            color=TEXT_HEADING,
            bold=True,
            font_size=dp(18),
        )
        self.rps_detail_label = Label(
            text="Choose Rock, Paper, or Scissors below.",
            color=TEXT_PRIMARY,
            font_size=dp(13),
        )
        arena.add_widget(self.rps_outcome_label)
        arena.add_widget(self.rps_detail_label)
        layout.add_widget(arena)

        choices = GridLayout(cols=3, spacing=dp(8), size_hint_y=None, height=dp(54))
        for move in ("rock", "paper", "scissors"):
            btn = styled_button(move, primary=True, height=50)
            btn.bind(on_release=lambda _btn, m=move: self._on_rps_move(m))
            choices.add_widget(btn)
        layout.add_widget(choices)

        reset_btn = styled_button("Reset Score", primary=False, height=40)
        reset_btn.bind(on_release=lambda *_: self._reset_rps())
        layout.add_widget(reset_btn)
        layout.add_widget(Label())  # spacer

        tab.add_widget(layout)
        return tab

    def _build_notes_tab(self) -> TabbedPanelItem:
        tab = TabbedPanelItem(text="NOTES")
        scroll = ScrollView()
        layout = BoxLayout(orientation="vertical", padding=dp(8), spacing=dp(12), size_hint_y=None)
        layout.bind(minimum_height=layout.setter("height"))

        note_items = [
            (
                "PLANT PHYSIOLOGY — BIOLOGY CH. 9 (PDF)",
                "Open your uploaded 4-page HSC Biology 1st Paper Chapter 9 (উদ্ভিদ শারীরতত্ত্ব) MCQ & CQ master note.",
                "Open Plant Physiology PDF",
                "/assets/aistudio/udbhid_sharirtottwo_note_d76c840c.pdf",
            ),
            (
                "CELL CHEMISTRY — BIOLOGY CH. 3 (PDF)",
                "Open your uploaded 11-page HSC Biology 1st Paper Chapter 3 (কোষ রসায়ন) MCQ & CQ master note.",
                "Open Cell Chemistry PDF",
                "/assets/aistudio/kosh_roshayon_note_f6ab952c.pdf",
            ),
            (
                "HSC ICT CH. 5 — C PROGRAMMING HANDBOOK (PDF)",
                "Open your uploaded 8-page HSC ICT Chapter 5 C Programming complete master handbook (11 types + 19+ programs).",
                "Open ICT C Programming PDF",
                "/assets/aistudio/hsc_ict_ch5_complete_handbook_4d007eff.pdf",
            ),
            (
                "BIOLOGY TEST SUGGESTION — HSC 27 (PDF)",
                "Open your uploaded 30-page Biology 1st & 2nd Paper CQ + MCQ compressed test suggestion directly from Meridian.",
                "Open Biology HSC 27 PDF",
                "/assets/aistudio/________________________HSC_27_________________becd2f62.pdf",
            ),
            (
                "ECONOMIC CHEMISTRY QUICK NOTEBOOK (PDF)",
                "Open your uploaded 3-page HSC Chemistry 2nd Paper Chapter 5 notebook directly from Meridian.",
                "Open Chemistry PDF",
                "/assets/aistudio/economic_chemistry_quick_notebook_3f731f66.pdf",
            ),
        ]

        for title, description, cta_label, pdf_path in note_items:
            card = CardBox(orientation="vertical", padding=dp(14), spacing=dp(10), size_hint_y=None, height=dp(174))
            heading = Label(
                text=title,
                color=TEXT_HEADING,
                bold=True,
                font_size=dp(14),
                halign="left",
                valign="middle",
            )
            heading.bind(size=lambda inst, val: setattr(inst, "text_size", val))
            desc = Label(
                text=description,
                color=TEXT_PRIMARY,
                font_size=dp(12),
                halign="left",
                valign="top",
            )
            desc.bind(size=lambda inst, val: setattr(inst, "text_size", val))
            open_pdf_btn = styled_button(cta_label, primary=True, height=42)
            open_pdf_btn.bind(
                on_release=lambda _btn, p=pdf_path: webbrowser.open(f"{self.settings.website_url}{p}")
            )
            card.add_widget(heading)
            card.add_widget(desc)
            card.add_widget(open_pdf_btn)
            layout.add_widget(card)

        scroll.add_widget(layout)
        tab.add_widget(scroll)
        return tab

    def _build_settings_tab(self) -> TabbedPanelItem:
        tab = TabbedPanelItem(text="UPDATES")
        scroll = ScrollView()
        layout = BoxLayout(orientation="vertical", padding=dp(8), spacing=dp(10), size_hint_y=None)
        layout.bind(minimum_height=layout.setter("height"))

        self.update_status_label = Label(
            text=f"Installed App Version: v{APP_VERSION}\nTap 'Check Website Updates' to sync.",
            color=TEXT_PRIMARY,
            font_size=dp(12),
            size_hint_y=None,
            height=dp(58),
            halign="left",
            valign="middle",
        )
        self.update_status_label.bind(size=lambda inst, val: setattr(inst, "text_size", val))
        layout.add_widget(self.update_status_label)

        url_label = Label(
            text="MERIDIAN WEBSITE URL",
            color=TEXT_MUTED,
            font_size=dp(11),
            size_hint_y=None,
            height=dp(20),
            halign="left",
        )
        url_label.bind(size=lambda inst, val: setattr(inst, "text_size", val))
        layout.add_widget(url_label)

        self.url_input = TextInput(
            text=self.settings.website_url,
            multiline=False,
            size_hint_y=None,
            height=dp(42),
            background_color=SURFACE_CARD,
            foreground_color=TEXT_PRIMARY,
            cursor_color=ACCENT_LIME,
        )
        layout.add_widget(self.url_input)

        # Toggle rows
        self.auto_check_switch = Switch(active=self.settings.auto_check_on_launch)
        layout.add_widget(self._toggle_row("Auto-check updates on launch", self.auto_check_switch))

        self.sync_web_switch = Switch(active=self.settings.sync_web_content_on_launch)
        layout.add_widget(self._toggle_row("Sync website updates automatically", self.sync_web_switch))

        self.notify_web_switch = Switch(active=self.settings.notify_on_web_update)
        layout.add_widget(self._toggle_row("Notify when website version bumps", self.notify_web_switch))

        actions = GridLayout(cols=2, spacing=dp(8), size_hint_y=None, height=dp(46))
        save_btn = styled_button("Save Settings", primary=True, height=44)
        save_btn.bind(on_release=lambda *_: self._save_user_settings())
        check_btn = styled_button("Check Updates", primary=False, height=44)
        check_btn.bind(on_release=lambda *_: self.check_for_updates_async())
        actions.add_widget(save_btn)
        actions.add_widget(check_btn)
        layout.add_widget(actions)

        self.download_apk_btn = styled_button("Open Releases / Download APK", primary=False, height=44)
        self.download_apk_btn.bind(on_release=self._open_release_download)
        layout.add_widget(self.download_apk_btn)

        scroll.add_widget(layout)
        tab.add_widget(scroll)
        return tab

    def _toggle_row(self, title: str, switch: Switch) -> BoxLayout:
        row = CardBox(orientation="horizontal", size_hint_y=None, height=dp(48), padding=dp(10), spacing=dp(8))
        lbl = Label(text=title, color=TEXT_PRIMARY, font_size=dp(12), halign="left", valign="middle")
        lbl.bind(size=lambda inst, val: setattr(inst, "text_size", val))
        switch.size_hint_x = None
        switch.width = dp(64)
        row.add_widget(lbl)
        row.add_widget(switch)
        return row

    def _on_rps_move(self, player_move: str) -> None:
        cpu_move, result = play_rps_round(player_move)
        if result == "win":
            self.rps_wins += 1
            self.rps_streak += 1
            verdict = "YOU WIN!"
        elif result == "lose":
            self.rps_losses += 1
            self.rps_streak = 0
            verdict = "COMPUTER WINS"
        else:
            self.rps_ties += 1
            verdict = "TIE ROUND"

        self.rps_outcome_label.text = verdict
        self.rps_detail_label.text = f"You chose {player_move.title()}  vs  Computer chose {cpu_move.title()}"
        self.rps_score_label.text = (
            f"YOU: {self.rps_wins}   ·   CPU: {self.rps_losses}   ·   "
            f"TIES: {self.rps_ties}   ·   STREAK: {self.rps_streak}"
        )

    def _reset_rps(self) -> None:
        self.rps_wins = 0
        self.rps_losses = 0
        self.rps_ties = 0
        self.rps_streak = 0
        self.rps_outcome_label.text = "READY TO PLAY"
        self.rps_detail_label.text = "Choose Rock, Paper, or Scissors below."
        self.rps_score_label.text = "YOU: 0   ·   CPU: 0   ·   TIES: 0   ·   STREAK: 0"

    def _save_user_settings(self) -> None:
        self.settings.website_url = normalize_website_url(self.url_input.text)
        self.settings.auto_check_on_launch = bool(self.auto_check_switch.active)
        self.settings.sync_web_content_on_launch = bool(self.sync_web_switch.active)
        self.settings.notify_on_web_update = bool(self.notify_web_switch.active)
        save_settings(self.settings_path, self.settings)
        self.update_status_label.text = (
            f"Settings saved for {self.settings.website_url}\nInstalled App: v{APP_VERSION}"
        )

    def refresh_briefing_async(self) -> None:
        self.briefing_meta.text = f"Fetching {self.settings.website_url}/latest-updates.json..."

        def worker():
            try:
                data = fetch_latest_updates(self.settings.website_url)
                Clock.schedule_once(lambda _dt: self._render_briefing(data))
            except Exception as exc:
                Clock.schedule_once(lambda _dt, err=str(exc): self._render_briefing_error(err))

        threading.Thread(target=worker, daemon=True).start()

    def _render_briefing(self, data: dict) -> None:
        self.briefing_headline.text = str(data.get("headline") or "Scheduled Briefing")
        generated_at = str(data.get("generatedAt") or "")
        model = str(data.get("model") or "gemini-helium")
        self.briefing_meta.text = f"Updated {generated_at} · {model}"
        self.briefing_list.clear_widgets()

        items = data.get("items") if isinstance(data.get("items"), list) else []
        for idx, item in enumerate(items, start=1):
            if not isinstance(item, dict):
                continue
            card = CardBox(orientation="vertical", padding=dp(12), spacing=dp(4), size_hint_y=None, height=dp(106))
            kicker = Label(
                text=f"{idx:02d}  ·  {str(item.get('category', 'FOCUS')).upper()}  ·  {str(item.get('tag', 'UPDATE')).upper()}",
                color=ACCENT_LIME,
                font_size=dp(10),
                size_hint_y=None,
                height=dp(18),
                halign="left",
            )
            kicker.bind(size=lambda inst, val: setattr(inst, "text_size", val))

            title = Label(
                text=str(item.get("title") or ""),
                color=TEXT_HEADING,
                bold=True,
                font_size=dp(13),
                size_hint_y=None,
                height=dp(24),
                halign="left",
            )
            title.bind(size=lambda inst, val: setattr(inst, "text_size", val))

            detail = Label(
                text=str(item.get("detail") or ""),
                color=TEXT_PRIMARY,
                font_size=dp(11.5),
                halign="left",
                valign="top",
            )
            detail.bind(size=lambda inst, val: setattr(inst, "text_size", val))

            card.add_widget(kicker)
            card.add_widget(title)
            card.add_widget(detail)
            self.briefing_list.add_widget(card)

    def _render_briefing_error(self, error_text: str) -> None:
        self.briefing_meta.text = f"Could not reach /latest-updates.json ({error_text})"

    def check_for_updates_async(self) -> None:
        self.update_status_label.text = f"Checking {self.settings.website_url}/app-release.json..."

        def worker():
            try:
                release = fetch_remote_release(self.settings.website_url)
                Clock.schedule_once(lambda _dt: self._apply_release_check(release))
            except Exception as exc:
                Clock.schedule_once(lambda _dt, err=str(exc): self._apply_release_error(err))

        threading.Thread(target=worker, daemon=True).start()

    def _apply_release_check(self, release: RemoteReleaseInfo) -> None:
        self.latest_release = release
        status = evaluate_update_status(release, self.settings, APP_VERSION)

        if status.web_content_updated:
            self.settings.last_seen_web_version = release.web_version
            save_settings(self.settings_path, self.settings)
            if self.settings.sync_web_content_on_launch:
                self.refresh_briefing_async()

        if status.app_update_available:
            prefix = "REQUIRED UPDATE" if status.force_update_required else "UPDATE AVAILABLE"
            self.banner_label.text = f"{prefix}: Meridian v{release.app_version} is ready on Releases."
            self.banner_box.height = dp(52)
            self.banner_box.opacity = 1
            self.update_status_label.text = (
                f"{prefix}: v{release.app_version} (installed v{APP_VERSION}) · Web {release.web_version}\n"
                f"{release.release_notes}"
            )
        else:
            if status.web_content_updated and self.settings.notify_on_web_update:
                self.banner_label.text = f"Website updated to {release.web_version} — synced automatically."
                self.banner_box.height = dp(48)
                self.banner_box.opacity = 1
            else:
                self.banner_box.height = 0
                self.banner_box.opacity = 0
            self.update_status_label.text = (
                f"Up to date: App v{APP_VERSION} · Web {release.web_version} ({release.channel})\n"
                f"Updated: {release.updated_at}"
            )

    def _apply_release_error(self, error_text: str) -> None:
        self.update_status_label.text = f"Update check failed: {error_text}"

    def _open_release_download(self, *_args) -> None:
        if self.latest_release and self.latest_release.apk_download_url:
            webbrowser.open(self.latest_release.apk_download_url)
        elif self.latest_release and self.latest_release.release_url:
            webbrowser.open(self.latest_release.release_url)
        else:
            webbrowser.open(self.settings.website_url)


if __name__ == "__main__":
    MeridianPythonApp().run()
