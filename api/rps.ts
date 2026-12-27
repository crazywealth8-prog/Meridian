import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import {
  chooseRandomRpsMove,
  determineRpsWinner,
  normalizeRpsMove,
  type RpsMove,
  type RpsResult,
} from "./_lib/rpsCore.ts";
import type { HttpLikeRequest, HttpLikeResponse } from "./_lib/syncCore.ts";

const execFileAsync = promisify(execFile);

const PYTHON_BRIDGE_SNIPPET = [
  "import json, sys",
  "import rock_paper_scissors as rps",
  "move = rps.normalize_choice(sys.argv[1])",
  "if move is None:",
  "    raise SystemExit('invalid move')",
  "computer_move, result = rps.play_round(move)",
  "print(json.dumps({'playerMove': move, 'computerMove': computer_move, 'result': result}))",
].join("\n");

async function runPythonRound(
  playerMove: RpsMove
): Promise<{ playerMove: RpsMove; computerMove: RpsMove; result: RpsResult; engine: "python3" | "local" }> {
  try {
    const { stdout } = await execFileAsync(
      "python3",
      ["-c", PYTHON_BRIDGE_SNIPPET, playerMove],
      {
        cwd: process.cwd(),
        timeout: 4000,
        maxBuffer: 64 * 1024,
      }
    );
    const parsed = JSON.parse(stdout.trim()) as {
      playerMove?: unknown;
      computerMove?: unknown;
      result?: unknown;
    };
    const normalizedPlayer = normalizeRpsMove(parsed.playerMove);
    const normalizedComputer = normalizeRpsMove(parsed.computerMove);
    const result = parsed.result;

    if (
      normalizedPlayer &&
      normalizedComputer &&
      (result === "win" || result === "lose" || result === "tie")
    ) {
      return {
        playerMove: normalizedPlayer,
        computerMove: normalizedComputer,
        result,
        engine: "python3",
      };
    }
  } catch {
    // Fallback if python3 is unavailable in serverless/static deployment
  }

  const computerMove = chooseRandomRpsMove();
  return {
    playerMove,
    computerMove,
    result: determineRpsWinner(playerMove, computerMove),
    engine: "local",
  };
}

export default async function handler(
  req: HttpLikeRequest,
  res: HttpLikeResponse
): Promise<void> {
  const method = (req.method || "GET").toUpperCase();

  if (method === "GET") {
    const scriptPath = path.resolve(process.cwd(), "rock_paper_scissors.py");
    try {
      const source = fs.readFileSync(scriptPath, "utf8");
      res.status(200).json({
        filename: "rock_paper_scissors.py",
        source,
      });
    } catch {
      res.status(404).json({ error: "Python source file not found." });
    }
    return;
  }

  if (method !== "POST") {
    res.status(405).json({ error: "Method not allowed." });
    return;
  }

  const body =
    typeof req.body === "string"
      ? (() => {
          try {
            return JSON.parse(req.body) as Record<string, unknown>;
          } catch {
            return {};
          }
        })()
      : (req.body as Record<string, unknown> | undefined) || {};

  const move = normalizeRpsMove(body.move);
  if (!move) {
    res.status(400).json({
      error: "Invalid move. Provide rock, paper, or scissors.",
    });
    return;
  }

  const outcome = await runPythonRound(move);
  res.status(200).json(outcome);
}
