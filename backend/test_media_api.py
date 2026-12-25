import asyncio
import io
import json
import sys
import uuid
from pathlib import Path
from unittest.mock import MagicMock, patch

import requests
from fastapi import HTTPException
from PIL import Image
from starlette.datastructures import Headers, UploadFile

sys.path.insert(0, str(Path(__file__).resolve().parent))

import main
import media_store
from auth import require_authenticated_user
from media_service import MAX_IMAGE_BYTES

FAKE_USER = {
    "id": "11111111-1111-1111-1111-111111111111",
    "email": "tester@example.com",
    "token": "fake-caller-jwt-never-logged",
}
FAKE_MEDIA_ID = str(uuid.UUID("33333333-3333-3333-3333-333333333333"))
FAKE_STORAGE_PATH = f"{FAKE_USER['id']}/{FAKE_MEDIA_ID}/original.jpg"


def _make_response(status_code: int, json_body=None, raw_text: str | None = None, content: bytes = b""):
    resp = MagicMock(spec=requests.Response)
    resp.status_code = status_code
    if raw_text is not None:
        resp.content = raw_text.encode("utf-8")
        resp.json.side_effect = ValueError("Malformed JSON")
    elif json_body is not None:
        resp.content = json.dumps(json_body).encode("utf-8")
        resp.json.return_value = json_body
    else:
        resp.content = content
        resp.json.return_value = []
    return resp


def _make_image_bytes(fmt: str, size=(120, 80)) -> bytes:
    img = Image.new("RGB", size, color=(20, 140, 220))
    buf = io.BytesIO()
    img.save(buf, format=fmt)
    return buf.getvalue()


def _make_upload(filename: str, content_type: str, data: bytes) -> UploadFile:
    return UploadFile(
        file=io.BytesIO(data),
        filename=filename,
        headers=Headers({"content-type": content_type}),
    )


def _expect_http(coro_or_fn, expected_status: int):
    try:
        res = coro_or_fn()
        if asyncio.iscoroutine(res):
            asyncio.run(res)
        raise AssertionError(f"Expected HTTPException({expected_status})")
    except HTTPException as err:
        assert err.status_code == expected_status, (
            f"Expected {expected_status}, got {err.status_code}: {err.detail}"
        )
        return err


def _fake_asset_row(filename="photo.jpg", mime="image/jpeg", size=1024, ext="jpg"):
    return {
        "id": FAKE_MEDIA_ID,
        "conversation_id": None,
        "kind": "image",
        "storage_path": f"{FAKE_USER['id']}/{FAKE_MEDIA_ID}/original.{ext}",
        "filename": filename,
        "mime_type": mime,
        "size_bytes": size,
        "width": 120,
        "height": 80,
        "status": "ready",
        "created_at": "2026-12-25T00:00:00+00:00",
    }


def test_successful_uploads_jpeg_png_webp():
    cases = [
        ("photo.jpg", "image/jpeg", _make_image_bytes("JPEG"), "jpg"),
        ("diagram.png", "image/png", _make_image_bytes("PNG"), "png"),
        ("banner.webp", "image/webp", _make_image_bytes("WEBP"), "webp"),
    ]
    for filename, mime, raw_bytes, ext in cases:
        row = _fake_asset_row(filename=filename, mime=mime, size=len(raw_bytes), ext=ext)
        with patch.object(media_store.requests, "post") as mock_post:
            mock_post.side_effect = [
                _make_response(200, {"Key": row["storage_path"]}),  # Storage upload
                _make_response(201, [row]),  # DB insert
            ]
            result = asyncio.run(
                main.upload_media(
                    file=_make_upload(filename, mime, raw_bytes),
                    conversation_id=None,
                    user=FAKE_USER,
                )
            )
            assert result["media"]["id"] == FAKE_MEDIA_ID
            assert result["media"]["mime_type"] == mime
            assert "storage_path" not in result["media"]

            # Verify ORIGINAL bytes were uploaded to Storage under server-controlled path
            storage_call = mock_post.call_args_list[0]
            assert storage_call.kwargs["data"] == raw_bytes
            assert f"/{FAKE_USER['id']}/" in storage_call.args[0]
            assert storage_call.args[0].endswith(f"/original.{ext}")
            assert storage_call.kwargs["headers"]["Authorization"] == f"Bearer {FAKE_USER['token']}"


def test_auth_conversation_and_validation_errors():
    # Missing/invalid auth
    _expect_http(lambda: require_authenticated_user(authorization=None), 401)
    _expect_http(lambda: require_authenticated_user(authorization="Basic abc"), 401)

    # Invalid conversation ownership (RLS returns empty row)
    jpg_bytes = _make_image_bytes("JPEG")
    with (
        patch.object(media_store.requests, "get", return_value=_make_response(200, [])),
        patch.object(media_store.requests, "post") as mock_post,
    ):
        _expect_http(
            lambda: main.upload_media(
                file=_make_upload("photo.jpg", "image/jpeg", jpg_bytes),
                conversation_id="999",
                user=FAKE_USER,
            ),
            400,
        )
        # Must NOT upload to Storage if conversation check failed
        mock_post.assert_not_called()

    # Oversized upload (> 5 MB)
    _expect_http(
        lambda: main.upload_media(
            file=_make_upload("huge.jpg", "image/jpeg", b"\xff\xd8\xff" + b"0" * MAX_IMAGE_BYTES),
            conversation_id=None,
            user=FAKE_USER,
        ),
        413,
    )

    # Unsupported extension & corrupt image
    _expect_http(
        lambda: main.upload_media(
            file=_make_upload("anim.gif", "image/gif", b"GIF89a"),
            conversation_id=None,
            user=FAKE_USER,
        ),
        400,
    )
    _expect_http(
        lambda: main.upload_media(
            file=_make_upload("bad.jpg", "image/jpeg", b"\xff\xd8\xffcorrupt"),
            conversation_id=None,
            user=FAKE_USER,
        ),
        400,
    )


def test_unauthorized_id_metadata_and_signed_url():
    # Invalid UUID
    _expect_http(lambda: main.get_media_metadata("not-uuid", user=FAKE_USER), 400)
    _expect_http(lambda: main.get_media_signed_url("not-uuid", user=FAKE_USER), 400)
    _expect_http(lambda: main.remove_media("not-uuid", user=FAKE_USER), 400)

    # Foreign/nonexistent media ID returns 404
    with patch.object(media_store.requests, "get", return_value=_make_response(200, [])):
        _expect_http(lambda: main.get_media_metadata(FAKE_MEDIA_ID, user=FAKE_USER), 404)
        _expect_http(lambda: main.get_media_signed_url(FAKE_MEDIA_ID, user=FAKE_USER), 404)

    # Successful metadata retrieval + signed URL (300s expiry)
    row = _fake_asset_row()
    with (
        patch.object(media_store.requests, "get", return_value=_make_response(200, [row])),
        patch.object(
            media_store.requests,
            "post",
            return_value=_make_response(200, {"signedURL": "/object/sign/user-media/abc?token=sig"}),
        ) as mock_post,
    ):
        meta = main.get_media_metadata(FAKE_MEDIA_ID, user=FAKE_USER)
        assert meta["media"]["id"] == FAKE_MEDIA_ID
        assert "storage_path" not in meta["media"]

        signed = main.get_media_signed_url(FAKE_MEDIA_ID, user=FAKE_USER)
        assert signed["expires_in"] == 300
        assert "/storage/v1/object/sign/user-media/abc?token=sig" in signed["signed_url"]
        assert mock_post.call_args.kwargs["json"] == {"expiresIn": 300}


def test_storage_failure_and_compensating_cleanup():
    jpg_bytes = _make_image_bytes("JPEG")

    # Storage upload fails -> DB insert never called
    with patch.object(media_store.requests, "post", return_value=_make_response(500, {"message": "fail"})) as mock_post:
        _expect_http(
            lambda: main.upload_media(
                file=_make_upload("photo.jpg", "image/jpeg", jpg_bytes),
                conversation_id=None,
                user=FAKE_USER,
            ),
            502,
        )
        assert mock_post.call_count == 1

    # DB insert fails -> compensating Storage delete is executed
    with (
        patch.object(media_store.requests, "post") as mock_post,
        patch.object(media_store.requests, "delete", return_value=_make_response(200)) as mock_del,
    ):
        mock_post.side_effect = [
            _make_response(200, {"Key": FAKE_STORAGE_PATH}),
            _make_response(500, {"message": "db down"}),
        ]
        _expect_http(
            lambda: main.upload_media(
                file=_make_upload("photo.jpg", "image/jpeg", jpg_bytes),
                conversation_id=None,
                user=FAKE_USER,
            ),
            502,
        )
        assert mock_del.call_count == 1
        assert f"/{FAKE_USER['id']}/" in mock_del.call_args.args[0]


def test_delete_success_and_partial_failure():
    row = _fake_asset_row()

    # Successful delete (Storage first, then DB row)
    with (
        patch.object(media_store.requests, "get", return_value=_make_response(200, [row])),
        patch.object(media_store.requests, "delete") as mock_del,
    ):
        mock_del.side_effect = [
            _make_response(200),
            _make_response(200, [{"id": FAKE_MEDIA_ID}]),
        ]
        res = main.remove_media(FAKE_MEDIA_ID, user=FAKE_USER)
        assert res == {"status": "deleted", "id": FAKE_MEDIA_ID}
        assert mock_del.call_count == 2

    # Storage delete fails -> DB delete NOT called (preserves retryability)
    with (
        patch.object(media_store.requests, "get", return_value=_make_response(200, [row])),
        patch.object(media_store.requests, "delete", return_value=_make_response(500)) as mock_del,
    ):
        err = _expect_http(lambda: main.remove_media(FAKE_MEDIA_ID, user=FAKE_USER), 502)
        assert "retry" in err.detail.lower()
        assert mock_del.call_count == 1

    # Storage delete succeeds, DB delete fails -> explicit partial-failure error
    with (
        patch.object(media_store.requests, "get", return_value=_make_response(200, [row])),
        patch.object(media_store.requests, "delete") as mock_del,
    ):
        mock_del.side_effect = [
            _make_response(200),
            _make_response(500),
        ]
        err = _expect_http(lambda: main.remove_media(FAKE_MEDIA_ID, user=FAKE_USER), 502)
        assert "metadata cleanup failed" in err.detail.lower()
        assert mock_del.call_count == 2


def test_storage_timeout_and_malformed_response():
    jpg_bytes = _make_image_bytes("JPEG")

    # Storage timeout
    with patch.object(media_store.requests, "post", side_effect=requests.Timeout("timeout")):
        err = _expect_http(
            lambda: main.upload_media(
                file=_make_upload("photo.jpg", "image/jpeg", jpg_bytes),
                conversation_id=None,
                user=FAKE_USER,
            ),
            502,
        )
        assert err.detail == "Media storage is temporarily unavailable."

    # Malformed Supabase DB JSON response
    with patch.object(media_store.requests, "get", return_value=_make_response(200, raw_text="{bad")):
        _expect_http(lambda: main.get_media_list(conversation_id=None, user=FAKE_USER), 502)


if __name__ == "__main__":
    test_successful_uploads_jpeg_png_webp()
    test_auth_conversation_and_validation_errors()
    test_unauthorized_id_metadata_and_signed_url()
    test_storage_failure_and_compensating_cleanup()
    test_delete_success_and_partial_failure()
    test_storage_timeout_and_malformed_response()
    print("ALL_MEDIA_API_TESTS_PASSED (6/6 groups)")
