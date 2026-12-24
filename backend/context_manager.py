import math
from typing import Callable


def estimate_text_tokens(text: str) -> int:
    """
    Fast, conservative local token estimate (~3.5 chars/token + overhead).
    Used only for candidate selection before exact Gemini count_tokens verification.
    """
    if not text:
        return 0
    return math.ceil(len(text) / 3.5) + 4


def estimate_messages_tokens(messages: list[dict]) -> int:
    return sum(estimate_text_tokens(msg.get("content", "")) for msg in messages)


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


def select_recent_context_with_dropped(
    previous_messages: list[dict],
    current_message: dict,
    input_budget_tokens: int,
    count_tokens: Callable[[list[dict]], int],
    extra_current_tokens: int = 0,
) -> tuple[list[dict], list[list[dict]], int]:
    """
    Select the largest recent sequence of complete turns that fits within
    `input_budget_tokens`, while minimizing remote Gemini `count_tokens` calls.

    Strategy:
    1. Reject an oversized current message immediately via exact count.
    2. Use fast local estimation to pick the largest suffix candidate.
    3. Verify that single candidate with exact `count_tokens`.
       - Usually succeeds in 1 API call instead of O(log N) calls.
       - If the estimate overshot, step down by complete turns until it fits.

    Returns: (selected_messages_with_current, dropped_turns, exact_token_count)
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
    turns = group_complete_turns(previous_messages)

    # Reserve conservative non-text tokens (e.g. current-turn images) BEFORE
    # selecting older text turns so current-turn media is never silently dropped.
    reserved_extra = max(0, int(extra_current_tokens))
    current_tokens = count_tokens([current]) + reserved_extra
    if current_tokens > input_budget_tokens:
        raise ValueError(
            "Current message exceeds the available input-token budget."
        )

    if not turns:
        return [current], [], current_tokens

    # Pick largest suffix that fits using local estimation (zero API calls)
    used_est = estimate_text_tokens(current["content"]) + reserved_extra
    candidate_count = 0
    for turn in reversed(turns):
        turn_est = estimate_messages_tokens(turn)
        if used_est + turn_est <= input_budget_tokens:
            used_est += turn_est
            candidate_count += 1
        else:
            break

    # Verify with exact Gemini count_tokens; shrink only if estimate overshot
    exact_tokens = current_tokens
    best_count = candidate_count
    while best_count > 0:
        selected_turns = turns[-best_count:]
        candidate_messages = [
            msg for turn in selected_turns for msg in turn
        ] + [current]
        exact_tokens = count_tokens(candidate_messages) + reserved_extra
        if exact_tokens <= input_budget_tokens:
            dropped = turns[:-best_count]
            return candidate_messages, dropped, exact_tokens
        best_count -= 1

    return [current], turns, current_tokens


def select_recent_context(
    previous_messages: list[dict],
    current_message: dict,
    input_budget_tokens: int,
    count_tokens: Callable[[list[dict]], int],
) -> list[dict]:
    """
    Backward-compatible wrapper returning only the selected messages list.
    """
    selected, _dropped, _tokens = select_recent_context_with_dropped(
        previous_messages=previous_messages,
        current_message=current_message,
        input_budget_tokens=input_budget_tokens,
        count_tokens=count_tokens,
    )
    return selected
