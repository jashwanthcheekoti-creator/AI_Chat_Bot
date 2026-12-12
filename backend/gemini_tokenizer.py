
from functools import lru_cache

from google.genai import types


def create_gemini_token_counter(
    client,
    model: str,
    system_instruction: str | None = None,
):
    """
    Create a reusable Gemini token counter.

    Counts conversation messages and, when supplied,
    the system instruction text.

    The system instruction is counted as ordinary content
    because Gemini Developer API does not support passing
    it through CountTokensConfig.
    """

    @lru_cache(maxsize=256)
    def count_cached(messages_key: tuple) -> int:

        gemini_contents = []

        # Count system instruction as a separate text content.
        # This is for token estimation only.
        if system_instruction:
            gemini_contents.append(
                types.Content(
                    role="user",
                    parts=[
                        types.Part.from_text(
                            text=system_instruction
                        )
                    ],
                )
            )

        # Convert conversation messages into Gemini format.
        for role, content in messages_key:

            gemini_role = (
                "model" if role == "assistant" else "user"
            )

            gemini_contents.append(
                types.Content(
                    role=gemini_role,
                    parts=[
                        types.Part.from_text(text=content)
                    ],
                )
            )

        result = client.models.count_tokens(
            model=model,
            contents=gemini_contents,
        )

        if result.total_tokens is None:
            raise RuntimeError(
                "Gemini did not return a token count."
            )

        return int(result.total_tokens)

    def count_tokens(messages: list[dict]) -> int:
        """Count tokens for frontend-style messages."""

        if not messages and not system_instruction:
            return 0

        messages_key = tuple(
            (message["role"], message["content"])
            for message in messages
        )

        for role, content in messages_key:

            if role not in ("user", "assistant"):
                raise ValueError(
                    f"Unsupported message role: {role}"
                )

            if not isinstance(content, str) or not content.strip():
                raise ValueError(
                    "Message content cannot be empty."
                )

        return count_cached(messages_key)

    return count_tokens
