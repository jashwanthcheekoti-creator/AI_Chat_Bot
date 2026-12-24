import logging
import os
import re
import uuid
from typing import Any

from media.images import (
    DEFAULT_MAX_DIMENSION,
    DEFAULT_MAX_PIXELS,
    ImageValidationError,
    ProcessedImage,
    process_image_bytes,
)
from media_store import (
    MediaStoreError,
    build_storage_path,
    delete_media_asset_row,
    delete_storage_object,
    get_media_asset,
    insert_media_asset,
    upload_storage_object,
    verify_conversation_access,
)

# ---------------------------------------------------------------------------
# Approved Phase 11A Constants
# ---------------------------------------------------------------------------

MAX_IMAGE_BYTES = 5 * 1024 * 1024  # 5 MB
MAX_IMAGES_PER_MESSAGE = 4
MAX_IMAGE_DIMENSION = DEFAULT_MAX_DIMENSION  # 1536 px
MAX_IMAGE_PIXELS = DEFAULT_MAX_PIXELS  # 25 MP

ALLOWED_IMAGE_EXTENSIONS = {".jpg", ".jpeg", ".png", ".webp"}
ALLOWED_IMAGE_MIMES = {"image/jpeg", "image/png", "image/webp"}

_CONTROL_CHARS_RE = re.compile(r"[\x00-\x1f\x7f]")
_FORMAT_TO_MIME = {
    "JPEG": "image/jpeg",
    "PNG": "image/png",
    "WEBP": "image/webp",
}


class MediaPartialDeleteError(MediaStoreError):
    """Raised when Storage deletion succeeded but metadata deletion failed."""


def sanitize_media_filename(raw_filename: str) -> str:
    """
    Strip directory traversal components and control characters.
    Never used as a Storage key or local filesystem path.
    """
    if not isinstance(raw_filename, str):
        raise ImageValidationError("Invalid filename.")
    base = raw_filename.replace("\\", "/").split("/")[-1]
    base = _CONTROL_CHARS_RE.sub("", base).strip()
    if not base or base in (".", ".."):
        raise ImageValidationError("Invalid filename.")
    return base[:255]


def validate_image_extension(filename: str) -> str:
    """Validate and return normalized image file extension."""
    safe_name = sanitize_media_filename(filename)
    ext = os.path.splitext(safe_name)[1].lower()
    if ext not in ALLOWED_IMAGE_EXTENSIONS:
        raise ImageValidationError(
            "Unsupported image file type. Allowed formats: JPEG, PNG, WEBP."
        )
    return ext


def validate_image_count(count: int) -> None:
    """Ensure a single message does not exceed MAX_IMAGES_PER_MESSAGE."""
    if count < 0 or count > MAX_IMAGES_PER_MESSAGE:
        raise ImageValidationError(
            f"A maximum of {MAX_IMAGES_PER_MESSAGE} images can be attached per message."
        )


def validate_and_process_image(
    *,
    filename: str,
    content_type: str | None,
    data: bytes,
) -> tuple[str, ProcessedImage]:
    """
    Validate filename, optional declared MIME, magic bytes, integrity,
    and process an uploaded image into a safe metadata-stripped payload.

    Returns (sanitized_filename, ProcessedImage).
    """
    safe_name = sanitize_media_filename(filename)
    validate_image_extension(safe_name)
    processed = process_image_bytes(
        data,
        declared_mime_type=content_type,
        max_bytes=MAX_IMAGE_BYTES,
        max_dimension=MAX_IMAGE_DIMENSION,
        max_pixels=MAX_IMAGE_PIXELS,
    )
    return safe_name, processed


def orchestrate_image_upload(
    *,
    user_token: str,
    user_id: str,
    filename: str,
    content_type: str | None,
    data: bytes,
    conversation_id: int | None = None,
) -> dict[str, Any]:
    """
    Full Stage 11A.2 upload sequence:
      1. Validate conversation ownership (if supplied) before uploading bytes.
      2. Validate and process image bytes (Pillow checks, EXIF, resize <= 1536px).
      3. Generate UUID media_id and server-controlled Storage path.
      4. Upload ORIGINAL bytes to private user-media Storage bucket.
      5. Insert media_assets metadata row (status='ready').
      6. Compensate by deleting Storage object if DB insert fails.
    """
    if conversation_id is not None:
        verify_conversation_access(
            user_token=user_token,
            conversation_id=conversation_id,
        )

    safe_name, processed = validate_and_process_image(
        filename=filename,
        content_type=content_type,
        data=data,
    )

    media_id = str(uuid.uuid4())
    storage_path = build_storage_path(
        user_id=user_id,
        media_id=media_id,
        detected_format=processed.detected_format,
    )
    original_mime = _FORMAT_TO_MIME.get(processed.detected_format, processed.output_mime_type)

    upload_storage_object(
        user_token=user_token,
        storage_path=storage_path,
        data=data,
        content_type=original_mime,
    )

    try:
        asset = insert_media_asset(
            user_token=user_token,
            user_id=user_id,
            media_id=media_id,
            storage_path=storage_path,
            filename=safe_name,
            mime_type=original_mime,
            size_bytes=len(data),
            width=processed.processed_width,
            height=processed.processed_height,
            conversation_id=conversation_id,
            kind="image",
            status="ready",
        )
        return asset
    except (MediaStoreError, ValueError) as err:
        cleaned = delete_storage_object(
            user_token=user_token,
            storage_path=storage_path,
        )
        if not cleaned:
            logging.error(
                "Media DB insert failed and compensating Storage cleanup failed (media_id=%s).",
                media_id,
            )
            raise MediaStoreError(
                "Image upload failed and automatic storage cleanup could not be completed."
            ) from err
        raise


def orchestrate_media_delete(
    *,
    user_token: str,
    media_id: str,
) -> str:
    """
    Delete an owned media asset safely:
      1. Fetch metadata to verify ownership and get server-stored storage_path.
      2. Delete Storage object first so DB metadata remains retryable if Storage fails.
      3. Delete media_assets row (cascades message_media links).
    """
    asset = get_media_asset(user_token=user_token, media_id=media_id)
    storage_path = asset.get("storage_path")
    if not isinstance(storage_path, str) or not storage_path.strip():
        raise MediaStoreError("Media record is missing its storage path.")

    storage_deleted = delete_storage_object(
        user_token=user_token,
        storage_path=storage_path,
    )
    if not storage_deleted:
        raise MediaStoreError(
            "Unable to delete image from storage. Metadata was preserved for retry."
        )

    try:
        return delete_media_asset_row(user_token=user_token, media_id=media_id)
    except (MediaStoreError, LookupError) as err:
        logging.error(
            "Storage object deleted but metadata deletion failed (media_id=%s).",
            media_id,
        )
        raise MediaPartialDeleteError(
            "Image object was removed from storage, but metadata cleanup failed. Please retry deletion."
        ) from err
