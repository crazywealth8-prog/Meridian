import {
  applyRpsRound,
  chooseRandomRpsMove,
  createInitialRpsState,
  describeRpsMatchup,
  formatMoveLabel,
  normalizeRpsMove,
  parseSavedRpsState,
  type RpsGameState,
  type RpsMode,
  type RpsMove,
  type RpsResult,
} from "../api/_lib/rpsCore";

const STORAGE_KEY = "meridian_rps_state_v1";

let gameState: RpsGameState = createInitialRpsState("endless");
let roundPending = false;
let sourceLoaded = false;
let audioCtx: AudioContext | null = null;

function createMoveSvg(move: RpsMove | null): SVGSVGElement {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 48 48");
  svg.setAttribute("class", "rps-move-svg");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2.2");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");

  const add = (tag: string, attrs: Record<string, string>) => {
    const el = document.createElementNS(ns, tag);
    Object.entries(attrs).forEach(([k, v]) => el.setAttribute(k, v));
    svg.appendChild(el);
  };

  if (move === "rock") {
    // Solid geometric mineral / fist emblem
    add("polygon", { points: "14,10 34,10 41,20 36,37 12,37 7,21" });
    add("polyline", { points: "14,10 19,22 31,22 34,10" });
    add("line", { x1: "19", y1: "22", x2: "12", y2: "37" });
    add("line", { x1: "31", y1: "22", x2: "36", y2: "37" });
  } else if (move === "paper") {
    // Crisp folded sheet emblem
    add("path", { d: "M12 8h18l8 8v24a2 2 0 0 1-2 2H12a2 2 0 0 1-2-2V10a2 2 0 0 1 2-2z" });
    add("polyline", { points: "30,8 30,16 38,16" });
    add("line", { x1: "16", y1: "23", x2: "32", y2: "23" });
    add("line", { x1: "16", y1: "29", x2: "32", y2: "29" });
    add("line", { x1: "16", y1: "35", x2: "25", y2: "35" });
  } else if (move === "scissors") {
    // Precision shears emblem
    add("circle", { cx: "14", cy: "35", r: "5" });
    add("circle", { cx: "34", cy: "35", r: "5" });
    add("line", { x1: "17.5", y1: "31.5", x2: "36", y2: "10" });
    add("line", { x1: "30.5", y1: "31.5", x2: "12", y2: "10" });
    add("circle", { cx: "24", cy: "24", r: "1.6" });
  } else {
    // Neutral ready target
    add("rect", { x: "11", y: "11", width: "26", height: "26", rx: "4" });
    add("line", { x1: "19", y1: "24", x2: "29", y2: "24" });
    add("line", { x1: "24", y1: "19", x2: "24", y2: "29" });
  }

  return svg;
}

function playFeedbackTone(result: RpsResult): void {
  try {
    const AudioContextCtor = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextCtor) return;
    if (!audioCtx) audioCtx = new AudioContextCtor();
    if (audioCtx.state === "suspended") {
      void audioCtx.resume();
    }

    const now = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = "triangle";

    if (result === "win") {
      osc.frequency.setValueAtTime(523.25, now);
      osc.frequency.exponentialRampToValueAtTime(783.99, now + 0.12);
    } else if (result === "lose") {
      osc.frequency.setValueAtTime(329.63, now);
      osc.frequency.exponentialRampToValueAtTime(220, now + 0.14);
    } else {
      osc.frequency.setValueAtTime(440, now);
    }

    gain.gain.setValueAtTime(0.06, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);

    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start(now);
    osc.stop(now + 0.17);
  } catch {
    // Audio optional
  }
}

function saveState(): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(gameState));
  } catch {
    // Ignore storage quota issues
  }
}

function setText(id: string, value: string): void {
  const el = document.getElementById(id);
  if (el) el.textContent = value;
}

function renderGame(): void {
  setText("rps-score-wins", String(gameState.wins));
  setText("rps-score-losses", String(gameState.losses));
  setText("rps-score-ties", String(gameState.ties));
  setText("rps-score-streak", String(gameState.streak));

  const totalRounds = gameState.wins + gameState.losses + gameState.ties;
  const engineLabel =
    gameState.lastRound?.engine === "python3"
      ? "Python 3 engine active"
      : "rock_paper_scissors.py";
  setText(
    "rps-meta-line",
    `Rounds: ${totalRounds} · Best Streak: ${gameState.bestStreak} · ${engineLabel}`
  );

  // Mode segmented buttons
  document.querySelectorAll<HTMLButtonElement>("[data-rps-mode]").forEach((btn) => {
    const active = btn.dataset.rpsMode === gameState.mode;
    btn.classList.toggle("active", active);
    btn.setAttribute("aria-pressed", active ? "true" : "false");
  });

  // Duel slots
  const playerIconSlot = document.getElementById("rps-player-icon");
  const cpuIconSlot = document.getElementById("rps-cpu-icon");
  const playerMove = gameState.lastRound?.playerMove ?? null;
  const cpuMove = gameState.lastRound?.computerMove ?? null;

  if (playerIconSlot) {
    playerIconSlot.replaceChildren(createMoveSvg(playerMove));
  }
  if (cpuIconSlot) {
    cpuIconSlot.replaceChildren(createMoveSvg(cpuMove));
  }

  setText("rps-player-move-label", playerMove ? formatMoveLabel(playerMove) : "Waiting");
  setText("rps-cpu-move-label", cpuMove ? formatMoveLabel(cpuMove) : "Waiting");

  // Outcome banner
  const banner = document.getElementById("rps-outcome-banner");
  const headlineEl = document.getElementById("rps-outcome-title");
  const detailEl = document.getElementById("rps-outcome-detail");
  const playAgainBtn = document.getElementById("rps-play-again-btn") as HTMLButtonElement | null;

  if (banner) {
    banner.dataset.outcome = gameState.lastRound?.result ?? "idle";
  }

  if (gameState.matchWinner) {
    const wonMatch = gameState.matchWinner === "player";
    if (headlineEl) {
      headlineEl.textContent = wonMatch ? "Match Victory — Best of 5" : "Computer Wins Match";
    }
    if (detailEl && gameState.lastRound) {
      detailEl.textContent = `${describeRpsMatchup(
        gameState.lastRound.playerMove,
        gameState.lastRound.computerMove,
        gameState.lastRound.result
      )} · Final ${gameState.wins}–${gameState.losses}`;
    }
    if (playAgainBtn) {
      playAgainBtn.hidden = false;
      playAgainBtn.style.display = "inline-flex";
    }
  } else if (gameState.lastRound) {
    const { playerMove: pm, computerMove: cm, result } = gameState.lastRound;
    if (headlineEl) {
      headlineEl.textContent =
        result === "win" ? "You Win" : result === "lose" ? "Computer Wins" : "Tie Round";
    }
    if (detailEl) {
      detailEl.textContent = describeRpsMatchup(pm, cm, result);
    }
    if (playAgainBtn) {
      playAgainBtn.hidden = true;
      playAgainBtn.style.display = "none";
    }
  } else {
    if (headlineEl) headlineEl.textContent = "Ready to Play";
    if (detailEl) {
      detailEl.textContent =
        gameState.mode === "bo5"
          ? "First to 3 wins takes the match. Choose Rock, Paper, or Scissors (keys R, P, S)."
          : "Choose Rock, Paper, or Scissors below — or press R, P, S on your keyboard.";
    }
    if (playAgainBtn) {
      playAgainBtn.hidden = true;
      playAgainBtn.style.display = "none";
    }
  }

  // Choice buttons disabled when match ended or request pending
  const locked = roundPending || gameState.matchWinner !== null;
  document.querySelectorAll<HTMLButtonElement>("[data-rps-move]").forEach((btn) => {
    btn.disabled = locked;
    btn.classList.toggle("selected", btn.dataset.rpsMove === playerMove);
  });

  // Round history list
  const historyList = document.getElementById("rps-history-list");
  if (historyList) {
    historyList.replaceChildren();
    if (gameState.history.length === 0) {
      const empty = document.createElement("div");
      empty.className = "rps-history-empty";
      empty.textContent = "No rounds played yet. Pick your opening move.";
      historyList.appendChild(empty);
    } else {
      const frag = document.createDocumentFragment();
      gameState.history.forEach((entry) => {
        const row = document.createElement("div");
        row.className = "rps-history-row";
        row.dataset.result = entry.result;

        const roundNum = document.createElement("span");
        roundNum.className = "rps-history-round";
        roundNum.textContent = `#${String(entry.round).padStart(2, "0")}`;

        const matchup = document.createElement("span");
        matchup.className = "rps-history-matchup";
        matchup.textContent = `${formatMoveLabel(entry.playerMove)} vs ${formatMoveLabel(entry.computerMove)}`;

        const verdict = document.createElement("span");
        verdict.className = "rps-history-verdict";
        verdict.textContent =
          entry.result === "win" ? "WIN" : entry.result === "lose" ? "LOSS" : "TIE";

        row.append(roundNum, matchup, verdict);
        frag.appendChild(row);
      });
      historyList.appendChild(frag);
    }
  }
}

async function handlePlayMove(move: RpsMove): Promise<void> {
  if (roundPending || gameState.matchWinner !== null) return;
  roundPending = true;
  renderGame();

  let computerMove: RpsMove | null = null;
  let engine: "python3" | "local" = "local";

  try {
    const response = await fetch("/api/rps", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ move }),
    });
    if (response.ok) {
      const payload = (await response.json()) as {
        computerMove?: unknown;
        engine?: unknown;
      };
      const normalized = normalizeRpsMove(payload.computerMove);
      if (normalized) {
        computerMove = normalized;
        engine = payload.engine === "python3" ? "python3" : "local";
      }
    }
  } catch {
    // Fallback to identical client-side logic
  }

  if (!computerMove) {
    computerMove = chooseRandomRpsMove();
    engine = "local";
  }

  gameState = applyRpsRound(gameState, move, computerMove, engine);
  roundPending = false;
  saveState();
  renderGame();

  if (gameState.lastRound) {
    playFeedbackTone(gameState.lastRound.result);
  }
}

function handleModeChange(mode: RpsMode): void {
  if (gameState.mode === mode) return;
  gameState = createInitialRpsState(mode);
  saveState();
  renderGame();
}

function handleReset(): void {
  gameState = createInitialRpsState(gameState.mode);
  saveState();
  renderGame();
}

async function togglePythonSource(): Promise<void> {
  const panel = document.getElementById("rps-source-panel");
  const codeEl = document.getElementById("rps-source-code");
  const toggleBtn = document.getElementById("rps-toggle-source-btn");
  if (!panel || !codeEl || !toggleBtn) return;

  const willOpen = panel.hidden;
  panel.hidden = !willOpen;
  toggleBtn.textContent = willOpen ? "Hide Python Source" : "View Python Source";
  toggleBtn.setAttribute("aria-expanded", willOpen ? "true" : "false");

  if (willOpen && !sourceLoaded) {
    codeEl.textContent = "Loading rock_paper_scissors.py…";
    try {
      const response = await fetch("/api/rps", { headers: { Accept: "application/json" } });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = (await response.json()) as { source?: string };
      codeEl.textContent = data.source || "# rock_paper_scissors.py unavailable";
      sourceLoaded = true;
    } catch {
      codeEl.textContent = "# Run locally with: python3 rock_paper_scissors.py";
    }
  }
}

function initRpsBridge(): void {
  const section = document.getElementById("view-rps");
  if (!section || section.dataset.rpsBound === "1") return;
  section.dataset.rpsBound = "1";

  try {
    gameState = parseSavedRpsState(window.localStorage.getItem(STORAGE_KEY));
  } catch {
    gameState = createInitialRpsState("endless");
  }

  // Mount static geometric icons inside choice buttons
  document.querySelectorAll<HTMLButtonElement>("[data-rps-move]").forEach((btn) => {
    const move = normalizeRpsMove(btn.dataset.rpsMove);
    const iconSlot = btn.querySelector<HTMLElement>(".rps-choice-icon");
    if (move && iconSlot) {
      iconSlot.replaceChildren(createMoveSvg(move));
    }
    btn.addEventListener("click", () => {
      if (move) void handlePlayMove(move);
    });
  });

  document.querySelectorAll<HTMLButtonElement>("[data-rps-mode]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const mode: RpsMode = btn.dataset.rpsMode === "bo5" ? "bo5" : "endless";
      handleModeChange(mode);
    });
  });

  document.getElementById("rps-reset-btn")?.addEventListener("click", handleReset);
  document.getElementById("rps-play-again-btn")?.addEventListener("click", handleReset);
  document.getElementById("rps-toggle-source-btn")?.addEventListener("click", () => {
    void togglePythonSource();
  });

  // Keyboard R / P / S support when viewing Rock, Paper, Scissors
  document.addEventListener("keydown", (event) => {
    const activeSection = document.getElementById("view-rps");
    if (!activeSection || !activeSection.classList.contains("active")) return;
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const target = event.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === "INPUT" ||
        target.tagName === "TEXTAREA" ||
        target.tagName === "SELECT" ||
        target.isContentEditable)
    ) {
      return;
    }

    const key = event.key.toLowerCase();
    if (key === "r" || key === "p" || key === "s") {
      const move = normalizeRpsMove(key);
      if (move) {
        event.preventDefault();
        void handlePlayMove(move);
      }
    }
  });

  renderGame();
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initRpsBridge, { once: true });
} else {
  initRpsBridge();
}
