
import math
import unittest

from context_manager import select_recent_context


TOKEN_COSTS = {
    "T1 user": 120,
    "T1 assistant": 130,
    "T2 user": 90,
    "T2 assistant": 100,
    "T3 user": 110,
    "T3 assistant": 120,
    "T4 user": 70,
    "T4 assistant": 90,
    "Current question": 70,
}


def fake_token_counter(messages: list[dict]) -> int:
    """Deterministic test counter, not a real tokenizer."""

    return sum(
        TOKEN_COSTS[message["content"]]
        for message in messages
    )


def create_sample_history():

    return [
        {"role": "user", "content": "T1 user"},
        {"role": "assistant", "content": "T1 assistant"},
        {"role": "user", "content": "T2 user"},
        {"role": "assistant", "content": "T2 assistant"},
        {"role": "user", "content": "T3 user"},
        {"role": "assistant", "content": "T3 assistant"},
        {"role": "user", "content": "T4 user"},
        {"role": "assistant", "content": "T4 assistant"},
    ]


class TestContextWindow(unittest.TestCase):

    def setUp(self):
        self.history = create_sample_history()

        self.current_message = {
            "role": "user",
            "content": "Current question",
        }

    def test_full_history_when_it_fits(self):

        result = select_recent_context(
            self.history,
            self.current_message,
            1000,
            fake_token_counter,
        )

        self.assertEqual(len(result), 9)

        self.assertLessEqual(
            fake_token_counter(result),
            1000,
        )

    def test_excludes_oldest_turn_when_budget_exceeded(self):

        result = select_recent_context(
            self.history,
            self.current_message,
            670,
            fake_token_counter,
        )

        contents = [message["content"] for message in result]

        expected = [
            "T2 user",
            "T2 assistant",
            "T3 user",
            "T3 assistant",
            "T4 user",
            "T4 assistant",
            "Current question",
        ]

        self.assertEqual(contents, expected)

    def test_entire_selected_context_fits_budget(self):

        result = select_recent_context(
            self.history,
            self.current_message,
            670,
            fake_token_counter,
        )

        self.assertEqual(fake_token_counter(result), 650)

        self.assertLessEqual(
            fake_token_counter(result),
            670,
        )

    def test_current_message_is_preserved(self):

        result = select_recent_context(
            self.history,
            self.current_message,
            100,
            fake_token_counter,
        )

        self.assertEqual(result[-1], self.current_message)

    def test_rejects_oversized_current_message(self):

        with self.assertRaises(ValueError):
            select_recent_context(
                self.history,
                self.current_message,
                50,
                fake_token_counter,
            )

    def test_does_not_skip_an_oversized_recent_turn(self):

        result = select_recent_context(
            self.history,
            self.current_message,
            200,
            fake_token_counter,
        )

        self.assertEqual(result, [self.current_message])

    def test_preserves_chronological_order(self):

        result = select_recent_context(
            self.history,
            self.current_message,
            670,
            fake_token_counter,
        )

        roles = [message["role"] for message in result]

        expected_roles = [
            "user",
            "assistant",
            "user",
            "assistant",
            "user",
            "assistant",
            "user",
        ]

        self.assertEqual(roles, expected_roles)

    def test_uses_bounded_token_counter_calls(self):

        calls = 0

        def counting_counter(messages):
            nonlocal calls
            calls += 1
            return fake_token_counter(messages)

        select_recent_context(
            self.history,
            self.current_message,
            670,
            counting_counter,
        )

        maximum_calls = 1 + math.ceil(
            math.log2(len(self.history) // 2 + 1)
        )

        self.assertLessEqual(calls, maximum_calls)


if __name__ == "__main__":
    unittest.main(verbosity=2)
