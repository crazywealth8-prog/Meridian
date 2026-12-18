<div align="center">

<br />

# M E R I D I A N

### *A Personal Daily Command Center.*

*Quiet software for deliberate days — built with 1px hairline discipline, procedural acoustics, local-first speed, and dual-engine editorial intelligence.*

<br />

[![Live Deployment](https://img.shields.io/badge/LIVE_PREVIEW-meridian--8fjc.vercel.app-141414?style=for-the-badge&labelColor=C8B89A&color=141414)](https://meridian-8fjc.vercel.app/)
[![Architecture](https://img.shields.io/badge/ARCHITECTURE-LOCAL--FIRST-141414?style=for-the-badge&labelColor=262626)](https://meridian-8fjc.vercel.app/)
[![AI Engine](https://img.shields.io/badge/INTELLIGENCE-GEMINI_%2B_GROQ-141414?style=for-the-badge&labelColor=262626)](https://meridian-8fjc.vercel.app/)
[![Audio](https://img.shields.io/badge/AUDIO-WEB_AUDIO_API-141414?style=for-the-badge&labelColor=262626)](https://meridian-8fjc.vercel.app/)

<br />

[Explore Live App](https://meridian-8fjc.vercel.app/) · [The Seven Modules](#the-seven-modules) · [Dual-Engine AI](#dual-engine-editorial-intelligence) · [Architecture](#local-first-architecture--cloud-sync) · [Quick Start](#local-development)

<br />

<!-- Replace with a high-res split or hero screenshot of Obsidian Dark & Parchment themes -->
<img src="./docs/meridian-hero.png" alt="Meridian — Personal Daily Command Center" width="100%" />

<sub><em>Shown in Obsidian Dark &amp; Warm Parchment — designed on a Major Third (1.25) typographic scale.</em></sub>

</div>

---

## Philosophy

Most productivity tools demand more attention than the work itself. **Meridian** takes the opposite stance: one cohesive editorial workspace that replaces scattered timers, habit trackers, snippet managers, expense sheets, cognitive drills, and personal media lists—without notifications, feeds, or bloat.

- **Instant by Default** — Your browser acts as an immediate offline cache with full JSON portability.
- **Zero External Audio Assets** — Ambient soundscapes are synthesized mathematically in real time via the Web Audio API.
- **Keyboard-Native** — Jump to tools, launch workspaces, or summon fast AI commands without lifting your hands.
- **Three Curated Surfaces** — Switch fluidly between **Obsidian Dark**, **Parchment** (tuned for daylight legibility), and **Celebration Gala**.

---

## The Seven Modules

| № | Module | Purpose | Key Capabilities |
| :-: | :--- | :--- | :--- |
| **01** | **Command** | Daily orientation & rapid capture | Live editorial clock, **Top Three Priorities**, auto-saved **Instant Scratchpad** with word count, and 8 customizable **Quick Launch** slots (`Keys 1–8`). |
| **02** | **Focus Atelier** | Deep work & acoustic immersion | Structured chronometer (`25m` / `50m` / `15m` / `5m`), tagged session logging (*Study, Deep Work, Reading, Writing*), **Atelier Quick Reference** pinboard, and procedural soundscapes. |
| **03** | **Rituals** | Cadence & long-term consistency | Dedicated **Morning** and **Evening** ritual checklists, active streak counters, and an interactive **90-Day Consistency Heatmap**. |
| **04** | **Local Vault** | Personal archive & instruments | Searchable snippet vault (`SQL`, `CSS`, `Commands`, `Process`) alongside zero-upload precision tools: an exact **Scientific Calculator** (`DEG`) and multi-domain **Unit Converter**. |
| **05** | **Ledger & Journal** | Frictionless daily record | Two-field **Micro-Expense Logger** with 7-day categorical breakdowns, paired with a distilled **One-Line Journal** (220-character cap) and chronological archive. |
| **06** | **Mind Gym** | Tactile cognitive training | Four progressive drills with personal records and acoustic feedback: **Spatial Matrix** (`3×3` → `5×5`), **Number Sequence**, **Mental Arithmetic**, and **Schulte Table** (`4×4` & `5×5`). |
| **07** | **Curations** | Personal taste & itineraries | **Cinema & Theaters** (watchlists, 1–5 ratings, screening schedules), **Music Lists** (YouTube, Spotify & SoundCloud links with automatic artwork extraction), and **Hotel & Travel Plans** with checklists. |

---

## Standout Engineering

### 1. Procedural Web Audio Soundscape
No MP3 loops. No streaming bandwidth. No licensing limits.  
Inside **Focus Atelier**, every acoustic layer is synthesized directly in the browser using native Web Audio nodes:
- **Soft Rain** — Filtered rainfall cadence with organic dispersion
- **Warm Brown Noise** — Low-pass Brownian spectrum tuned for cognitive masking
- **Deep Wind** — Slow LFO resonant drift across architectural timber
- **One-Click Acoustic Presets** — `Monsoon Study` · `Deep Warmth` · `Alpine Draft` · `Silence`

### 2. Dual-Engine Editorial Intelligence
Meridian pairs two distinct AI engines so speed and depth never compromise each other:

| Mode | Engine | Trigger | What It Does |
| :--- | :--- | :--- | :--- |
| **Deep Editorial Mode** | **Google Gemini** | AI Concierge Panel | Synthesizes a 3-line **Executive Daily Briefing** from your priorities, focus logs, rituals, and journal; refines messy scratchpad notes into crisp bullets with one-click apply. |
| **Fast Command Mode** | **Groq** | `Ctrl + K` → `>` | Ultra-low-latency command execution and instant queries directly from the command palette. |

Both engines support **Workspace Context Injection** and **Custom Knowledge & AI Training**—allowing you to store personal rules, facts, and tone preferences synced directly with your workspace.

### 3. Local-First Architecture & Cloud Sync
Meridian treats your device as the primary source of truth:
1. **Zero-Latency Local State** — Every edit, focus minute, and journal line persists immediately in browser storage.
2. **Complete JSON Portability** — Export or restore your entire workspace (tasks, scratchpad, shortcuts, focus logs, rituals, heatmaps, snippets, expenses, curations, and themes) as a single clean JSON archive.
3. **Passcode-Gated Cloud Sync** — Unlock with a Meridian passcode to activate **Neon Serverless Postgres** synchronization with automatic **2-second debounced syncing**, plus manual **Pull Latest** and **Push Now** controls.

---

## Keyboard Command Map

| Shortcut | Action |
| :--- | :--- |
| `Ctrl + K` | Open Command Palette |
| `>` *(inside palette)* | Switch to **Groq Fast AI Command** |
| `1` – `8` | Trigger Quick Launch shortcuts from Home |
| `↑` / `↓` & `Enter` | Navigate and execute palette actions |
| `Esc` | Dismiss active modal, drawer, or palette |

---

## Tech Stack

| Layer | Technology |
| :--- | :--- |
| **Frontend** | React, TypeScript, Vite |
| **Styling & Design System** | Tailwind CSS, Custom CSS Tokens (Obsidian Dark / Parchment / Celebration Gala) |
| **Audio Synthesis** | Native Web Audio API (Procedural Noise & LFO Filters) |
| **AI Intelligence** | Google Gemini API (Deep Synthesis) + Groq API (Fast Commands) |
| **Persistence & Sync** | Local-First Browser Storage + JSON Portability + Neon Serverless Postgres |
| **Deployment** | Vercel Serverless Functions & Edge Delivery |

---

## Local Development

### Prerequisites
- **Node.js** `18+`
- API keys for **Google Gemini** and **Groq** (optional if running offline-only)
- A **Neon Postgres** connection string (optional for cloud sync)

### Setup

```bash
# 1. Clone the repository
git clone [https://github.com/YOUR_USERNAME/meridian.git](https://github.com/YOUR_USERNAME/meridian.git)
cd meridian

# 2. Install dependencies
npm install

# 3. Configure environment variables
cp .env.example .env.local

# 4. Launch the development server
npm run dev
```

### Environment Variables

```env
# Dual-Engine AI Concierge
GEMINI_API_KEY=your_gemini_api_key
GROQ_API_KEY=your_groq_api_key

# Optional: Passcode-Gated Cloud Sync (Neon Serverless Postgres)
DATABASE_URL=postgresql://user:password@ep-your-neon-host.neon.tech/neondb?sslmode=require
MERIDIAN_PASSCODE=your_private_passcode
```

### Production Build & Deploy

```bash
npm run build
```

Deploy directly to **Vercel**—set the environment variables above in your Vercel Project Settings so `/api` routes for the AI Concierge and Neon Cloud Sync run securely server-side.

---

## Visual Showcase Checklist

Before publishing this `README.md`, add a crisp `1600×900` capture at `docs/meridian-hero.png` (ideally a diagonal split or side-by-side frame showing **Obsidian Dark** on the left and **Parchment** on the right) to anchor the top of the page.

---

<div align="center">

<br />

**M E R I D I A N**  
*Designed with restraint. Built for daily clarity.*

[meridian-8fjc.vercel.app](https://meridian-8fjc.vercel.app/)

</div>
