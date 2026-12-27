export type RpsMove = "rock" | "paper" | "scissors";
export type RpsResult = "win" | "lose" | "tie";
export type RpsMode = "endless" | "bo5";

export interface RpsRoundRecord {
  round: number;
  playerMove: RpsMove;
  computerMove: RpsMove;
  result: RpsResult;
  engine: "python3" | "local";
  playedAt: string;
}

export interface RpsGameState {
  mode: RpsMode;
  wins: number;
  losses: number;
  ties: number;
  streak: number;
  bestStreak: number;
  matchWinner: "player" | "computer" | null;
  lastRound: RpsRoundRecord | null;
  history: RpsRoundRecord[];
}

export const RPS_CHOICES: readonly RpsMove[] = ["rock", "paper", "scissors"];

const ALIASES: Record<string, RpsMove> = {
  r: "rock",
  rock: "rock",
  p: "paper",
  paper: "paper",
  s: "scissors",
  scissors: "scissors",
};

const WINNING_PAIRS: Record<RpsMove, RpsMove> = {
  rock: "scissors",
  paper: "rock",
  scissors: "paper",
};

const MAX_HISTORY = 20;
const BO5_TARGET_WINS = 3;

export function normalizeRpsMove(raw: unknown): RpsMove | null {
  if (typeof raw !== "string") return null;
  return ALIASES[raw.trim().toLowerCase()] ?? null;
}

export function determineRpsWinner(player: RpsMove, computer: RpsMove): RpsResult {
  if (player === computer) return "tie";
  return WINNING_PAIRS[player] === computer ? "win" : "lose";
}

export function chooseRandomRpsMove(rng: () => number = Math.random): RpsMove {
  const rawIndex = Math.floor(rng() * RPS_CHOICES.length);
  const clamped = Math.max(0, Math.min(RPS_CHOICES.length - 1, rawIndex));
  return RPS_CHOICES[clamped];
}

export function formatMoveLabel(move: RpsMove): string {
  return move.charAt(0).toUpperCase() + move.slice(1);
}

export function describeRpsMatchup(
  player: RpsMove,
  computer: RpsMove,
  result: RpsResult
): string {
  if (result === "tie") {
    return `Both chose ${formatMoveLabel(player)} — Tie round`;
  }
  const winner = result === "win" ? player : computer;
  const loser = result === "win" ? computer : player;
  const verb =
    winner === "rock" ? "crushes" : winner === "paper" ? "covers" : "cuts";
  return `${formatMoveLabel(winner)} ${verb} ${formatMoveLabel(loser)}`;
}

export function createInitialRpsState(mode: RpsMode = "endless"): RpsGameState {
  return {
    mode,
    wins: 0,
    losses: 0,
    ties: 0,
    streak: 0,
    bestStreak: 0,
    matchWinner: null,
    lastRound: null,
    history: [],
  };
}

export function checkMatchWinner(
  mode: RpsMode,
  wins: number,
  losses: number
): "player" | "computer" | null {
  if (mode !== "bo5") return null;
  if (wins >= BO5_TARGET_WINS) return "player";
  if (losses >= BO5_TARGET_WINS) return "computer";
  return null;
}

export function applyRpsRound(
  state: RpsGameState,
  playerMove: RpsMove,
  computerMove: RpsMove,
  engine: "python3" | "local" = "python3",
  playedAt: string = new Date().toISOString()
): RpsGameState {
  const result = determineRpsWinner(playerMove, computerMove);
  const wins = state.wins + (result === "win" ? 1 : 0);
  const losses = state.losses + (result === "lose" ? 1 : 0);
  const ties = state.ties + (result === "tie" ? 1 : 0);
  const streak = result === "win" ? state.streak + 1 : result === "lose" ? 0 : state.streak;
  const bestStreak = Math.max(state.bestStreak, streak);
  const totalRounds = wins + losses + ties;

  const record: RpsRoundRecord = {
    round: totalRounds,
    playerMove,
    computerMove,
    result,
    engine,
    playedAt,
  };

  const matchWinner = checkMatchWinner(state.mode, wins, losses);
  const history = [record, ...state.history].slice(0, MAX_HISTORY);

  return {
    ...state,
    wins,
    losses,
    ties,
    streak,
    bestStreak,
    matchWinner,
    lastRound: record,
    history,
  };
}

export function parseSavedRpsState(raw: string | null): RpsGameState {
  if (!raw) return createInitialRpsState();
  try {
    const parsed = JSON.parse(raw) as Partial<RpsGameState> | null;
    if (!parsed || typeof parsed !== "object") return createInitialRpsState();
    const mode: RpsMode = parsed.mode === "bo5" ? "bo5" : "endless";
    const wins = typeof parsed.wins === "number" && parsed.wins >= 0 ? Math.floor(parsed.wins) : 0;
    const losses = typeof parsed.losses === "number" && parsed.losses >= 0 ? Math.floor(parsed.losses) : 0;
    const ties = typeof parsed.ties === "number" && parsed.ties >= 0 ? Math.floor(parsed.ties) : 0;
    const streak = typeof parsed.streak === "number" && parsed.streak >= 0 ? Math.floor(parsed.streak) : 0;
    const bestStreak = typeof parsed.bestStreak === "number" && parsed.bestStreak >= streak
      ? Math.floor(parsed.bestStreak)
      : streak;

    const history: RpsRoundRecord[] = Array.isArray(parsed.history)
      ? parsed.history
          .filter((item): item is RpsRoundRecord => {
            if (!item || typeof item !== "object") return false;
            return (
              normalizeRpsMove(item.playerMove) !== null &&
              normalizeRpsMove(item.computerMove) !== null &&
              (item.result === "win" || item.result === "lose" || item.result === "tie")
            );
          })
          .slice(0, MAX_HISTORY)
      : [];

    return {
      mode,
      wins,
      losses,
      ties,
      streak,
      bestStreak,
      matchWinner: checkMatchWinner(mode, wins, losses),
      lastRound: history[0] ?? null,
      history,
    };
  } catch {
    return createInitialRpsState();
  }
}
