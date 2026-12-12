
from typing import Callable


def group_complete_turns(
    messages: list[dict],
) -> list[list[dict]]:
    """
    Group previous messages into complete user-assistant exchanges.
    """

    turns = []
    pending_user_message = None

    for message in messages:
        role = message["role"]

        if role == "user":
            pending_user_message = message.copy()

        elif role == "assistant":
            if pending_user_message is not None:
                turns.append([
                    pending_user_message,
                    message.copy(),
                ])
                pending_user_message = None

    return turns


def select_recent_context(
    previous_messages: list[dict],
    current_message: dict,
    input_budget_tokens: int,
    count_tokens: Callable[[list[dict]], int],
) -> list[dict]:
    """
    Select the largest recent sequence of complete turns that fits
    within the total input-token budget.

    The current user message is included in every candidate count.
    An oversized current message is rejected.
    """

    if input_budget_tokens < 0:
        raise ValueError("Input token budget cannot be negative.")

    if current_message.get("role") != "user":
        raise ValueError("Current message must have the user role.")

    if not isinstance(current_message.get("content"), str):
        raise ValueError("Current message content must be a string.")

    if not current_message["content"].strip():
        raise ValueError("Current message cannot be empty.")

    current = current_message.copy()

    # Validate and group previous messages.
    turns = group_complete_turns(previous_messages)

    # The current question must fit even without history.
    current_tokens = count_tokens([current])

    if current_tokens > input_budget_tokens:
        raise ValueError(
            "Current message exceeds the available input-token budget."
        )

    # Binary search for the largest recent suffix that fits.
    low = 0
    high = len(turns)
    best_count = 0

    while low <= high:
        mid = (low + high) // 2

        candidate_turns = turns[-mid:] if mid else []

        candidate_messages = [
            message
            for turn in candidate_turns
            for message in turn
        ]

        # Count the complete input, including the current question.
        candidate_context = candidate_messages + [current]

        candidate_tokens = count_tokens(candidate_context)

        if candidate_tokens <= input_budget_tokens:
            best_count = mid
            low = mid + 1
        else:
            high = mid - 1

    selected_turns = turns[-best_count:] if best_count else []

    selected_messages = [
        message
        for turn in selected_turns
        for message in turn
    ]

    return selected_messages + [current]
