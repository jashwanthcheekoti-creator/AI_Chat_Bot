import io
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from pypdf import PdfWriter

from document_service import (
    MAX_CSV_ROWS,
    MAX_JSON_DEPTH,
    MAX_PDF_BYTES,
    MAX_TEXT_BYTES,
    DocumentValidationError,
    chunk_text,
    process_document_bytes,
    sanitize_filename,
)


def _make_blank_pdf(pages: int = 1, password: str | None = None) -> bytes:
    writer = PdfWriter()
    for _ in range(pages):
        writer.add_blank_page(width=612, height=792)
    if password:
        writer.encrypt(password)
    buf = io.BytesIO()
    writer.write(buf)
    return buf.getvalue()


def _make_text_pdf(text: str) -> bytes:
    # Minimal valid single-page PDF with Helvetica text stream (no extra deps)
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


def _assert_raises_validation(fn):
    try:
        fn()
        raise AssertionError("Expected DocumentValidationError")
    except DocumentValidationError:
        pass


def test_valid_formats():
    # TXT
    txt = process_document_bytes(filename="notes.txt", content_type="text/plain", data=b"Hello world from NEXUS.")
    assert txt.extension == ".txt" and txt.page_count is None and len(txt.chunks) == 1

    # Markdown
    md = process_document_bytes(filename="guide.md", content_type="text/markdown", data=b"# Title\n\nSome markdown body.")
    assert md.extension == ".md" and "Title" in md.chunks[0].content

    # CSV
    csv_doc = process_document_bytes(
        filename="data.csv",
        content_type="text/csv",
        data=b"name,score\nAlice,95\nBob,88\n",
    )
    assert csv_doc.extension == ".csv" and csv_doc.row_count == 2
    assert "Alice | 95" in csv_doc.chunks[0].content

    # JSON
    js = process_document_bytes(
        filename="cfg.json",
        content_type="application/json",
        data=json.dumps({"project": "NEXUS", "phase": "10D.1"}).encode("utf-8"),
    )
    assert js.extension == ".json" and "NEXUS" in js.chunks[0].content

    # PDF with real text
    pdf_bytes = _make_text_pdf("Hello PDF intelligence test")
    pdf = process_document_bytes(filename="sample.pdf", content_type="application/pdf", data=pdf_bytes)
    assert pdf.extension == ".pdf" and pdf.page_count == 1
    assert pdf.chunks[0].page_number == 1
    assert "Hello PDF intelligence test" in pdf.chunks[0].content


def test_invalid_types_and_signatures():
    _assert_raises_validation(lambda: process_document_bytes(filename="evil.exe", content_type="application/octet-stream", data=b"MZ"))
    _assert_raises_validation(lambda: process_document_bytes(filename="fake.pdf", content_type="application/pdf", data=b"not a pdf"))
    _assert_raises_validation(lambda: process_document_bytes(filename="fake.txt", content_type="text/plain", data=b"%PDF-1.4\nfake"))
    _assert_raises_validation(lambda: process_document_bytes(filename="wrong.txt", content_type="image/png", data=b"hello"))
    _assert_raises_validation(lambda: process_document_bytes(filename="empty.txt", content_type="text/plain", data=b""))


def test_oversized_files():
    _assert_raises_validation(
        lambda: process_document_bytes(filename="huge.txt", content_type="text/plain", data=b"a" * (MAX_TEXT_BYTES + 1))
    )
    _assert_raises_validation(
        lambda: process_document_bytes(filename="huge.pdf", content_type="application/pdf", data=b"%PDF-" + b"0" * MAX_PDF_BYTES)
    )


def test_pdf_edge_cases():
    # Malformed PDF
    _assert_raises_validation(
        lambda: process_document_bytes(filename="bad.pdf", content_type="application/pdf", data=b"%PDF-1.4\ncorrupted garbage")
    )
    # Encrypted PDF
    enc = _make_blank_pdf(1, password="secret")
    _assert_raises_validation(
        lambda: process_document_bytes(filename="enc.pdf", content_type="application/pdf", data=enc)
    )
    # Image-only / blank PDF (no selectable text)
    blank = _make_blank_pdf(1)
    _assert_raises_validation(
        lambda: process_document_bytes(filename="scan.pdf", content_type="application/pdf", data=blank)
    )


def test_encoding_csv_json_limits():
    # Invalid UTF-8
    _assert_raises_validation(
        lambda: process_document_bytes(filename="bin.txt", content_type="text/plain", data=b"\xff\xfe\xfa")
    )
    # Null bytes
    _assert_raises_validation(
        lambda: process_document_bytes(filename="null.txt", content_type="text/plain", data=b"abc\x00def")
    )
    # CSV row limit
    rows = ["col"] + [f"row{i}" for i in range(MAX_CSV_ROWS + 5)]
    _assert_raises_validation(
        lambda: process_document_bytes(filename="many.csv", content_type="text/csv", data="\n".join(rows).encode("utf-8"))
    )
    # JSON depth limit
    nested = "{" * (MAX_JSON_DEPTH + 3) + '"k":1' + "}" * (MAX_JSON_DEPTH + 3)
    _assert_raises_validation(
        lambda: process_document_bytes(filename="deep.json", content_type="application/json", data=nested.encode("utf-8"))
    )
    # Malformed JSON
    _assert_raises_validation(
        lambda: process_document_bytes(filename="bad.json", content_type="application/json", data=b"{not json")
    )


def test_chunking_overlap_and_filename_sanitization():
    long_text = " ".join(f"word{i}" for i in range(1500))
    chunks = chunk_text(long_text, target_tokens=200, overlap_tokens=30)
    assert len(chunks) >= 3
    assert chunks[0].chunk_index == 0
    assert chunks[1].chunk_index == 1
    # Verify overlap exists between consecutive chunks
    tail_word = chunks[0].content.split()[-1]
    assert tail_word in chunks[1].content

    assert sanitize_filename("../../etc/passwd") == "passwd"
    assert sanitize_filename("C:\\Users\\test\\report.pdf") == "report.pdf"


def test_sql_migration_hardening():
    sql = (
        Path(__file__).resolve().parent.parent
        / "supabase"
        / "migrations"
        / "20261225_phase10d_documents.sql"
    ).read_text(encoding="utf-8")
    assert "CREATE TABLE IF NOT EXISTS public.documents" in sql
    assert "CREATE TABLE IF NOT EXISTS public.document_chunks" in sql
    assert "ON DELETE CASCADE" in sql
    assert "REVOKE ALL ON TABLE public.documents FROM anon;" in sql
    assert "REVOKE ALL ON TABLE public.document_chunks FROM anon;" in sql
    assert "REVOKE ALL ON FUNCTION public.search_user_document_chunks(text, uuid[], integer) FROM anon;" in sql
    assert "SECURITY INVOKER" in sql
    assert "SET search_path = ''" in sql
    assert "pg_catalog.coalesce" not in sql
    assert "pg_catalog.least" not in sql
    assert "pg_catalog.greatest" not in sql
    assert "CONSTRAINT documents_id_user_id_key UNIQUE (id, user_id)" in sql
    assert "FOREIGN KEY (document_id, user_id)" in sql
    assert "REFERENCES public.documents(id, user_id)" in sql
    assert sql.count("conversation_id IS NULL") == 2
    assert sql.count('FROM public."Conversations" c') == 2


if __name__ == "__main__":
    test_valid_formats()
    test_invalid_types_and_signatures()
    test_oversized_files()
    test_pdf_edge_cases()
    test_encoding_csv_json_limits()
    test_chunking_overlap_and_filename_sanitization()
    test_sql_migration_hardening()
    print("ALL_DOCUMENT_FOUNDATION_TESTS_PASSED (7/7)")
