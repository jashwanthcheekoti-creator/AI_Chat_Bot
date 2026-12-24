import asyncio
import io
import logging
import sys
import wave
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

from fastapi import HTTPException
from starlette.datastructures import Headers, UploadFile

sys.path.insert(0, str(Path(__file__).resolve().parent))

import main
from auth import require_authenticated_user
from media.audio import (
    MAX_AUDIO_BYTES,
    AudioDurationError,
    AudioValidationError,
    detect_audio_signature,
    validate_audio_bytes,
)

FAKE_USER = {
    "id": "11111111-1111-1111-1111-111111111111",
    "email": "tester@example.com",
    "token": "fake-jwt-never-logged",
}


def _make_wav(duration_seconds: float = 1.0, sample_rate: int = 8000) -> bytes:
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(sample_rate)
        frames = int(duration_seconds * sample_rate)
        w.writeframes(b"\x00\x00" * frames)
    return buf.getvalue()


def _make_upload(filename: str, content_type: str, data: bytes) -> UploadFile:
    return UploadFile(
        file=io.BytesIO(data),
        filename=filename,
        headers=Headers({"content-type": content_type}),
    )


class _FakeRawRequest:
    def __init__(self, disconnected: bool = False):
        self._disconnected = disconnected

    async def is_disconnected(self) -> bool:
        return self._disconnected


def _expect_http(coro, expected_status: int):
    try:
        asyncio.run(coro)
        raise AssertionError(f"Expected HTTPException({expected_status})")
    except HTTPException as err:
        assert err.status_code == expected_status, (
            f"Expected {expected_status}, got {err.status_code}: {err.detail}"
        )
        return err


def _expect_exc(fn, exc_cls):
    try:
        fn()
        raise AssertionError(f"Expected {exc_cls.__name__}")
    except exc_cls:
        pass


def test_audio_signatures_and_validation():
    wav_bytes = _make_wav(1.5)
    v_wav = validate_audio_bytes(wav_bytes, declared_mime_type="audio/wav")
    assert v_wav.detected_format == "WAV"
    assert v_wav.mime_type == "audio/wav"
    assert v_wav.duration_seconds == 1.5

    # WebM EBML header
    webm_bytes = b"\x1a\x45\xdf\xa3\x9f\x42\x86\x81" + b"\x00" * 32
    v_webm = validate_audio_bytes(webm_bytes, declared_mime_type="audio/webm;codecs=opus")
    assert v_webm.detected_format == "WEBM"
    assert v_webm.mime_type == "audio/webm"
    assert v_webm.duration_seconds is None

    # OGG / MP3 / MP4 signatures
    assert detect_audio_signature(b"OggS\x00\x02" + b"\x00" * 16) == "OGG"
    assert detect_audio_signature(b"ID3\x03\x00" + b"\x00" * 16) == "MP3"
    assert detect_audio_signature(b"\xff\xfb\x90\x00" + b"\x00" * 16) == "MP3"
    assert detect_audio_signature(b"\x00\x00\x00\x18ftypM4A ") == "MP4"

    # MIME / signature mismatch
    _expect_exc(lambda: validate_audio_bytes(wav_bytes, declared_mime_type="audio/webm"), AudioValidationError)
    # Unsupported format (PDF)
    _expect_exc(lambda: validate_audio_bytes(b"%PDF-1.4\nfake", declared_mime_type="audio/wav"), AudioValidationError)
    # Unsupported MIME
    _expect_exc(lambda: validate_audio_bytes(wav_bytes, declared_mime_type="video/avi"), AudioValidationError)
    # Corrupt WAV header
    _expect_exc(lambda: validate_audio_bytes(b"RIFF\x10\x00\x00\x00WAVEjunk", declared_mime_type="audio/wav"), AudioValidationError)
    # Empty payload
    _expect_exc(lambda: validate_audio_bytes(b""), AudioValidationError)
    # Oversized (> 5 MB)
    _expect_exc(lambda: validate_audio_bytes(b"OggS" + b"\x00" * MAX_AUDIO_BYTES), AudioValidationError)
    # WAV > 120 seconds
    long_wav = _make_wav(121.0, sample_rate=1000)
    _expect_exc(lambda: validate_audio_bytes(long_wav, declared_mime_type="audio/wav"), AudioDurationError)


def test_transcribe_endpoint_and_security_isolation():
    wav_bytes = _make_wav(1.2)
    secret_transcript = "SuperSecretSpokenPhrase123"

    # Missing auth -> 401
    try:
        require_authenticated_user(authorization=None)
        raise AssertionError("Expected 401")
    except HTTPException as err:
        assert err.status_code == 401

    # Successful transcription: NO agent loop, NO tools, NO DB/Storage, NO logging of transcript
    mock_logs = []

    class _CaptureHandler(logging.Handler):
        def emit(self, record):
            mock_logs.append(self.format(record))

    cap = _CaptureHandler()
    logging.getLogger().addHandler(cap)
    try:
        with (
            patch.object(main.client.models, "generate_content", return_value=SimpleNamespace(text=secret_transcript)) as mock_gen,
            patch.object(main, "run_agent_stream") as mock_agent,
            patch.object(main, "insert_media_asset") if hasattr(main, "insert_media_asset") else patch.object(main, "list_media_assets") as mock_db,
        ):
            res = asyncio.run(
                main.transcribe_audio(
                    raw_request=_FakeRawRequest(),
                    file=_make_upload("voice.wav", "audio/wav", wav_bytes),
                    user=FAKE_USER,
                )
            )
            assert res == {
                "transcript": secret_transcript,
                "mime_type": "audio/wav",
                "duration_seconds": 1.2,
            }
            mock_agent.assert_not_called()
            mock_db.assert_not_called()
            # Verify NO tools/function_calling in Gemini config
            cfg = mock_gen.call_args.kwargs["config"]
            assert getattr(cfg, "tools", None) is None
    finally:
        logging.getLogger().removeHandler(cap)

    assert all(secret_transcript not in line for line in mock_logs)
    assert all(FAKE_USER["token"] not in line for line in mock_logs)

    # Empty transcript returns cleanly
    with patch.object(main.client.models, "generate_content", return_value=SimpleNamespace(text="   ")):
        res_empty = asyncio.run(
            main.transcribe_audio(
                raw_request=_FakeRawRequest(),
                file=_make_upload("silent.wav", "audio/wav", wav_bytes),
                user=FAKE_USER,
            )
        )
        assert res_empty["transcript"] == ""

    # Oversized upload -> 413
    _expect_http(
        main.transcribe_audio(
            raw_request=_FakeRawRequest(),
            file=_make_upload("big.webm", "audio/webm", b"\x1a\x45\xdf\xa3" + b"\x00" * MAX_AUDIO_BYTES),
            user=FAKE_USER,
        ),
        413,
    )

    # WAV > 120s -> 422
    _expect_http(
        main.transcribe_audio(
            raw_request=_FakeRawRequest(),
            file=_make_upload("long.wav", "audio/wav", _make_wav(121.0, sample_rate=1000)),
            user=FAKE_USER,
        ),
        422,
    )

    # Rate limit -> 429
    rate_err = RuntimeError("429 RESOURCE_EXHAUSTED rate limit")
    with patch.object(main.client.models, "generate_content", side_effect=rate_err):
        _expect_http(
            main.transcribe_audio(
                raw_request=_FakeRawRequest(),
                file=_make_upload("voice.wav", "audio/wav", wav_bytes),
                user=FAKE_USER,
            ),
            429,
        )

    # Timeout -> 504
    with patch.object(main.client.models, "generate_content", side_effect=TimeoutError("deadline exceeded")):
        _expect_http(
            main.transcribe_audio(
                raw_request=_FakeRawRequest(),
                file=_make_upload("voice.wav", "audio/wav", wav_bytes),
                user=FAKE_USER,
            ),
            504,
        )

    # Generic provider error -> 502 (does not leak internal text)
    with patch.object(main.client.models, "generate_content", side_effect=RuntimeError("internal secret detail")):
        err = _expect_http(
            main.transcribe_audio(
                raw_request=_FakeRawRequest(),
                file=_make_upload("voice.wav", "audio/wav", wav_bytes),
                user=FAKE_USER,
            ),
            502,
        )
        assert "internal secret detail" not in err.detail

    # Disconnected client before Gemini call skips generate_content
    with patch.object(main.client.models, "generate_content") as mock_gen:
        res_dc = asyncio.run(
            main.transcribe_audio(
                raw_request=_FakeRawRequest(disconnected=True),
                file=_make_upload("voice.wav", "audio/wav", wav_bytes),
                user=FAKE_USER,
            )
        )
        assert res_dc["transcript"] == ""
        mock_gen.assert_not_called()


if __name__ == "__main__":
    test_audio_signatures_and_validation()
    test_transcribe_endpoint_and_security_isolation()
    print("ALL_AUDIO_TESTS_PASSED (2/2 groups)")
