import io
import wave
from dataclasses import dataclass

MAX_AUDIO_BYTES = 5 * 1024 * 1024  # 5 MB
MAX_AUDIO_DURATION_SECONDS = 120.0  # 2 minutes

SUPPORTED_AUDIO_MIMES = {
    "audio/wav",
    "audio/x-wav",
    "audio/wave",
    "audio/webm",
    "audio/ogg",
    "audio/mpeg",
    "audio/mp3",
    "audio/mp4",
    "audio/x-m4a",
    "audio/m4a",
}

_CANONICAL_MIME = {
    "WAV": "audio/wav",
    "WEBM": "audio/webm",
    "OGG": "audio/ogg",
    "MP3": "audio/mpeg",
    "MP4": "audio/mp4",
}

_DECLARED_TO_FORMAT = {
    "audio/wav": "WAV",
    "audio/x-wav": "WAV",
    "audio/wave": "WAV",
    "audio/webm": "WEBM",
    "audio/ogg": "OGG",
    "audio/mpeg": "MP3",
    "audio/mp3": "MP3",
    "audio/mp4": "MP4",
    "audio/x-m4a": "MP4",
    "audio/m4a": "MP4",
}


class AudioValidationError(ValueError):
    """Raised when uploaded audio is empty, corrupt, spoofed, or unsupported."""


class AudioDurationError(AudioValidationError):
    """Raised when audio duration is invalid or exceeds MAX_AUDIO_DURATION_SECONDS."""


@dataclass(frozen=True)
class ValidatedAudio:
    detected_format: str
    mime_type: str
    size_bytes: int
    duration_seconds: float | None
    data: bytes


def detect_audio_signature(data: bytes) -> str | None:
    """
    Detect audio container format from leading magic bytes only.
    Returns 'WAV', 'WEBM', 'OGG', 'MP3', 'MP4', or None if unrecognized.
    """
    if len(data) < 4:
        return None
    # WAV: RIFF....WAVE
    if len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WAVE":
        return "WAV"
    # WebM / Matroska EBML header
    if data[:4] == b"\x1a\x45\xdf\xa3":
        return "WEBM"
    # OGG container
    if data[:4] == b"OggS":
        return "OGG"
    # MP3 with ID3v2 header or MPEG audio frame sync
    if data[:3] == b"ID3":
        return "MP3"
    if data[0] == 0xFF and (data[1] & 0xE0) == 0xE0:
        return "MP3"
    # MP4 / M4A ISO BMFF container (ftyp box at offset 4)
    if len(data) >= 12 and data[4:8] == b"ftyp":
        return "MP4"
    return None


def _inspect_wav_duration(data: bytes) -> float:
    """
    Parse WAV headers using Python's standard-library wave module.
    Rejects malformed headers, zero-length streams, and durations > 120 seconds.
    """
    buf = io.BytesIO(data)
    try:
        with wave.open(buf, "rb") as wav_file:
            frame_rate = wav_file.getframerate()
            frame_count = wav_file.getnframes()
            channels = wav_file.getnchannels()
            sample_width = wav_file.getsampwidth()
            if frame_rate <= 0 or channels <= 0 or sample_width <= 0 or frame_count <= 0:
                raise AudioDurationError("WAV audio contains invalid or empty stream metadata.")
            duration = float(frame_count) / float(frame_rate)
    except AudioDurationError:
        raise
    except (wave.Error, EOFError, ValueError, OSError) as err:
        raise AudioValidationError("Unable to parse WAV audio header.") from err
    finally:
        buf.close()

    if duration > MAX_AUDIO_DURATION_SECONDS:
        raise AudioDurationError(
            f"Audio exceeds the maximum allowed duration ({int(MAX_AUDIO_DURATION_SECONDS)} seconds)."
        )
    return round(duration, 2)


def validate_audio_bytes(
    data: bytes,
    *,
    declared_mime_type: str | None = None,
    max_bytes: int = MAX_AUDIO_BYTES,
    max_duration_seconds: float = MAX_AUDIO_DURATION_SECONDS,
) -> ValidatedAudio:
    """
    Validate ephemeral audio bytes against magic-byte signatures, optional
    declared MIME type, size limit, and (for WAV) exact header duration.

    LIMITATION: Duration for compressed formats (WEBM, OGG, MP3, MP4) cannot be
    determined reliably without decoding/FFmpeg. Size limit (5 MB) does NOT
    strictly guarantee duration for very low-bitrate encodings; duration_seconds
    is returned as None for those formats.
    """
    if not isinstance(data, (bytes, bytearray)):
        raise AudioValidationError("Invalid audio payload.")

    raw = bytes(data)
    size_bytes = len(raw)
    if size_bytes == 0:
        raise AudioValidationError("Uploaded audio is empty.")
    if size_bytes > max_bytes:
        limit_mb = max(1, max_bytes // (1024 * 1024))
        raise AudioValidationError(
            f"Audio exceeds the maximum allowed size ({limit_mb} MB)."
        )

    detected_format = detect_audio_signature(raw)
    if detected_format is None:
        raise AudioValidationError(
            "Unsupported or invalid audio format. Allowed formats: WAV, WebM, OGG, MP3, MP4."
        )

    if declared_mime_type is not None:
        base_mime = declared_mime_type.split(";", 1)[0].strip().lower()
        if base_mime and base_mime != "application/octet-stream":
            expected_format = _DECLARED_TO_FORMAT.get(base_mime)
            if expected_format is None:
                raise AudioValidationError(
                    "Unsupported audio MIME type. Allowed formats: WAV, WebM, OGG, MP3, MP4."
                )
            if expected_format != detected_format:
                raise AudioValidationError(
                    "Audio content does not match its declared MIME type."
                )

    duration_seconds: float | None = None
    if detected_format == "WAV":
        duration_seconds = _inspect_wav_duration(raw)
        if duration_seconds > max_duration_seconds:
            raise AudioDurationError(
                f"Audio exceeds the maximum allowed duration ({int(max_duration_seconds)} seconds)."
            )

    return ValidatedAudio(
        detected_format=detected_format,
        mime_type=_CANONICAL_MIME[detected_format],
        size_bytes=size_bytes,
        duration_seconds=duration_seconds,
        data=raw,
    )
