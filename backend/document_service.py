import csv
import io
import json
import math
import os
import re
from dataclasses import dataclass, field
from typing import Any

from pypdf import PdfReader
from pypdf.errors import PdfReadError

# ---------------------------------------------------------------------------
# Audited Limits (Phase 10D.1)
# ---------------------------------------------------------------------------

MAX_PDF_BYTES = 10 * 1024 * 1024  # 10 MB
MAX_TEXT_BYTES = 2 * 1024 * 1024  # 2 MB
MAX_PDF_PAGES = 100
MAX_CSV_ROWS = 5000
MAX_JSON_DEPTH = 20
MAX_EXTRACTED_CHARS = 500_000
MAX_CHUNKS = 400
TARGET_CHUNK_TOKENS = 500
CHUNK_OVERLAP_TOKENS = 60
CHARS_PER_TOKEN = 3.5

ALLOWED_EXTENSIONS = {".pdf", ".txt", ".md", ".csv", ".json"}

_ALLOWED_MIME_BY_EXT: dict[str, set[str]] = {
    ".pdf": {"application/pdf", "application/octet-stream", ""},
    ".txt": {"text/plain", "application/octet-stream", ""},
    ".md": {"text/markdown", "text/x-markdown", "text/plain", "application/octet-stream", ""},
    ".csv": {"text/csv", "application/csv", "application/vnd.ms-excel", "text/plain", "application/octet-stream", ""},
    ".json": {"application/json", "text/json", "text/plain", "application/octet-stream", ""},
}

_CONTROL_CHARS_RE = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")
_MULTI_SPACE_RE = re.compile(r"[ \t]{2,}")
_MULTI_NEWLINE_RE = re.compile(r"\n{3,}")


class DocumentValidationError(ValueError):
    """Raised when an uploaded document fails validation or safe extraction."""


@dataclass(frozen=True)
class DocumentChunk:
    chunk_index: int
    content: str
    token_estimate: int
    page_number: int | None = None


@dataclass(frozen=True)
class ProcessedDocument:
    filename: str
    extension: str
    mime_type: str
    size_bytes: int
    page_count: int | None
    row_count: int | None
    chunks: list[DocumentChunk] = field(default_factory=list)


def estimate_tokens(text: str) -> int:
    if not text:
        return 0
    return math.ceil(len(text) / CHARS_PER_TOKEN)


def sanitize_filename(raw_filename: str) -> str:
    """
    Strip directory components and unsafe characters. Never used as a disk path.
    """
    if not isinstance(raw_filename, str):
        raise DocumentValidationError("Invalid filename.")
    # Defeat both POSIX and Windows path traversal
    base = raw_filename.replace("\\", "/").split("/")[-1]
    base = _CONTROL_CHARS_RE.sub("", base).strip()
    if not base or base in (".", ".."):
        raise DocumentValidationError("Invalid filename.")
    return base[:255]


def normalize_text(text: str) -> str:
    if not text:
        return ""
    cleaned = text.replace("\r\n", "\n").replace("\r", "\n")
    cleaned = _CONTROL_CHARS_RE.sub("", cleaned)
    cleaned = _MULTI_SPACE_RE.sub(" ", cleaned)
    cleaned = _MULTI_NEWLINE_RE.sub("\n\n", cleaned)
    return cleaned.strip()


def _decode_text_strict(data: bytes) -> str:
    if b"\x00" in data:
        raise DocumentValidationError("File contains binary null bytes and is not valid text.")
    try:
        return data.decode("utf-8")
    except UnicodeDecodeError as err:
        raise DocumentValidationError("File must be valid UTF-8 encoded text.") from err


def _check_json_depth(value: Any, max_depth: int, current_depth: int = 1) -> None:
    if current_depth > max_depth:
        raise DocumentValidationError(
            f"JSON nesting exceeds the maximum allowed depth ({max_depth})."
        )
    if isinstance(value, dict):
        for child in value.values():
            _check_json_depth(child, max_depth, current_depth + 1)
    elif isinstance(value, list):
        for item in value:
            _check_json_depth(item, max_depth, current_depth + 1)


def _extract_pdf_pages(data: bytes) -> tuple[list[tuple[int, str]], int]:
    if not data.startswith(b"%PDF-"):
        raise DocumentValidationError("File signature does not match a valid PDF document.")

    buffer = io.BytesIO(data)
    try:
        reader = PdfReader(buffer)
        if reader.is_encrypted:
            raise DocumentValidationError("Encrypted PDF documents are not supported.")

        page_count = len(reader.pages)
        if page_count == 0:
            raise DocumentValidationError("PDF document contains no pages.")
        if page_count > MAX_PDF_PAGES:
            raise DocumentValidationError(
                f"PDF exceeds the maximum allowed page count ({MAX_PDF_PAGES})."
            )

        extracted: list[tuple[int, str]] = []
        total_chars = 0
        for idx, page in enumerate(reader.pages, start=1):
            raw = page.extract_text() or ""
            norm = normalize_text(raw)
            if not norm:
                continue
            total_chars += len(norm)
            if total_chars > MAX_EXTRACTED_CHARS:
                remaining = MAX_EXTRACTED_CHARS - (total_chars - len(norm))
                if remaining > 0:
                    extracted.append((idx, norm[:remaining]))
                break
            extracted.append((idx, norm))

        if not extracted:
            raise DocumentValidationError(
                "No selectable text was found in this PDF (it may be scanned or image-only)."
            )
        return extracted, page_count
    except DocumentValidationError:
        raise
    except (PdfReadError, ValueError, KeyError, IndexError, TypeError) as err:
        raise DocumentValidationError("Unable to read PDF document (file may be malformed).") from err
    finally:
        buffer.close()


def _extract_csv(data: bytes) -> tuple[str, int]:
    text = _decode_text_strict(data)
    reader = csv.reader(io.StringIO(text))
    lines: list[str] = []
    row_count = 0
    total_chars = 0

    try:
        for row in reader:
            row_count += 1
            if row_count > MAX_CSV_ROWS + 1:  # +1 allows header + MAX_CSV_ROWS data rows
                raise DocumentValidationError(
                    f"CSV exceeds the maximum allowed row count ({MAX_CSV_ROWS})."
                )
            formatted = " | ".join(cell.strip() for cell in row)
            if not formatted.strip(" |"):
                continue
            total_chars += len(formatted) + 1
            if total_chars > MAX_EXTRACTED_CHARS:
                break
            lines.append(formatted)
    except csv.Error as err:
        raise DocumentValidationError("CSV file structure is invalid.") from err

    if not lines:
        raise DocumentValidationError("CSV file contains no readable content.")
    return normalize_text("\n".join(lines)), max(0, row_count - 1)


def _extract_json(data: bytes) -> str:
    text = _decode_text_strict(data)
    try:
        parsed = json.loads(text)
    except (json.JSONDecodeError, RecursionError) as err:
        raise DocumentValidationError("JSON file is malformed.") from err

    _check_json_depth(parsed, MAX_JSON_DEPTH)
    pretty = json.dumps(parsed, indent=2, ensure_ascii=False)
    if len(pretty) > MAX_EXTRACTED_CHARS:
        pretty = pretty[:MAX_EXTRACTED_CHARS]
    return normalize_text(pretty)


def chunk_text(
    text: str,
    target_tokens: int = TARGET_CHUNK_TOKENS,
    overlap_tokens: int = CHUNK_OVERLAP_TOKENS,
    start_index: int = 0,
    page_number: int | None = None,
    max_chunks: int = MAX_CHUNKS,
) -> list[DocumentChunk]:
    """
    Split normalized text into bounded chunks (~500 tokens) with controlled overlap.
    """
    cleaned = normalize_text(text)
    if not cleaned:
        return []

    target_chars = max(120, int(target_tokens * CHARS_PER_TOKEN))
    overlap_chars = max(0, min(int(overlap_tokens * CHARS_PER_TOKEN), target_chars // 2))
    step_chars = max(60, target_chars - overlap_chars)

    chunks: list[DocumentChunk] = []
    pos = 0
    length = len(cleaned)
    idx = start_index

    while pos < length and len(chunks) < max_chunks:
        end = min(length, pos + target_chars)
        if end < length:
            split_at = cleaned.rfind("\n", pos + step_chars // 2, end)
            if split_at == -1:
                split_at = cleaned.rfind(" ", pos + step_chars // 2, end)
            if split_at != -1 and split_at > pos:
                end = split_at

        piece = cleaned[pos:end].strip()
        if piece:
            chunks.append(
                DocumentChunk(
                    chunk_index=idx,
                    content=piece,
                    token_estimate=estimate_tokens(piece),
                    page_number=page_number,
                )
            )
            idx += 1

        if end >= length:
            break
        pos = max(pos + 1, end - overlap_chars)

    return chunks


def process_document_bytes(
    *,
    filename: str,
    content_type: str | None,
    data: bytes,
) -> ProcessedDocument:
    """
    Validate, extract, normalize, and chunk an uploaded document strictly in memory.
    Never writes to disk and never includes raw document contents in error messages.
    """
    if not isinstance(data, (bytes, bytearray)):
        raise DocumentValidationError("Invalid file payload.")

    raw_bytes = bytes(data)
    size_bytes = len(raw_bytes)
    if size_bytes == 0:
        raise DocumentValidationError("Uploaded file is empty.")

    safe_name = sanitize_filename(filename)
    ext = os.path.splitext(safe_name)[1].lower()
    if ext not in ALLOWED_EXTENSIONS:
        raise DocumentValidationError(
            "Unsupported file type. Allowed formats: PDF, TXT, MD, CSV, JSON."
        )

    norm_mime = (content_type or "").split(";", 1)[0].strip().lower()
    if norm_mime not in _ALLOWED_MIME_BY_EXT[ext]:
        raise DocumentValidationError("File MIME type does not match its extension.")

    max_size = MAX_PDF_BYTES if ext == ".pdf" else MAX_TEXT_BYTES
    if size_bytes > max_size:
        limit_mb = max_size // (1024 * 1024)
        raise DocumentValidationError(
            f"File exceeds the maximum allowed size ({limit_mb} MB for {ext.upper()})."
        )

    page_count: int | None = None
    row_count: int | None = None
    chunks: list[DocumentChunk] = []

    if ext == ".pdf":
        pages, page_count = _extract_pdf_pages(raw_bytes)
        for page_num, page_text in pages:
            remaining = MAX_CHUNKS - len(chunks)
            if remaining <= 0:
                break
            page_chunks = chunk_text(
                page_text,
                start_index=len(chunks),
                page_number=page_num,
                max_chunks=remaining,
            )
            chunks.extend(page_chunks)
    elif ext == ".csv":
        csv_text, row_count = _extract_csv(raw_bytes)
        chunks = chunk_text(csv_text)
    elif ext == ".json":
        json_text = _extract_json(raw_bytes)
        chunks = chunk_text(json_text)
    else:
        # Reject PDF binary masquerading as .txt/.md
        if raw_bytes.startswith(b"%PDF-"):
            raise DocumentValidationError("File content does not match a plain text document.")
        text = normalize_text(_decode_text_strict(raw_bytes))
        if not text:
            raise DocumentValidationError("Uploaded document contains no readable text.")
        chunks = chunk_text(text)

    if not chunks:
        raise DocumentValidationError("No readable text chunks could be extracted.")

    resolved_mime = norm_mime or {
        ".pdf": "application/pdf",
        ".txt": "text/plain",
        ".md": "text/markdown",
        ".csv": "text/csv",
        ".json": "application/json",
    }[ext]

    return ProcessedDocument(
        filename=safe_name,
        extension=ext,
        mime_type=resolved_mime,
        size_bytes=size_bytes,
        page_count=page_count,
        row_count=row_count,
        chunks=chunks,
    )
