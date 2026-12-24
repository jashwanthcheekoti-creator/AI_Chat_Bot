import logging
import os
from pathlib import Path

import requests
from dotenv import load_dotenv
from fastapi import Header, HTTPException

# Load backend/.env first; fall back to root .env VITE_ variables for local dev
backend_env_path = Path(__file__).resolve().parent / ".env"
root_env_path = Path(__file__).resolve().parent.parent / ".env"

load_dotenv(backend_env_path)
load_dotenv(root_env_path, override=False)

SUPABASE_URL = (
    os.getenv("SUPABASE_URL") or os.getenv("VITE_SUPABASE_URL") or ""
).rstrip("/")
SUPABASE_ANON_KEY = (
    os.getenv("SUPABASE_ANON_KEY") or os.getenv("VITE_SUPABASE_ANON_KEY") or ""
)

if not SUPABASE_URL or not SUPABASE_ANON_KEY:
    raise RuntimeError(
        "Supabase authentication configuration is missing "
        "(set SUPABASE_URL and SUPABASE_ANON_KEY)."
    )

SUPABASE_USER_ENDPOINT = f"{SUPABASE_URL}/auth/v1/user"
AUTH_TIMEOUT_SECONDS = 10


def _unauthorized(detail: str) -> HTTPException:
    return HTTPException(
        status_code=401,
        detail=detail,
        headers={"WWW-Authenticate": "Bearer"},
    )


def require_authenticated_user(
    authorization: str | None = Header(default=None),
) -> dict:
    """
    Validate the caller's Supabase Bearer access token against the
    configured Supabase Auth server. Never logs tokens or secrets and
    never trusts a user ID supplied in the request body.
    """
    if not authorization:
        raise _unauthorized("Authentication required.")

    parts = authorization.split(" ", 1)
    if len(parts) != 2 or parts[0].lower() != "bearer":
        raise _unauthorized("Invalid authorization header format.")

    token = parts[1].strip()
    if not token:
        raise _unauthorized("Authentication token is missing.")

    try:
        response = requests.get(
            SUPABASE_USER_ENDPOINT,
            headers={
                "apikey": SUPABASE_ANON_KEY,
                "Authorization": f"Bearer {token}",
            },
            timeout=AUTH_TIMEOUT_SECONDS,
        )
    except requests.RequestException:
        logging.warning("Supabase auth verification request failed.")
        raise HTTPException(
            status_code=503,
            detail="Authentication service is temporarily unavailable.",
        )

    if response.status_code != 200:
        raise _unauthorized("Invalid or expired authentication token.")

    try:
        user_data = response.json()
    except ValueError:
        raise _unauthorized("Invalid authentication response.")

    user_id = user_data.get("id")
    if not user_id or not isinstance(user_id, str):
        raise _unauthorized("Invalid or expired authentication token.")

    return {
        "id": user_id,
        "email": user_data.get("email"),
        "token": token,
    }
