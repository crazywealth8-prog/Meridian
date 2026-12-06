<div align="center">

<br />

<h1>M E R I D I A N</h1>

<p><strong>A Quiet-Luxury Personal Command Center in a Single HTML File.</strong></p>

<p>
  Zero dependencies &middot; Local-first &middot; Offline-ready &middot; Editorial Craft
</p>

<br />

<!-- Custom Quiet-Luxury Badges -->
<p>
  <img src="https://img.shields.io/badge/ARCHITECTURE-SINGLE_FILE_HTML-0C0C0B?style=flat-square&labelColor=141413&color=C5A880" alt="Single File HTML" />
  <img src="https://img.shields.io/badge/DEPENDENCIES-ZERO-0C0C0B?style=flat-square&labelColor=141413&color=8A8479" alt="Zero Dependencies" />
  <img src="https://img.shields.io/badge/STORAGE-LOCAL_FIRST_%2B_JSON-0C0C0B?style=flat-square&labelColor=141413&color=C5A880" alt="Local First Storage" />
  <img src="https://img.shields.io/badge/AUDIO-WEB_AUDIO_API-0C0C0B?style=flat-square&labelColor=141413&color=8A8479" alt="Web Audio API" />
</p>

<br />

<!-- Primary Hero Preview (Replace with your screenshot) -->
<img src="./assets/meridian-noir.png" alt="Meridian Obsidian Noir Interface" width="100%" />

<sub><em>Obsidian Noir &mdash; The Command Center at rest.</em></sub>

</div>

<br />

---

## Philosophy

Most productivity software is loud—crowded with notifications, subscriptions, and visual clutter. **Meridian** is built with the restraint of a Swiss timepiece and an architectural monograph. It replaces scattered browser tabs, sticky notes, timers, and habit trackers with one serene, self-contained HTML file that opens instantaneously and keeps your data strictly on your machine.

<br />

## Bespoke Themes & Design System

Meridian ships with two calibrated editorial palettes and strict typographic hierarchy (`Instrument Serif` for display, `Inter` for interface micro-labels, and `JetBrains Mono` for tabular data).

<table>
  <tr>
    <td width="50%" align="center">
      <img src="./assets/meridian-noir.png" alt="Obsidian Noir Theme" width="100%" />
      <br />
      <sub><strong>OBSIDIAN NOIR</strong> &mdash; Default Dark Atelier</sub>
    </td>
    <td width="50%" align="center">
      <img src="./assets/meridian-parchment.png" alt="Warm Parchment Theme" width="100%" />
      <br />
      <sub><strong>WARM PARCHMENT</strong> &mdash; Daylight Editorial</sub>
    </td>
  </tr>
</table>

<br />

| Token | Obsidian Noir | Warm Parchment | Role |
| :--- | :--- | :--- | :--- |
| **Canvas** | ![#0C0C0B](https://img.shields.io/badge/%20-%230C0C0B-0C0C0B?style=flat-square) | ![#F5F2EB](https://img.shields.io/badge/%20-%23F5F2EB-F5F2EB?style=flat-square) | Primary background |
| **Surface** | ![#141413](https://img.shields.io/badge/%20-%23141413-141413?style=flat-square) | ![#FDFCF9](https://img.shields.io/badge/%20-%23FDFCF9-FDFCF9?style=flat-square) | Elevated cards & panels |
| **Ink** | ![#EAE4D7](https://img.shields.io/badge/%20-%23EAE4D7-EAE4D7?style=flat-square) | ![#1C1917](https://img.shields.io/badge/%20-%231C1917-1C1917?style=flat-square) | Primary typography |
| **Accent** | ![#C5A880](https://img.shields.io/badge/%20-%23C5A880-C5A880?style=flat-square) | ![#8C6B43](https://img.shields.io/badge/%20-%238C6B43-8C6B43?style=flat-square) | Brushed champagne / Aged bronze |

<br />

---

## The Six Modules

| Module | Purpose | Key Capabilities |
| :--- | :--- | :--- |
| **01 &middot; Command Center** | Daily orientation | Editorial serif clock, strict Top 3 Priorities, borderless auto-saving scratchpad, and an 8-slot Quick-Launch grid. |
| **02 &middot; Focus Atelier** | Deep work & study | Category-tagged Pomodoro chronograph, procedural **Web Audio API** soundscapes (*Soft Rain*, *Warm Brown Noise*, *Deep Wind*), and a slide-over Quick-Reference Drawer. |
| **03 &middot; Rituals** | Consistency tracking | Resettable Morning & Evening habit checklists synchronized live with a 90-day stepped-opacity Consistency Heatmap. |
| **04 &middot; Local Vault** | Snippets & utilities | Searchable, taggable note/code library with one-click copy, plus an embedded scientific calculator and unit converter. |
| **05 &middot; Ledger & Journal** | 10-second reflection | Two-field micro-expense logger with weekly category breakdown bars and a chronological One-Line Journal. |
| **06 &middot; Parlor** | Cognitive resets | Three minimalist, persisted-score games: **Tessera** (2048 Noir), **Mnemosyne** (Spatial Memory Matrix), and **Equilibrium** (5&times;5 Lights Out). |

<br />

---

## Architecture

Everything runs natively inside the browser with zero external frameworks, zero build steps, and zero telemetry.

```mermaid
flowchart LR
    A[meridian.html] --> B[UI Engine & Themes]
    A --> C[Six Unified Modules]
    A --> D[Procedural Web Audio]
    C <--> E[(Browser localStorage)]
    E <--> F[JSON Export / Import]

    style A fill:#141413,stroke:#C5A880,color:#EAE4D7
    style B fill:#0C0C0B,stroke:#8A8479,color:#EAE4D7
    style C fill:#0C0C0B,stroke:#8A8479,color:#EAE4D7
    style D fill:#0C0C0B,stroke:#8A8479,color:#EAE4D7
    style E fill:#141413,stroke:#C5A880,color:#EAE4D7
    style F fill:#0C0C0B,stroke:#8A8479,color:#EAE4D7
