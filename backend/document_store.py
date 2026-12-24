import logging
import uuid
from typing import Any

import requests

from auth import SUPABASE_ANON_KEY, SUPABASE_URL
from document_service import DocumentChunk, ProcessedDocument

SUPABASE_TIMEOUT_SECONDS = 8
CHUNK_INSERT_BATCH_SIZE = 50
MAX_LIST_LIMIT = 100

DOCUMENT_SELECT_COLUMNS = (
    "id,conversation_id,filename,extension,mime_type,size_bytes,"
    "page_count,row_count,chunk_count,status,created_at"
)


class DocumentStoreError(RuntimeError):
    """Raised when a Supabase document storage operation fails."""


def _headers(user_token: str, extra: dict[str, str] | None = None) -> dict[str, str]:
    headers = {
        "apikey": SUPABASE_ANON_KEY,
        "Authorization": f"Bearer {user_token}",
        "Content-Type": "application/json",
    }
    if extra:
        headers.update(extra)
    return headers


def validate_document_uuid(raw_id: str) -> str:
    """Validate and normalize a document UUID string."""
    if not isinstance(raw_id, str) or not raw_id.strip():
        raise ValueError("Invalid document ID format.")
    try:
        return str(uuid.UUID(raw_id.strip()))
    except (ValueError, AttributeError) as err:
        raise ValueError("Invalid document ID format.") from err


def _parse_json_list(response: requests.Response, context: str) -> list[dict[str, Any]]:
    try:
        data = response.json()
    except ValueError as err:
        logging.warning("%s returned malformed JSON (status %s).", context, response.status_code)
        raise DocumentStoreError("Database returned an invalid response.") from err
    if not isinstance(data, list):
        logging.warning("%s returned unexpected JSON type (status %s).", context, response.status_code)
        raise DocumentStoreError("Database returned an unexpected response shape.")
    return data


def _extract_error_code(response: requests.Response) -> str | None:
    try:
        body = response.json()
        if isinstance(body, dict) and isinstance(body.get("code"), str):
            return body["code"]
    except ValueError:
        pass
    return None


def create_document_record(
    *,
    user_token: str,
    user_id: str,
    processed: ProcessedDocument,
    conversation_id: int | None = None,
) -> dict[str, Any]:
    """
    Insert a new document row with status='processing'.
    Relies on Supabase RLS WITH CHECK to enforce user and conversation ownership.
    """
    payload: dict[str, Any] = {
        "user_id": user_id,
        "conversation_id": conversation_id,
        "filename": processed.filename,
        "extension": processed.extension,
        "mime_type": processed.mime_type,
        "size_bytes": processed.size_bytes,
        "page_count": processed.page_count,
        "row_count": processed.row_count,
        "chunk_count": 0,
        "status": "processing",
    }

    try:
        response = requests.post(
            f"{SUPABASE_URL}/rest/v1/documents",
            headers=_headers(user_token, {"Prefer": "return=representation"}),
            params={"select": DOCUMENT_SELECT_COLUMNS},
            json=payload,
            timeout=SUPABASE_TIMEOUT_SECONDS,
        )
    except requests.RequestException as err:
        logging.warning("create_document_record network error.")
        raise DocumentStoreError("Unable to reach document storage.") from err

    if response.status_code in (400, 403, 409):
        err_code = _extract_error_code(response)
        if err_code in ("42501", "23503"):
            raise ValueError("Conversation not found or not accessible.")
        logging.warning("create_document_record rejected (status %s, code %s).", response.status_code, err_code)
        raise DocumentStoreError(f"Unable to create document record (status {response.status_code}).")

    if response.status_code not in (200, 201):
        logging.warning("create_document_record returned status %s.", response.status_code)
        raise DocumentStoreError(f"Unable to create document record (status {response.status_code}).")

    rows = _parse_json_list(response, "create_document_record")
    if not rows or not isinstance(rows[0], dict) or not rows[0].get("id"):
        raise DocumentStoreError("Database did not return the created document metadata.")
    return rows[0]


def insert_document_chunks(
    *,
    user_token: str,
    user_id: str,
    document_id: str,
    chunks: list[DocumentChunk],
    batch_size: int = CHUNK_INSERT_BATCH_SIZE,
) -> int:
    """
    Insert document chunks in bounded batches (50–100 rows per request).
    Never logs chunk text. Returns the number of inserted chunks.
    """
    safe_doc_id = validate_document_uuid(document_id)
    safe_batch = min(max(int(batch_size), 50), 100)
    inserted = 0

    for start in range(0, len(chunks), safe_batch):
        batch = chunks[start : start + safe_batch]
        rows = [
            {
                "document_id": safe_doc_id,
                "user_id": user_id,
                "chunk_index": chunk.chunk_index,
                "page_number": chunk.page_number,
                "token_estimate": chunk.token_estimate,
                "content": chunk.content,
            }
            for chunk in batch
        ]
        try:
            response = requests.post(
                f"{SUPABASE_URL}/rest/v1/document_chunks",
                headers=_headers(user_token, {"Prefer": "return=minimal"}),
                json=rows,
                timeout=SUPABASE_TIMEOUT_SECONDS,
            )
        except requests.RequestException as err:
            logging.warning(
                "insert_document_chunks network error (document_id=%s, batch_start=%s).",
                safe_doc_id,
                start,
            )
            raise DocumentStoreError("Unable to store document chunks.") from err

        if response.status_code not in (200, 201, 204):
            logging.warning(
                "insert_document_chunks returned status %s (document_id=%s, batch_start=%s).",
                response.status_code,
                safe_doc_id,
                start,
            )
            raise DocumentStoreError(
                f"Unable to store document chunks (status {response.status_code})."
            )
        inserted += len(batch)

    return inserted


def mark_document_ready(
    *,
    user_token: str,
    document_id: str,
    chunk_count: int,
) -> dict[str, Any]:
    """Transition a document row from 'processing' to 'ready' once all chunks exist."""
    safe_doc_id = validate_document_uuid(document_id)

    try:
        response = requests.patch(
            f"{SUPABASE_URL}/rest/v1/documents",
            headers=_headers(user_token, {"Prefer": "return=representation"}),
            params={
                "id": f"eq.{safe_doc_id}",
                "select": DOCUMENT_SELECT_COLUMNS,
            },
            json={
                "status": "ready",
                "chunk_count": int(chunk_count),
            },
            timeout=SUPABASE_TIMEOUT_SECONDS,
        )
    except requests.RequestException as err:
        logging.warning("mark_document_ready network error (document_id=%s).", safe_doc_id)
        raise DocumentStoreError("Unable to finalize document status.") from err

    if response.status_code not in (200, 204):
        logging.warning("mark_document_ready returned status %s (document_id=%s).", response.status_code, safe_doc_id)
        raise DocumentStoreError(f"Unable to finalize document status (status {response.status_code}).")

    rows = _parse_json_list(response, "mark_document_ready") if response.content else []
    if not rows or not isinstance(rows[0], dict):
        raise DocumentStoreError("Document status update returned no record.")
    return rows[0]


def cleanup_document_record(
    *,
    user_token: str,
    document_id: str,
) -> bool:
    """
    Compensating delete for failed uploads (DB ON DELETE CASCADE removes partial chunks).
    Never raises; returns True if deleted, False if cleanup failed.
    """
    try:
        safe_doc_id = validate_document_uuid(document_id)
        response = requests.delete(
            f"{SUPABASE_URL}/rest/v1/documents",
            headers=_headers(user_token, {"Prefer": "return=representation"}),
            params={"id": f"eq.{safe_doc_id}"},
            timeout=SUPABASE_TIMEOUT_SECONDS,
        )
    except (requests.RequestException, ValueError):
        logging.error("Compensating document cleanup failed due to network or ID error.")
        return False

    if response.status_code not in (200, 204):
        logging.error(
            "Compensating document cleanup returned status %s (document_id=%s).",
            response.status_code,
            safe_doc_id,
        )
        return False
    return True


def list_user_documents(
    *,
    user_token: str,
    conversation_id: int | None = None,
    limit: int = MAX_LIST_LIMIT,
) -> list[dict[str, Any]]:
    """List metadata for documents owned by the caller (no raw content)."""
    params: dict[str, str] = {
        "select": DOCUMENT_SELECT_COLUMNS,
        "order": "created_at.desc",
        "limit": str(min(max(int(limit), 1), MAX_LIST_LIMIT)),
    }
    if conversation_id is not None:
        params["conversation_id"] = f"eq.{int(conversation_id)}"

    try:
        response = requests.get(
            f"{SUPABASE_URL}/rest/v1/documents",
            headers=_headers(user_token),
            params=params,
            timeout=SUPABASE_TIMEOUT_SECONDS,
        )
    except requests.RequestException as err:
        logging.warning("list_user_documents network error.")
        raise DocumentStoreError("Unable to list documents.") from err

    if response.status_code != 200:
        logging.warning("list_user_documents returned status %s.", response.status_code)
        raise DocumentStoreError(f"Unable to list documents (status {response.status_code}).")

    return _parse_json_list(response, "list_user_documents")


def get_user_document(
    *,
    user_token: str,
    document_id: str,
) -> dict[str, Any]:
    """Fetch metadata for a single owned document; raises LookupError if absent/inaccessible."""
    safe_doc_id = validate_document_uuid(document_id)

    try:
        response = requests.get(
            f"{SUPABASE_URL}/rest/v1/documents",
            headers=_headers(user_token),
            params={
                "select": DOCUMENT_SELECT_COLUMNS,
                "id": f"eq.{safe_doc_id}",
                "limit": "1",
            },
            timeout=SUPABASE_TIMEOUT_SECONDS,
        )
    except requests.RequestException as err:
        logging.warning("get_user_document network error.")
        raise DocumentStoreError("Unable to retrieve document metadata.") from err

    if response.status_code != 200:
        logging.warning("get_user_document returned status %s.", response.status_code)
        raise DocumentStoreError(f"Unable to retrieve document metadata (status {response.status_code}).")

    rows = _parse_json_list(response, "get_user_document")
    if not rows:
        raise LookupError("Document not found.")
    return rows[0]


def delete_user_document(
    *,
    user_token: str,
    document_id: str,
) -> str:
    """
    Delete an owned document row (DB ON DELETE CASCADE removes chunks).
    Raises LookupError if no owned document matched.
    """
    safe_doc_id = validate_document_uuid(document_id)

    try:
        response = requests.delete(
            f"{SUPABASE_URL}/rest/v1/documents",
            headers=_headers(user_token, {"Prefer": "return=representation"}),
            params={"id": f"eq.{safe_doc_id}"},
            timeout=SUPABASE_TIMEOUT_SECONDS,
        )
    except requests.RequestException as err:
        logging.warning("delete_user_document network error.")
        raise DocumentStoreError("Unable to delete document.") from err

    if response.status_code not in (200, 204):
        logging.warning("delete_user_document returned status %s.", response.status_code)
        raise DocumentStoreError(f"Unable to delete document (status {response.status_code}).")

    rows = _parse_json_list(response, "delete_user_document") if response.content else []
    if not rows:
        raise LookupError("Document not found.")
    return safe_doc_id
