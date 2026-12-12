
import logging
import os
from pathlib import Path
from typing import Literal

from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from google import genai
from google.genai import types
from pydantic import BaseModel, Field

from context_manager import select_recent_context
from gemini_tokenizer import create_gemini_token_counter


# --------------------------------------------------
# 1. Load environment variables
# --------------------------------------------------

env_path = Path(__file__).resolve().parent / ".env"
load_dotenv(env_path)

GEMINI_API_KEY = os.getenv("GEMINI_API_KEY")
GEMINI_MODEL = os.getenv("GEMINI_MODEL")

if not GEMINI_API_KEY or not GEMINI_MODEL:
    raise RuntimeError("Gemini configuration is missing.")


# --------------------------------------------------
# 2. Configure application token budget
# --------------------------------------------------

TOTAL_CONTEXT_BUDGET = 16384
MAX_OUTPUT_TOKENS = 2048
SAFETY_MARGIN_TOKENS = 512

INPUT_TOKEN_BUDGET = (
    TOTAL_CONTEXT_BUDGET
    - MAX_OUTPUT_TOKENS
    - SAFETY_MARGIN_TOKENS
)

if INPUT_TOKEN_BUDGET <= 0:
    raise RuntimeError("Invalid context budget configuration.")


# --------------------------------------------------
# 3. System instructions
# --------------------------------------------------

SYSTEM_INSTRUCTION = """
You are NEXUS AI, a helpful AI assistant.

Explain concepts clearly and accurately.
Adapt explanations to the user's experience level.
For technical topics, use simple examples and
step-by-step explanations when helpful.

If you are uncertain, say so honestly.
"""


# --------------------------------------------------
# 4. Initialize Gemini client and tokenizer
# --------------------------------------------------

client = genai.Client(api_key=GEMINI_API_KEY)

count_tokens = create_gemini_token_counter(
    client=client,
    model=GEMINI_MODEL,
    system_instruction=SYSTEM_INSTRUCTION,
)


# --------------------------------------------------
# 5. Initialize FastAPI
# --------------------------------------------------

logging.basicConfig(level=logging.INFO)

app = FastAPI()

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173"],
    allow_methods=["GET", "POST", "PATCH", "DELETE"],
    allow_headers=["Content-Type", "Authorization"],
)

logging.info("NEXUS AI backend initialized.")
logging.info("Gemini model: %s", GEMINI_MODEL)
logging.info("Total context budget: %s", TOTAL_CONTEXT_BUDGET)
logging.info("Input budget: %s", INPUT_TOKEN_BUDGET)
logging.info("Output budget: %s", MAX_OUTPUT_TOKENS)


# --------------------------------------------------
# 6. Define request models
# --------------------------------------------------

class ChatMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(min_length=1)


class ChatRequest(BaseModel):
    messages: list[ChatMessage] = Field(
        min_length=1,
        max_length=100,
    )


# --------------------------------------------------
# 7. Convert frontend messages to Gemini format
# --------------------------------------------------

def build_gemini_contents(messages: list[dict]):

    gemini_contents = []

    for message in messages:

        gemini_role = (
            "model"
            if message["role"] == "assistant"
            else "user"
        )

        gemini_contents.append(
            types.Content(
                role=gemini_role,
                parts=[
                    types.Part.from_text(
                        text=message["content"]
                    )
                ],
            )
        )

    return gemini_contents


# --------------------------------------------------
# 8. Chat endpoint with token-aware context
# --------------------------------------------------

@app.post("/chat")
def receive_message(request: ChatRequest):

    # Normalize incoming messages.
    messages = [
        {
            "role": message.role,
            "content": message.content.strip(),
        }
        for message in request.messages
    ]

    # Reject empty messages.
    if any(not message["content"] for message in messages):
        raise HTTPException(
            status_code=400,
            detail="Messages cannot contain empty content."
        )

    # The final message must be from the user.
    if messages[-1]["role"] != "user":
        raise HTTPException(
            status_code=400,
            detail="The last message must be from the user."
        )

    # Separate previous history and current question.
    previous_messages = messages[:-1]
    current_message = messages[-1]

    try:
        # Select recent complete exchanges using the real
        # Gemini tokenizer and the configured input budget.
        selected_context = select_recent_context(
            previous_messages=previous_messages,
            current_message=current_message,
            input_budget_tokens=INPUT_TOKEN_BUDGET,
            count_tokens=count_tokens,
        )

        selected_tokens = count_tokens(selected_context)

        logging.info(
            "Selected %s of %s previous messages. Input tokens: %s",
            len(selected_context) - 1,
            len(previous_messages),
            selected_tokens,
        )

    except ValueError as error:
        raise HTTPException(
            status_code=413,
            detail=str(error),
        ) from error

    except Exception:
        logging.exception("Gemini token counting failed.")

        raise HTTPException(
            status_code=502,
            detail="Unable to prepare the AI conversation context."
        )

    try:
        # Convert selected messages into Gemini Content objects.
        gemini_contents = build_gemini_contents(
            selected_context
        )

        # Generate a response using the selected conversation.
        response = client.models.generate_content(
            model=GEMINI_MODEL,
            contents=gemini_contents,
            config=types.GenerateContentConfig(
                system_instruction=SYSTEM_INSTRUCTION,
                max_output_tokens=MAX_OUTPUT_TOKENS,
            ),
        )

        reply = response.text

        if not reply or not reply.strip():
            raise HTTPException(
                status_code=502,
                detail="The AI provider returned an empty response."
            )

        return {
            "status": "success",
            "reply": reply,
        }

    except HTTPException:
        raise

    except Exception:
        logging.exception("Gemini API request failed.")

        raise HTTPException(
            status_code=502,
            detail="The AI service could not generate a response."
        )
