"""Unit tests for rock_paper_scissors.py."""

import unittest

from rock_paper_scissors import (
    Scoreboard,
    determine_winner,
    normalize_choice,
    play_round,
)


class TestRockPaperScissors(unittest.TestCase):
    def test_normalize_choice(self) -> None:
        self.assertEqual(normalize_choice("rock"), "rock")
        self.assertEqual(normalize_choice("  R "), "rock")
        self.assertEqual(normalize_choice("Paper"), "paper")
        self.assertEqual(normalize_choice("p"), "paper")
        self.assertEqual(normalize_choice("SCISSORS"), "scissors")
        self.assertEqual(normalize_choice("s"), "scissors")
        self.assertIsNone(normalize_choice("lizard"))
        self.assertIsNone(normalize_choice(""))

    def test_determine_winner_all_combinations(self) -> None:
        self.assertEqual(determine_winner("rock", "rock"), "tie")
        self.assertEqual(determine_winner("paper", "paper"), "tie")
        self.assertEqual(determine_winner("scissors", "scissors"), "tie")

        self.assertEqual(determine_winner("rock", "scissors"), "win")
        self.assertEqual(determine_winner("paper", "rock"), "win")
        self.assertEqual(determine_winner("scissors", "paper"), "win")

        self.assertEqual(determine_winner("rock", "paper"), "lose")
        self.assertEqual(determine_winner("paper", "scissors"), "lose")
        self.assertEqual(determine_winner("scissors", "rock"), "lose")

    def test_determine_winner_rejects_invalid_moves(self) -> None:
        with self.assertRaises(ValueError):
            determine_winner("spock", "rock")

    def test_scoreboard_tracking(self) -> None:
        board = Scoreboard()
        board.record("win")
        board.record("lose")
        board.record("tie")
        board.record("win")
        self.assertEqual(board.wins, 2)
        self.assertEqual(board.losses, 1)
        self.assertEqual(board.ties, 1)
        self.assertEqual(board.rounds, 4)
        self.assertIn("You: 2", board.summary())
        self.assertIn("Computer: 1", board.summary())
        self.assertIn("Ties: 1", board.summary())

    def test_play_round_with_deterministic_rng(self) -> None:
        computer_move, result = play_round("rock", rng=lambda _: "scissors")
        self.assertEqual(computer_move, "scissors")
        self.assertEqual(result, "win")


if __name__ == "__main__":
    unittest.main()
