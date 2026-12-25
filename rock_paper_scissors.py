#!/usr/bin/env python3
"""Interactive Rock, Paper, Scissors game for the command line."""

from __future__ import annotations

from dataclasses import dataclass
import random
from typing import Callable, Sequence

CHOICES: tuple[str, ...] = ("rock", "paper", "scissors")

ALIASES: dict[str, str] = {
    "r": "rock",
    "rock": "rock",
    "p": "paper",
    "paper": "paper",
    "s": "scissors",
    "scissors": "scissors",
}

WINNING_PAIRS: dict[str, str] = {
    "rock": "scissors",
    "paper": "rock",
    "scissors": "paper",
}


@dataclass
class Scoreboard:
    wins: int = 0
    losses: int = 0
    ties: int = 0

    @property
    def rounds(self) -> int:
        return self.wins + self.losses + self.ties

    def record(self, result: str) -> None:
        if result == "win":
            self.wins += 1
        elif result == "lose":
            self.losses += 1
        elif result == "tie":
            self.ties += 1
        else:
            raise ValueError(f"Unknown result: {result!r}")

    def summary(self) -> str:
        return (
            f"Score — You: {self.wins} | Computer: {self.losses} | "
            f"Ties: {self.ties} (Rounds: {self.rounds})"
        )


def normalize_choice(raw: str) -> str | None:
    """Normalize user input to 'rock', 'paper', or 'scissors', or None if invalid."""
    return ALIASES.get(raw.strip().lower())


def determine_winner(player: str, computer: str) -> str:
    """Return 'win', 'lose', or 'tie' from the player's perspective."""
    if player not in WINNING_PAIRS or computer not in WINNING_PAIRS:
        raise ValueError(f"Invalid move(s): player={player!r}, computer={computer!r}")
    if player == computer:
        return "tie"
    if WINNING_PAIRS[player] == computer:
        return "win"
    return "lose"


def choose_computer_move(rng: Callable[[Sequence[str]], str] = random.choice) -> str:
    """Select a move for the computer."""
    return rng(CHOICES)


def play_round(
    player_move: str,
    rng: Callable[[Sequence[str]], str] = random.choice,
) -> tuple[str, str]:
    """Play a single round and return (computer_move, result)."""
    computer_move = choose_computer_move(rng)
    result = determine_winner(player_move, computer_move)
    return computer_move, result


def play_game() -> None:
    """Run an interactive Rock, Paper, Scissors session in the terminal."""
    board = Scoreboard()
    print("=== Rock, Paper, Scissors ===")
    print("Type rock (r), paper (p), scissors (s), score, or quit (q).\n")

    while True:
        try:
            raw = input("Your move: ").strip().lower()
        except (EOFError, KeyboardInterrupt):
            print("\n")
            break

        if raw in {"q", "quit", "exit"}:
            break
        if raw == "score":
            print(board.summary() + "\n")
            continue

        player_move = normalize_choice(raw)
        if player_move is None:
            print("Invalid choice. Enter rock (r), paper (p), scissors (s), or quit (q).\n")
            continue

        computer_move, result = play_round(player_move)
        board.record(result)

        if result == "win":
            outcome_text = "You win!"
        elif result == "lose":
            outcome_text = "Computer wins!"
        else:
            outcome_text = "It's a tie!"

        print(f"You chose {player_move} | Computer chose {computer_move} -> {outcome_text}")
        print(board.summary() + "\n")

    print("Final " + board.summary())
    print("Thanks for playing!")


if __name__ == "__main__":
    play_game()
