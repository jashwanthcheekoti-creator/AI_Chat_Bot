import logging
import uuid
from typing import Any

import requests

from auth import SUPABASE_ANON_KEY, SUPABASE_URL

MEDIA_BUCKET = "user-media"
SIGNED_URL_EXPIRES_SECONDS = 300
DB_TIMEOUT_SECONDS = 8
STORAGE_TIMEOUT_SECONDS = 12
MAX_LIST_LIMIT = 100

MEDIA_SELECT_COLUMNS = (
    "id,conversation_id,kind,storage_path,filename,mime_type,"
    "size_bytes,width,height,status,created_at"
)

_FORMAT_TO_EXT = {
    "JPEG": "jpg",
    "PNG": "png",
    "WEBP": "webp",
}


class MediaStoreError(RuntimeError):
    """Raised when a Supabase Storage or PostgREST media operation fails."""


def _rest_headers(user_token: str, extra: dict[str, str] | None = None) -> dict[str, str]:
    headers = {
        "apikey": SUPABASE_ANON_KEY,
        "Authorization": f"Bearer {user_token}",
        "Content-Type": "application/json",
    }
    if extra:
        headers.update(extra)
    return headers


def _storage_headers(user_token: str, extra: dict[str, str] | None = None) -> dict[str, str]:
    headers = {
        "apikey": SUPABASE_ANON_KEY,
        "Authorization": f"Bearer {user_token}",
    }
    if extra:
        headers.update(extra)
    return headers


def validate_media_uuid(raw_id: str) -> str:
    """Validate and normalize a media UUID string."""
    if not isinstance(raw_id, str) or not raw_id.strip():
        raise ValueError("Invalid media ID format.")
    try:
        return str(uuid.UUID(raw_id.strip()))
    except (ValueError, AttributeError) as err:
        raise ValueError("Invalid media ID format.") from err


def build_storage_path(user_id: str, media_id: str, detected_format: str) -> str:
    """
    Build a strictly server-controlled Storage path:
      {user_id}/{media_id}/original.{extension}
    Never incorporates user-supplied filenames or path segments.
    """
    safe_user_id = str(uuid.UUID(user_id))
    safe_media_id = str(uuid.UUID(media_id))
    ext = _FORMAT_TO_EXT.get((detected_format or "").upper())
    if not ext:
        raise ValueError("Unsupported media format for Storage path.")
    return f"{safe_user_id}/{safe_media_id}/original.{ext}"


def _parse_json_list(response: requests.Response, context: str) -> list[dict[str, Any]]:
    try:
        data = response.json()
    except ValueError as err:
        logging.warning("%s returned malformed JSON (status %s).", context, response.status_code)
        raise MediaStoreError("Database returned an invalid response.") from err
    if not isinstance(data, list):
        logging.warning("%s returned unexpected JSON shape (status %s).", context, response.status_code)
        raise MediaStoreError("Database returned an unexpected response shape.")
    return data


def _extract_error_code(response: requests.Response) -> str | None:
    try:
        body = response.json()
        if isinstance(body, dict) and isinstance(body.get("code"), str):
            return body["code"]
    except ValueError:
        pass
    return None


def verify_conversation_access(*, user_token: str, conversation_id: int) -> None:
    """
    Verify the authenticated caller owns conversation_id via Supabase RLS
    before uploading any binary object to Storage.
    """
    try:
        response = requests.get(
            f"{SUPABASE_URL}/rest/v1/Conversations",
            headers=_rest_headers(user_token),
            params={
                "select": "id",
                "id": f"eq.{int(conversation_id)}",
                "limit": "1",
            },
            timeout=DB_TIMEOUT_SECONDS,
        )
    except requests.RequestException as err:
        logging.warning("verify_conversation_access network error.")
        raise MediaStoreError("Unable to verify conversation ownership.") from err

    if response.status_code != 200:
        logging.warning("verify_conversation_access returned status %s.", response.status_code)
        raise MediaStoreError("Unable to verify conversation ownership.")

    rows = _parse_json_list(response, "verify_conversation_access")
    if not rows:
        raise ValueError("Conversation not found or not accessible.")


def upload_storage_object(
    *,
    user_token: str,
    storage_path: str,
    data: bytes,
    content_type: str,
) -> None:
    """Upload raw image bytes to the private user-media Storage bucket."""
    try:
        response = requests.post(
            f"{SUPABASE_URL}/storage/v1/object/{MEDIA_BUCKET}/{storage_path}",
            headers=_storage_headers(
                user_token,
                {
                    "Content-Type": content_type,
                    "x-upsert": "false",
                },
            ),
            data=data,
            timeout=STORAGE_TIMEOUT_SECONDS,
        )
    except requests.Timeout as err:
        logging.warning("upload_storage_object timed out.")
        raise MediaStoreError("Storage upload timed out.") from err
    except requests.RequestException as err:
        logging.warning("upload_storage_object network error.")
        raise MediaStoreError("Unable to upload image to storage.") from err

    if response.status_code not in (200, 201):
        logging.warning("upload_storage_object returned status %s.", response.status_code)
        raise MediaStoreError(f"Storage upload failed (status {response.status_code}).")


def download_storage_object(
    *,
    user_token: str,
    storage_path: str,
) -> bytes:
    """Download an owned binary object from the private user-media Storage bucket."""
    try:
        response = requests.get(
            f"{SUPABASE_URL}/storage/v1/object/authenticated/{MEDIA_BUCKET}/{storage_path}",
            headers=_storage_headers(user_token),
            timeout=STORAGE_TIMEOUT_SECONDS,
        )
    except requests.Timeout as err:
        logging.warning("download_storage_object timed out.")
        raise MediaStoreError("Storage download timed out.") from err
    except requests.RequestException as err:
        logging.warning("download_storage_object network error.")
        raise MediaStoreError("Unable to download image from storage.") from err

    if response.status_code == 404:
        raise LookupError("Media object not found.")
    if response.status_code != 200:
        logging.warning("download_storage_object returned status %s.", response.status_code)
        raise MediaStoreError(f"Storage download failed (status {response.status_code}).")

    return response.content


def create_signed_media_url(
    *,
    user_token: str,
    storage_path: str,
    expires_in: int = SIGNED_URL_EXPIRES_SECONDS,
) -> dict[str, Any]:
    """Generate a short-lived signed read URL (default 300 seconds) for an owned object."""
    ttl = min(max(int(expires_in), 30), SIGNED_URL_EXPIRES_SECONDS)
    try:
        response = requests.post(
            f"{SUPABASE_URL}/storage/v1/object/sign/{MEDIA_BUCKET}/{storage_path}",
            headers=_rest_headers(user_token),
            json={"expiresIn": ttl},
            timeout=STORAGE_TIMEOUT_SECONDS,
        )
    except requests.Timeout as err:
        logging.warning("create_signed_media_url timed out.")
        raise MediaStoreError("Signed URL generation timed out.") from err
    except requests.RequestException as err:
        logging.warning("create_signed_media_url network error.")
        raise MediaStoreError("Unable to generate signed media URL.") from err

    if response.status_code == 404:
        raise LookupError("Media object not found.")
    if response.status_code not in (200, 201):
        logging.warning("create_signed_media_url returned status %s.", response.status_code)
        raise MediaStoreError("Unable to generate signed media URL.")

    try:
        body = response.json()
    except ValueError as err:
        logging.warning("create_signed_media_url returned malformed JSON.")
        raise MediaStoreError("Storage returned an invalid signed URL response.") from err

    signed_rel = body.get("signedURL") or body.get("signedUrl") if isinstance(body, dict) else None
    if not isinstance(signed_rel, str) or not signed_rel.strip():
        logging.warning("create_signed_media_url missing signedURL field.")
        raise MediaStoreError("Storage did not return a signed URL.")

    full_url = (
        signed_rel
        if signed_rel.startswith("http://") or signed_rel.startswith("https://")
        else f"{SUPABASE_URL}/storage/v1{signed_rel if signed_rel.startswith('/') else '/' + signed_rel}"
    )
    return {
        "signed_url": full_url,
        "expires_in": ttl,
    }


def delete_storage_object(
    *,
    user_token: str,
    storage_path: str,
) -> bool:
    """
    Delete an owned object from private Storage.
    Returns True if deleted or already absent (404), False if deletion failed.
    """
    try:
        response = requests.delete(
            f"{SUPABASE_URL}/storage/v1/object/{MEDIA_BUCKET}/{storage_path}",
            headers=_storage_headers(user_token),
            timeout=STORAGE_TIMEOUT_SECONDS,
        )
    except requests.RequestException:
        logging.error("delete_storage_object network error.")
        return False

    if response.status_code in (200, 204, 404):
        return True

    logging.error("delete_storage_object returned status %s.", response.status_code)
    return False


def insert_media_asset(
    *,
    user_token: str,
    user_id: str,
    media_id: str,
    storage_path: str,
    filename: str,
    mime_type: str,
    size_bytes: int,
    width: int | None,
    height: int | None,
    conversation_id: int | None = None,
    kind: str = "image",
    status: str = "ready",
) -> dict[str, Any]:
    """Insert a metadata record into public.media_assets using the caller JWT."""
    safe_media_id = validate_media_uuid(media_id)
    payload: dict[str, Any] = {
        "id": safe_media_id,
        "user_id": user_id,
        "conversation_id": conversation_id,
        "kind": kind,
        "storage_path": storage_path,
        "filename": filename,
        "mime_type": mime_type,
        "size_bytes": int(size_bytes),
        "width": int(width) if width is not None else None,
        "height": int(height) if height is not None else None,
        "status": status,
    }

    try:
        response = requests.post(
            f"{SUPABASE_URL}/rest/v1/media_assets",
            headers=_rest_headers(user_token, {"Prefer": "return=representation"}),
            params={"select": MEDIA_SELECT_COLUMNS},
            json=payload,
            timeout=DB_TIMEOUT_SECONDS,
        )
    except requests.Timeout as err:
        logging.warning("insert_media_asset timed out.")
        raise MediaStoreError("Unable to save media metadata.") from err
    except requests.RequestException as err:
        logging.warning("insert_media_asset network error.")
        raise MediaStoreError("Unable to save media metadata.") from err

    if response.status_code in (400, 403, 409):
        err_code = _extract_error_code(response)
        if err_code in ("42501", "23503"):
            raise ValueError("Conversation not found or not accessible.")
        logging.warning("insert_media_asset rejected (status %s, code %s).", response.status_code, err_code)
        raise MediaStoreError(f"Unable to save media metadata (status {response.status_code}).")

    if response.status_code not in (200, 201):
        logging.warning("insert_media_asset returned status %s.", response.status_code)
        raise MediaStoreError(f"Unable to save media metadata (status {response.status_code}).")

    rows = _parse_json_list(response, "insert_media_asset")
    if not rows or not isinstance(rows[0], dict) or not rows[0].get("id"):
        raise MediaStoreError("Database did not return created media metadata.")
    return rows[0]


def list_media_assets(
    *,
    user_token: str,
    conversation_id: int | None = None,
    limit: int = MAX_LIST_LIMIT,
) -> list[dict[str, Any]]:
    """List metadata for media assets owned by the authenticated caller."""
    params: dict[str, str] = {
        "select": MEDIA_SELECT_COLUMNS,
        "order": "created_at.desc",
        "limit": str(min(max(int(limit), 1), MAX_LIST_LIMIT)),
    }
    if conversation_id is not None:
        params["conversation_id"] = f"eq.{int(conversation_id)}"

    try:
        response = requests.get(
            f"{SUPABASE_URL}/rest/v1/media_assets",
            headers=_rest_headers(user_token),
            params=params,
            timeout=DB_TIMEOUT_SECONDS,
        )
    except requests.Timeout as err:
        logging.warning("list_media_assets timed out.")
        raise MediaStoreError("Unable to list media assets.") from err
    except requests.RequestException as err:
        logging.warning("list_media_assets network error.")
        raise MediaStoreError("Unable to list media assets.") from err

    if response.status_code != 200:
        logging.warning("list_media_assets returned status %s.", response.status_code)
        raise MediaStoreError(f"Unable to list media assets (status {response.status_code}).")

    return _parse_json_list(response, "list_media_assets")


def get_media_asset(
    *,
    user_token: str,
    media_id: str,
) -> dict[str, Any]:
    """Fetch metadata for one owned media asset; raises LookupError if absent/inaccessible."""
    safe_media_id = validate_media_uuid(media_id)
    try:
        response = requests.get(
            f"{SUPABASE_URL}/rest/v1/media_assets",
            headers=_rest_headers(user_token),
            params={
                "select": MEDIA_SELECT_COLUMNS,
                "id": f"eq.{safe_media_id}",
                "limit": "1",
            },
            timeout=DB_TIMEOUT_SECONDS,
        )
    except requests.Timeout as err:
        logging.warning("get_media_asset timed out.")
        raise MediaStoreError("Unable to retrieve media metadata.") from err
    except requests.RequestException as err:
        logging.warning("get_media_asset network error.")
        raise MediaStoreError("Unable to retrieve media metadata.") from err

    if response.status_code != 200:
        logging.warning("get_media_asset returned status %s.", response.status_code)
        raise MediaStoreError(f"Unable to retrieve media metadata (status {response.status_code}).")

    rows = _parse_json_list(response, "get_media_asset")
    if not rows:
        raise LookupError("Media asset not found.")
    return rows[0]


def delete_media_asset_row(
    *,
    user_token: str,
    media_id: str,
) -> str:
    """Delete an owned row from public.media_assets; raises LookupError if not found."""
    safe_media_id = validate_media_uuid(media_id)
    try:
        response = requests.delete(
            f"{SUPABASE_URL}/rest/v1/media_assets",
            headers=_rest_headers(user_token, {"Prefer": "return=representation"}),
            params={"id": f"eq.{safe_media_id}"},
            timeout=DB_TIMEOUT_SECONDS,
        )
    except requests.Timeout as err:
        logging.warning("delete_media_asset_row timed out.")
        raise MediaStoreError("Unable to delete media metadata.") from err
    except requests.RequestException as err:
        logging.warning("delete_media_asset_row network error.")
        raise MediaStoreError("Unable to delete media metadata.") from err

    if response.status_code not in (200, 204):
        logging.warning("delete_media_asset_row returned status %s.", response.status_code)
        raise MediaStoreError(f"Unable to delete media metadata (status {response.status_code}).")

    rows = _parse_json_list(response, "delete_media_asset_row") if response.content else []
    if not rows:
        raise LookupError("Media asset not found.")
    return safe_media_id
