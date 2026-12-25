import asyncio
import io
import os
import sys
import unittest
from unittest.mock import patch

from fastapi import HTTPException
from PIL import Image

sys.path.insert(0, os.path.dirname(__file__))

import main
from document_store import DocumentStoreError
from media import images
from media.images import (
    IMAGE_PROCESSING_CONCURRENCY,
    ImageProcessingBusyError,
    ImageValidationError,
    MAX_IMAGE_BYTES,
    process_image_bytes,
)
from media_service import MediaPartialDeleteError
from media_store import MediaStoreError
from rate_limit import rate_limiter

FAKE_USER = {"id": "00000000-0000-0000-0000-000000000001", "email": "qa@example.com", "token": "fake-jwt"}
FAKE_UUID = "11111111-1111-1111-1111-111111111111"


def _make_png_bytes(width=32, height=32) -> bytes:
    img = Image.new("RGB", (width, height), (40, 120, 200))
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


class FakeUploadFile:
    def __init__(self, filename: str, content_type: str, data: bytes):
        self.filename = filename
        self.content_type = content_type
        self._stream = io.BytesIO(data)
        self.closed = False

    async def read(self, size: int = -1) -> bytes:
        return self._stream.read(size)

    async def close(self) -> None:
        self.closed = True


class TestBatch1Hardening(unittest.TestCase):
    def setUp(self):
        rate_limiter.reset()

    # ---------- S1-A: Backend exception sanitization ----------

    def test_memory_502_sanitized(self):
        secret = "INTERNAL_DB_LEAK_TOKEN_XYZ"
        with patch.object(main, "create_user_memory", side_effect=RuntimeError(secret)):
            with self.assertRaises(HTTPException) as ctx:
                main.add_memory(
                    main.MemoryCreateRequest(content="safe test", category="general"),
                    user=FAKE_USER,
                )
        self.assertEqual(ctx.exception.status_code, 502)
        self.assertNotIn(secret, ctx.exception.detail)

        with patch.object(main, "update_user_memory", side_effect=RuntimeError(secret)):
            with self.assertRaises(HTTPException) as ctx:
                main.edit_memory(
                    1,
                    main.MemoryUpdateRequest(content="safe update"),
                    user=FAKE_USER,
                )
        self.assertEqual(ctx.exception.status_code, 502)
        self.assertNotIn(secret, ctx.exception.detail)

        with patch.object(main, "delete_user_memory", side_effect=RuntimeError(secret)):
            with self.assertRaises(HTTPException) as ctx:
                main.remove_memory(1, user=FAKE_USER)
        self.assertEqual(ctx.exception.status_code, 502)
        self.assertNotIn(secret, ctx.exception.detail)

    def test_memory_validation_and_not_found_preserved(self):
        with patch.object(main, "create_user_memory", side_effect=ValueError("Memory content is invalid.")):
            with self.assertRaises(HTTPException) as ctx:
                main.add_memory(
                    main.MemoryCreateRequest(content="x", category="general"),
                    user=FAKE_USER,
                )
        self.assertEqual(ctx.exception.status_code, 400)
        self.assertEqual(ctx.exception.detail, "Memory content is invalid.")

        with patch.object(main, "delete_user_memory", side_effect=LookupError("Memory not found.")):
            with self.assertRaises(HTTPException) as ctx:
                main.remove_memory(999, user=FAKE_USER)
        self.assertEqual(ctx.exception.status_code, 404)
        self.assertEqual(ctx.exception.detail, "Memory not found.")

    def test_document_502_sanitized(self):
        secret = "INTERNAL_PG_ERROR_12345"
        with patch.object(main, "list_user_documents", side_effect=DocumentStoreError(secret)):
            with self.assertRaises(HTTPException) as ctx:
                main.get_documents(conversation_id=None, user=FAKE_USER)
        self.assertEqual(ctx.exception.status_code, 502)
        self.assertEqual(ctx.exception.detail, "Document storage is temporarily unavailable.")
        self.assertNotIn(secret, ctx.exception.detail)

        with patch.object(main, "get_user_document", side_effect=DocumentStoreError(secret)):
            with self.assertRaises(HTTPException) as ctx:
                main.get_document_metadata(FAKE_UUID, user=FAKE_USER)
        self.assertEqual(ctx.exception.status_code, 502)
        self.assertNotIn(secret, ctx.exception.detail)

        with patch.object(main, "delete_user_document", side_effect=DocumentStoreError(secret)):
            with self.assertRaises(HTTPException) as ctx:
                main.remove_document(FAKE_UUID, user=FAKE_USER)
        self.assertEqual(ctx.exception.status_code, 502)
        self.assertNotIn(secret, ctx.exception.detail)

    def test_media_502_sanitized_and_partial_delete_message(self):
        secret = "INTERNAL_STORAGE_BUCKET_ERR"
        with patch.object(main, "list_media_assets", side_effect=MediaStoreError(secret)):
            with self.assertRaises(HTTPException) as ctx:
                main.get_media_list(conversation_id=None, user=FAKE_USER)
        self.assertEqual(ctx.exception.status_code, 502)
        self.assertEqual(ctx.exception.detail, "Media storage is temporarily unavailable.")
        self.assertNotIn(secret, ctx.exception.detail)

        with patch.object(main, "get_media_asset", side_effect=MediaStoreError(secret)):
            with self.assertRaises(HTTPException) as ctx:
                main.get_media_metadata(FAKE_UUID, user=FAKE_USER)
        self.assertEqual(ctx.exception.status_code, 502)
        self.assertNotIn(secret, ctx.exception.detail)

        with patch.object(main, "orchestrate_media_delete", side_effect=MediaPartialDeleteError(secret)):
            with self.assertRaises(HTTPException) as ctx:
                main.remove_media(FAKE_UUID, user=FAKE_USER)
        self.assertEqual(ctx.exception.status_code, 502)
        self.assertNotIn(secret, ctx.exception.detail)
        self.assertIn("metadata cleanup failed", ctx.exception.detail)

    # ---------- S3-B: Pillow concurrency semaphore ----------

    def test_semaphore_acquires_and_releases_on_success_and_error(self):
        png = _make_png_bytes()
        res = process_image_bytes(png, declared_mime_type="image/png")
        self.assertEqual(res.detected_format, "PNG")

        # Corrupt PNG must raise ImageValidationError and still release semaphore
        with self.assertRaises(ImageValidationError):
            process_image_bytes(b"\x89PNG\r\n\x1a\ncorrupt", declared_mime_type="image/png")

        # Verify all slots are available again
        acquired_count = 0
        try:
            for _ in range(IMAGE_PROCESSING_CONCURRENCY):
                self.assertTrue(images._IMAGE_PROCESSING_SEMAPHORE.acquire(blocking=False))
                acquired_count += 1
        finally:
            for _ in range(acquired_count):
                images._IMAGE_PROCESSING_SEMAPHORE.release()

    def test_semaphore_timeout_raises_busy_error_not_validation_error(self):
        png = _make_png_bytes()
        acquired = 0
        try:
            for _ in range(IMAGE_PROCESSING_CONCURRENCY):
                self.assertTrue(images._IMAGE_PROCESSING_SEMAPHORE.acquire(blocking=False))
                acquired += 1
            with self.assertRaises(ImageProcessingBusyError) as ctx:
                process_image_bytes(
                    png,
                    declared_mime_type="image/png",
                    queue_timeout_seconds=0.05,
                )
            self.assertNotIsInstance(ctx.exception, ImageValidationError)
        finally:
            for _ in range(acquired):
                images._IMAGE_PROCESSING_SEMAPHORE.release()

    def test_upload_media_busy_returns_503_with_retry_after(self):
        png = _make_png_bytes()
        fake_file = FakeUploadFile("test.png", "image/png", png)
        with patch.object(main, "orchestrate_image_upload", side_effect=ImageProcessingBusyError("busy")):
            with self.assertRaises(HTTPException) as ctx:
                asyncio.run(main.upload_media(file=fake_file, conversation_id=None, user=FAKE_USER))
        self.assertEqual(ctx.exception.status_code, 503)
        self.assertEqual(ctx.exception.headers.get("Retry-After"), "5")
        self.assertEqual(
            ctx.exception.detail,
            "Image processing is temporarily busy. Please retry in a few seconds.",
        )

    def test_load_turn_image_parts_busy_returns_503_with_retry_after(self):
        asset = {
            "id": FAKE_UUID,
            "kind": "image",
            "status": "ready",
            "mime_type": "image/png",
            "storage_path": "user/file.png",
            "conversation_id": None,
        }
        with patch.object(main, "get_media_asset", return_value=asset), \
             patch.object(main, "download_storage_object", return_value=_make_png_bytes()), \
             patch.object(main, "process_image_bytes", side_effect=ImageProcessingBusyError("busy")):
            with self.assertRaises(HTTPException) as ctx:
                main._load_turn_image_parts(
                    media_ids=[FAKE_UUID],
                    user_token="fake-jwt",
                    conversation_id=None,
                )
        self.assertEqual(ctx.exception.status_code, 503)
        self.assertEqual(ctx.exception.headers.get("Retry-After"), "5")
        self.assertEqual(
            ctx.exception.detail,
            "Image processing is temporarily busy. Please retry in a few seconds.",
        )

    def test_oversized_and_invalid_image_preserved(self):
        with self.assertRaises(ImageValidationError):
            process_image_bytes(b"\xff\xd8\xff" + b"0" * MAX_IMAGE_BYTES, declared_mime_type="image/jpeg")
        with self.assertRaises(ImageValidationError):
            process_image_bytes(b"GIF89a", declared_mime_type="image/gif")


if __name__ == "__main__":
    unittest.main(verbosity=2)
