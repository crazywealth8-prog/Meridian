import test from "node:test";
import assert from "node:assert/strict";
import {
  applyRpsRound,
  createInitialRpsState,
  describeRpsMatchup,
  determineRpsWinner,
  normalizeRpsMove,
  parseSavedRpsState,
} from "./rpsCore";

test("normalizeRpsMove accepts full names, single-letter aliases, and rejects invalid inputs", () => {
  assert.equal(normalizeRpsMove("rock"), "rock");
  assert.equal(normalizeRpsMove(" R "), "rock");
  assert.equal(normalizeRpsMove("Paper"), "paper");
  assert.equal(normalizeRpsMove("p"), "paper");
  assert.equal(normalizeRpsMove("SCISSORS"), "scissors");
  assert.equal(normalizeRpsMove("s"), "scissors");
  assert.equal(normalizeRpsMove("lizard"), null);
  assert.equal(normalizeRpsMove(""), null);
  assert.equal(normalizeRpsMove(null), null);
});

test("determineRpsWinner evaluates all nine move combinations accurately", () => {
  assert.equal(determineRpsWinner("rock", "rock"), "tie");
  assert.equal(determineRpsWinner("paper", "paper"), "tie");
  assert.equal(determineRpsWinner("scissors", "scissors"), "tie");

  assert.equal(determineRpsWinner("rock", "scissors"), "win");
  assert.equal(determineRpsWinner("paper", "rock"), "win");
  assert.equal(determineRpsWinner("scissors", "paper"), "win");

  assert.equal(determineRpsWinner("rock", "paper"), "lose");
  assert.equal(determineRpsWinner("paper", "scissors"), "lose");
  assert.equal(determineRpsWinner("scissors", "rock"), "lose");
});

test("applyRpsRound updates scoreboard, win streak, and Best-of-5 match winner", () => {
  let state = createInitialRpsState("bo5");
  state = applyRpsRound(state, "rock", "scissors", "python3", "2026-12-27T12:00:00Z");
  assert.equal(state.wins, 1);
  assert.equal(state.streak, 1);
  assert.equal(state.bestStreak, 1);
  assert.equal(state.matchWinner, null);

  state = applyRpsRound(state, "paper", "paper", "python3", "2026-12-27T12:00:05Z");
  assert.equal(state.ties, 1);
  assert.equal(state.streak, 1);

  state = applyRpsRound(state, "paper", "rock", "python3", "2026-12-27T12:00:10Z");
  state = applyRpsRound(state, "scissors", "paper", "python3", "2026-12-27T12:00:15Z");
  assert.equal(state.wins, 3);
  assert.equal(state.streak, 3);
  assert.equal(state.bestStreak, 3);
  assert.equal(state.matchWinner, "player");
  assert.equal(state.history.length, 4);
  assert.equal(state.lastRound?.round, 4);
});

test("describeRpsMatchup returns readable text outcomes", () => {
  assert.equal(describeRpsMatchup("rock", "scissors", "win"), "Rock crushes Scissors");
  assert.equal(describeRpsMatchup("rock", "paper", "lose"), "Paper covers Rock");
  assert.equal(describeRpsMatchup("scissors", "scissors", "tie"), "Both chose Scissors — Tie round");
});

test("parseSavedRpsState safely recovers from corrupted storage", () => {
  const recovered = parseSavedRpsState("{bad-json");
  assert.deepEqual(recovered, createInitialRpsState("endless"));

  const valid = parseSavedRpsState(
    JSON.stringify({
      mode: "bo5",
      wins: 2,
      losses: 1,
      ties: 1,
      streak: 2,
      bestStreak: 2,
      history: [
        {
          round: 4,
          playerMove: "rock",
          computerMove: "scissors",
          result: "win",
          engine: "python3",
          playedAt: "2026-12-27T12:00:00Z",
        },
      ],
    })
  );
  assert.equal(valid.mode, "bo5");
  assert.equal(valid.wins, 2);
  assert.equal(valid.history.length, 1);
});
