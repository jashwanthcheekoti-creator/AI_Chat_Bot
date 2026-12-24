import asyncio
import io
import json
import sys
import uuid
from pathlib import Path
from unittest.mock import MagicMock, patch

import requests
from fastapi import HTTPException
from starlette.datastructures import Headers, UploadFile

sys.path.insert(0, str(Path(__file__).resolve().parent))

import document_store
import main
from auth import require_authenticated_user
from document_service import MAX_PDF_BYTES, MAX_TEXT_BYTES
from rate_limit import rate_limiter

FAKE_USER = {
    "id": "11111111-1111-1111-1111-111111111111",
    "email": "tester@example.com",
    "token": "fake-jwt-token-never-logged",
}
FAKE_DOC_ID = str(uuid.UUID("22222222-2222-2222-2222-222222222222"))


def _make_response(status_code: int, json_body=None, raw_text: str | None = None):
    resp = MagicMock(spec=requests.Response)
    resp.status_code = status_code
    if raw_text is not None:
        resp.content = raw_text.encode("utf-8")
        resp.json.side_effect = ValueError("Malformed JSON")
    elif json_body is not None:
        encoded = json.dumps(json_body).encode("utf-8")
        resp.content = encoded
        resp.json.return_value = json_body
    else:
        resp.content = b""
        resp.json.return_value = []
    return resp


def _make_upload(filename: str, content_type: str, data: bytes) -> UploadFile:
    return UploadFile(
        file=io.BytesIO(data),
        filename=filename,
        headers=Headers({"content-type": content_type}),
    )


def _make_text_pdf(text: str) -> bytes:
    escaped = text.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
    stream = f"BT /F1 12 Tf 72 720 Td ({escaped}) Tj ET".encode("latin-1")
    objects = [
        b"1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n",
        b"2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n",
        b"3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj\n",
        f"4 0 obj << /Length {len(stream)} >> stream\n".encode("ascii") + stream + b"\nendstream endobj\n",
        b"5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj\n",
    ]
    out = bytearray(b"%PDF-1.4\n")
    offsets = [0]
    for obj in objects:
        offsets.append(len(out))
        out.extend(obj)
    xref_pos = len(out)
    out.extend(f"xref\n0 {len(offsets)}\n0000000000 65535 f \n".encode("ascii"))
    for off in offsets[1:]:
        out.extend(f"{off:010d} 00000 n \n".encode("ascii"))
    out.extend(
        f"trailer << /Size {len(offsets)} /Root 1 0 R >>\nstartxref\n{xref_pos}\n%%EOF\n".encode("ascii")
    )
    return bytes(out)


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


def _fake_doc_row(filename: str, ext: str, mime: str, size: int, status: str = "ready", chunks: int = 1):
    return {
        "id": FAKE_DOC_ID,
        "conversation_id": None,
        "filename": filename,
        "extension": ext,
        "mime_type": mime,
        "size_bytes": size,
        "page_count": 1 if ext == ".pdf" else None,
        "row_count": 2 if ext == ".csv" else None,
        "chunk_count": chunks,
        "status": status,
        "created_at": "2026-12-25T00:00:00+00:00",
    }


def test_valid_uploads_all_formats():
    cases = [
        ("sample.pdf", "application/pdf", _make_text_pdf("Hello Phase 10D.2a PDF"), ".pdf"),
        ("notes.txt", "text/plain", b"Plain text notes for NEXUS AI.", ".txt"),
        ("readme.md", "text/markdown", b"# Heading\n\nMarkdown body content.", ".md"),
        ("data.csv", "text/csv", b"name,score\nAlice,95\nBob,88\n", ".csv"),
        ("cfg.json", "application/json", json.dumps({"ok": True}).encode("utf-8"), ".json"),
    ]

    for filename, mime, data, ext in cases:
        created = _fake_doc_row(filename, ext, mime, len(data), status="processing", chunks=0)
        ready = _fake_doc_row(filename, ext, mime, len(data), status="ready", chunks=1)
        with (
            patch.object(document_store.requests, "post") as mock_post,
            patch.object(document_store.requests, "patch") as mock_patch,
        ):
            mock_post.side_effect = [
                _make_response(201, [created]),
                _make_response(201),
            ]
            mock_patch.return_value = _make_response(200, [ready])

            result = asyncio.run(
                main.upload_document(
                    file=_make_upload(filename, mime, data),
                    conversation_id=None,
                    user=FAKE_USER,
                )
            )
            assert result["document"]["id"] == FAKE_DOC_ID
            assert result["document"]["status"] == "ready"
            # Ensure caller JWT was forwarded and timeout=8 used
            for call in mock_post.call_args_list:
                assert call.kwargs["headers"]["Authorization"] == f"Bearer {FAKE_USER['token']}"
                assert call.kwargs["timeout"] == 8
            assert mock_patch.call_args.kwargs["headers"]["Authorization"] == f"Bearer {FAKE_USER['token']}"
            assert mock_patch.call_args.kwargs["timeout"] == 8


def test_validation_rejections():
    rate_limiter.reset()
    # Invalid extension
    _expect_http(
        lambda: main.upload_document(
            file=_make_upload("malware.exe", "application/octet-stream", b"MZ"),
            conversation_id=None,
            user=FAKE_USER,
        ),
        400,
    )
    # Invalid MIME
    _expect_http(
        lambda: main.upload_document(
            file=_make_upload("notes.txt", "image/png", b"hello"),
            conversation_id=None,
            user=FAKE_USER,
        ),
        400,
    )
    # Malformed PDF
    _expect_http(
        lambda: main.upload_document(
            file=_make_upload("broken.pdf", "application/pdf", b"%PDF-1.4\ncorrupted"),
            conversation_id=None,
            user=FAKE_USER,
        ),
        400,
    )
    # Empty file
    _expect_http(
        lambda: main.upload_document(
            file=_make_upload("empty.txt", "text/plain", b""),
            conversation_id=None,
            user=FAKE_USER,
        ),
        400,
    )
    # Oversized text (>2 MB)
    _expect_http(
        lambda: main.upload_document(
            file=_make_upload("big.txt", "text/plain", b"a" * (MAX_TEXT_BYTES + 1)),
            conversation_id=None,
            user=FAKE_USER,
        ),
        413,
    )
    # Oversized PDF (>10 MB)
    _expect_http(
        lambda: main.upload_document(
            file=_make_upload("big.pdf", "application/pdf", b"%PDF-" + b"0" * MAX_PDF_BYTES),
            conversation_id=None,
            user=FAKE_USER,
        ),
        413,
    )
    # Invalid conversation_id format
    _expect_http(
        lambda: main.upload_document(
            file=_make_upload("notes.txt", "text/plain", b"hello"),
            conversation_id="abc",
            user=FAKE_USER,
        ),
        400,
    )
    # Inaccessible conversation_id rejected by RLS (42501)
    with patch.object(document_store.requests, "post") as mock_post:
        mock_post.return_value = _make_response(403, {"code": "42501", "message": "rls violation"})
        _expect_http(
            lambda: main.upload_document(
                file=_make_upload("notes.txt", "text/plain", b"hello"),
                conversation_id="999",
                user=FAKE_USER,
            ),
            400,
        )


def test_auth_uuid_and_foreign_access():
    # Missing Authorization header
    _expect_http(lambda: require_authenticated_user(authorization=None), 401)
    # Invalid UUID on GET / DELETE
    _expect_http(lambda: main.get_document_metadata("not-a-uuid", user=FAKE_USER), 400)
    _expect_http(lambda: main.remove_document("not-a-uuid", user=FAKE_USER), 400)

    # Foreign-user document GET/DELETE return 404 without leaking ownership
    with patch.object(document_store.requests, "get", return_value=_make_response(200, [])):
        err = _expect_http(lambda: main.get_document_metadata(FAKE_DOC_ID, user=FAKE_USER), 404)
        assert "not found" in err.detail.lower()

    with patch.object(document_store.requests, "delete", return_value=_make_response(200, [])):
        err = _expect_http(lambda: main.remove_document(FAKE_DOC_ID, user=FAKE_USER), 404)
        assert "not found" in err.detail.lower()


def test_list_get_delete_success():
    doc = _fake_doc_row("notes.txt", ".txt", "text/plain", 42)
    with patch.object(document_store.requests, "get", return_value=_make_response(200, [doc])) as mock_get:
        res = main.get_documents(conversation_id=7, user=FAKE_USER)
        assert len(res["documents"]) == 1
        assert mock_get.call_args.kwargs["params"]["conversation_id"] == "eq.7"

    with patch.object(document_store.requests, "get", return_value=_make_response(200, [doc])):
        res = main.get_document_metadata(FAKE_DOC_ID, user=FAKE_USER)
        assert res["document"]["id"] == FAKE_DOC_ID

    with patch.object(document_store.requests, "delete", return_value=_make_response(200, [{"id": FAKE_DOC_ID}])):
        res = main.remove_document(FAKE_DOC_ID, user=FAKE_USER)
        assert res == {"status": "deleted", "id": FAKE_DOC_ID}


def test_partial_chunk_failure_and_compensating_cleanup():
    rate_limiter.reset()
    created = _fake_doc_row("notes.txt", ".txt", "text/plain", 30, status="processing", chunks=0)
    # 1) Chunk insert fails, cleanup succeeds
    with (
        patch.object(document_store.requests, "post") as mock_post,
        patch.object(document_store.requests, "delete") as mock_del,
    ):
        mock_post.side_effect = [
            _make_response(201, [created]),
            _make_response(500, {"message": "db write failed"}),
        ]
        mock_del.return_value = _make_response(200, [{"id": FAKE_DOC_ID}])

        err = _expect_http(
            lambda: main.upload_document(
                file=_make_upload("notes.txt", "text/plain", b"Some text to chunk cleanly."),
                conversation_id=None,
                user=FAKE_USER,
            ),
            502,
        )
        assert mock_del.call_count == 1
        assert "cleanup" not in err.detail.lower()

    # 2) Chunk insert fails AND compensating cleanup fails
    with (
        patch.object(document_store.requests, "post") as mock_post,
        patch.object(document_store.requests, "delete") as mock_del,
    ):
        mock_post.side_effect = [
            _make_response(201, [created]),
            _make_response(500, {"message": "db write failed"}),
        ]
        mock_del.return_value = _make_response(500, {"message": "cleanup failed"})

        err = _expect_http(
            lambda: main.upload_document(
                file=_make_upload("notes.txt", "text/plain", b"Some text to chunk cleanly."),
                conversation_id=None,
                user=FAKE_USER,
            ),
            502,
        )
        assert mock_del.call_count == 1
        assert "cleanup" in err.detail.lower()


def test_timeout_and_malformed_responses():
    with patch.object(document_store.requests, "get", side_effect=requests.Timeout("timed out")):
        _expect_http(lambda: main.get_documents(conversation_id=None, user=FAKE_USER), 502)

    with patch.object(document_store.requests, "get", return_value=_make_response(200, raw_text="{bad json")):
        _expect_http(lambda: main.get_document_metadata(FAKE_DOC_ID, user=FAKE_USER), 502)


if __name__ == "__main__":
    test_valid_uploads_all_formats()
    test_validation_rejections()
    test_auth_uuid_and_foreign_access()
    test_list_get_delete_success()
    test_partial_chunk_failure_and_compensating_cleanup()
    test_timeout_and_malformed_responses()
    print("ALL_DOCUMENT_API_TESTS_PASSED (6/6 groups)")
