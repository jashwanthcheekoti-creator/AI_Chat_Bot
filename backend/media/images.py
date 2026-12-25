import io
import threading
import warnings
from dataclasses import dataclass

from PIL import Image, ImageOps, UnidentifiedImageError

DEFAULT_MAX_DIMENSION = 1536
DEFAULT_MAX_PIXELS = 25_000_000  # 25 megapixels
MAX_IMAGE_BYTES = 5 * 1024 * 1024  # 5 MB
IMAGE_PROCESSING_CONCURRENCY = 2
IMAGE_PROCESSING_QUEUE_TIMEOUT_SECONDS = 15.0

_IMAGE_PROCESSING_SEMAPHORE = threading.BoundedSemaphore(IMAGE_PROCESSING_CONCURRENCY)

SUPPORTED_FORMATS = {"JPEG", "PNG", "WEBP"}
SUPPORTED_INPUT_MIMES = {"image/jpeg", "image/png", "image/webp"}

# Apply global defense-in-depth decompression bomb ceiling
Image.MAX_IMAGE_PIXELS = DEFAULT_MAX_PIXELS


class ImageValidationError(ValueError):
    """Raised when uploaded image bytes fail security, format, or integrity checks."""


class ImageProcessingBusyError(RuntimeError):
    """Raised when image processing capacity is temporarily saturated."""


@dataclass(frozen=True)
class ProcessedImage:
    detected_format: str
    output_mime_type: str
    original_width: int
    original_height: int
    processed_width: int
    processed_height: int
    processed_bytes: bytes
    resized: bool


def detect_image_signature(data: bytes) -> str | None:
    """
    Inspect leading magic bytes without trusting filename extensions or client MIME types.
    Returns 'JPEG', 'PNG', 'WEBP', or None if unrecognized.
    """
    if len(data) >= 3 and data[:3] == b"\xff\xd8\xff":
        return "JPEG"
    if len(data) >= 8 and data[:8] == b"\x89PNG\r\n\x1a\n":
        return "PNG"
    if len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "WEBP"
    return None


def _has_alpha_channel(img: Image.Image) -> bool:
    if img.mode in ("RGBA", "LA", "PA"):
        return True
    if img.mode == "P" and "transparency" in img.info:
        return True
    return False


def _strip_and_encode(img: Image.Image, *, preserve_alpha: bool) -> tuple[bytes, str]:
    """
    Re-encode strictly from raw pixel data into a fresh image container so
    EXIF, GPS, XMP, ICC, and arbitrary metadata chunks are stripped.
    """
    out = io.BytesIO()
    if preserve_alpha:
        clean = img.convert("RGBA") if img.mode != "RGBA" else img
        # Create a brand-new image with no .info / metadata dictionary
        stripped = Image.new("RGBA", clean.size)
        stripped.paste(clean)
        try:
            stripped.save(out, format="PNG", optimize=True)
            return out.getvalue(), "image/png"
        finally:
            stripped.close()
            if clean is not img:
                clean.close()
    else:
        clean = img.convert("RGB") if img.mode != "RGB" else img
        stripped = Image.new("RGB", clean.size)
        stripped.paste(clean)
        try:
            stripped.save(out, format="JPEG", quality=88, optimize=True)
            return out.getvalue(), "image/jpeg"
        finally:
            stripped.close()
            if clean is not img:
                clean.close()


def process_image_bytes(
    data: bytes,
    *,
    declared_mime_type: str | None = None,
    max_bytes: int = MAX_IMAGE_BYTES,
    max_dimension: int = DEFAULT_MAX_DIMENSION,
    max_pixels: int = DEFAULT_MAX_PIXELS,
    queue_timeout_seconds: float = IMAGE_PROCESSING_QUEUE_TIMEOUT_SECONDS,
) -> ProcessedImage:
    """
    Validate, orient, resize (max 1536px preserving aspect ratio), strip metadata,
    and safely re-encode JPEG, PNG, or static WEBP bytes.

    Acquires a bounded process-wide semaphore before decoding/allocation and
    raises ImageProcessingBusyError if capacity cannot be acquired in time.
    Does not mutate the caller's bytes and never includes internal exception details
    in raised ImageValidationError messages.
    """
    if not isinstance(data, (bytes, bytearray)):
        raise ImageValidationError("Invalid image payload.")

    raw = bytes(data)
    if not raw:
        raise ImageValidationError("Uploaded image is empty.")
    if len(raw) > max_bytes:
        limit_mb = max(1, max_bytes // (1024 * 1024))
        raise ImageValidationError(
            f"Image exceeds the maximum allowed size ({limit_mb} MB)."
        )

    # Optional declared MIME check (defense-in-depth; never trusted alone)
    if declared_mime_type is not None:
        norm_mime = declared_mime_type.split(";", 1)[0].strip().lower()
        if norm_mime and norm_mime != "application/octet-stream" and norm_mime not in SUPPORTED_INPUT_MIMES:
            raise ImageValidationError(
                "Unsupported image MIME type. Allowed types: JPEG, PNG, WEBP."
            )

    sig_format = detect_image_signature(raw)
    if sig_format is None:
        raise ImageValidationError(
            "Unsupported or invalid image format. Allowed formats: JPEG, PNG, WEBP."
        )

    acquired = _IMAGE_PROCESSING_SEMAPHORE.acquire(timeout=queue_timeout_seconds)
    if not acquired:
        raise ImageProcessingBusyError(
            "Image processing is temporarily busy. Please retry in a few seconds."
        )

    buffer: io.BytesIO | None = None
    opened: Image.Image | None = None
    transposed: Image.Image | None = None
    working: Image.Image | None = None

    try:
        buffer = io.BytesIO(raw)
        with warnings.catch_warnings():
            warnings.simplefilter("error", Image.DecompressionBombWarning)
            opened = Image.open(buffer)

            decoded_format = (opened.format or "").upper()
            if decoded_format not in SUPPORTED_FORMATS:
                raise ImageValidationError(
                    "Unsupported image format. Allowed formats: JPEG, PNG, WEBP."
                )
            if decoded_format != sig_format:
                raise ImageValidationError(
                    "Image content does not match its file signature."
                )

            if getattr(opened, "is_animated", False) or getattr(opened, "n_frames", 1) > 1:
                raise ImageValidationError(
                    "Animated images are not supported. Please upload a static JPEG, PNG, or WEBP image."
                )

            orig_w, orig_h = opened.size
            if orig_w <= 0 or orig_h <= 0:
                raise ImageValidationError("Image has invalid dimensions.")
            if orig_w * orig_h > max_pixels:
                raise ImageValidationError(
                    "Image pixel dimensions exceed the maximum allowed limit."
                )

            # Force full decode to reject truncated/corrupt payloads immediately
            opened.load()

            # Reject animated images detected only after decoding
            if getattr(opened, "is_animated", False) or getattr(opened, "n_frames", 1) > 1:
                raise ImageValidationError(
                    "Animated images are not supported. Please upload a static JPEG, PNG, or WEBP image."
                )

            transposed = ImageOps.exif_transpose(opened)
            working = transposed if transposed is not None else opened
            oriented_w, oriented_h = working.size

            if oriented_w * oriented_h > max_pixels:
                raise ImageValidationError(
                    "Image pixel dimensions exceed the maximum allowed limit."
                )

            preserve_alpha = _has_alpha_channel(working)
            resized = False
            if oriented_w > max_dimension or oriented_h > max_dimension:
                working.thumbnail(
                    (max_dimension, max_dimension),
                    Image.Resampling.LANCZOS,
                )
                resized = True

            proc_w, proc_h = working.size
            processed_bytes, output_mime = _strip_and_encode(
                working,
                preserve_alpha=preserve_alpha,
            )

            return ProcessedImage(
                detected_format=decoded_format,
                output_mime_type=output_mime,
                original_width=oriented_w,
                original_height=oriented_h,
                processed_width=proc_w,
                processed_height=proc_h,
                processed_bytes=processed_bytes,
                resized=resized,
            )
    except ImageValidationError:
        raise
    except (Image.DecompressionBombError, Image.DecompressionBombWarning) as err:
        raise ImageValidationError(
            "Image pixel dimensions exceed the maximum allowed limit."
        ) from err
    except (UnidentifiedImageError, OSError, SyntaxError, ValueError) as err:
        raise ImageValidationError(
            "Unable to decode image (file may be corrupt or unsupported)."
        ) from err
    finally:
        if transposed is not None and transposed is not opened:
            transposed.close()
        if opened is not None:
            opened.close()
        if buffer is not None:
            buffer.close()
        if acquired:
            _IMAGE_PROCESSING_SEMAPHORE.release()
