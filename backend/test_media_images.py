import io
import sys
from pathlib import Path

from PIL import Image, PngImagePlugin

sys.path.insert(0, str(Path(__file__).resolve().parent))

from media.images import (
    DEFAULT_MAX_DIMENSION,
    DEFAULT_MAX_PIXELS,
    ImageValidationError,
    process_image_bytes,
)
from media_service import (
    MAX_IMAGE_BYTES,
    MAX_IMAGES_PER_MESSAGE,
    sanitize_media_filename,
    validate_and_process_image,
    validate_image_count,
)


def _encode(img: Image.Image, fmt: str, **kwargs) -> bytes:
    buf = io.BytesIO()
    img.save(buf, format=fmt, **kwargs)
    return buf.getvalue()


def _assert_raises_image_error(fn):
    try:
        fn()
        raise AssertionError("Expected ImageValidationError")
    except ImageValidationError:
        pass


def test_valid_jpeg_png_webp():
    # JPEG
    jpg_img = Image.new("RGB", (320, 240), color=(30, 120, 220))
    jpg_bytes = _encode(jpg_img, "JPEG")
    res_jpg = process_image_bytes(jpg_bytes, declared_mime_type="image/jpeg")
    assert res_jpg.detected_format == "JPEG"
    assert res_jpg.output_mime_type == "image/jpeg"
    assert (res_jpg.processed_width, res_jpg.processed_height) == (320, 240)
    assert res_jpg.resized is False

    # PNG (opaque -> JPEG output)
    png_img = Image.new("RGB", (200, 150), color=(10, 200, 100))
    png_bytes = _encode(png_img, "PNG")
    res_png = process_image_bytes(png_bytes, declared_mime_type="image/png")
    assert res_png.detected_format == "PNG"
    assert res_png.output_mime_type == "image/jpeg"

    # Static WEBP
    webp_img = Image.new("RGB", (180, 120), color=(180, 50, 220))
    webp_bytes = _encode(webp_img, "WEBP")
    res_webp = process_image_bytes(webp_bytes, declared_mime_type="image/webp")
    assert res_webp.detected_format == "WEBP"
    assert res_webp.output_mime_type == "image/jpeg"


def test_transparency_preserved():
    rgba_img = Image.new("RGBA", (128, 128), color=(0, 200, 255, 128))
    png_bytes = _encode(rgba_img, "PNG")
    res = process_image_bytes(png_bytes, declared_mime_type="image/png")
    assert res.output_mime_type == "image/png"
    with Image.open(io.BytesIO(res.processed_bytes)) as out_img:
        assert out_img.mode == "RGBA"
        assert out_img.getpixel((0, 0))[3] == 128


def test_exif_orientation_and_metadata_stripping():
    # Create a wide 200x100 JPEG with EXIF Orientation=6 (90° CW -> should become 100x200)
    # and a sensitive GPS/Artist tag that must be stripped.
    img = Image.new("RGB", (200, 100), color=(255, 0, 0))
    exif = Image.Exif()
    exif[274] = 6  # Orientation = Rotate 90 CW
    exif[315] = "Private Photographer Name"  # Artist
    jpg_bytes = _encode(img, "JPEG", exif=exif.tobytes())

    res = process_image_bytes(jpg_bytes, declared_mime_type="image/jpeg")
    assert (res.original_width, res.original_height) == (100, 200)
    assert (res.processed_width, res.processed_height) == (100, 200)

    with Image.open(io.BytesIO(res.processed_bytes)) as out_img:
        assert len(out_img.getexif()) == 0
        assert b"Private Photographer Name" not in res.processed_bytes

    # PNG tEXt chunk stripping
    p_info = PngImagePlugin.PngInfo()
    p_info.add_text("Comment", "secret-gps-note")
    png_rgba = Image.new("RGBA", (64, 64), color=(1, 2, 3, 200))
    png_bytes = _encode(png_rgba, "PNG", pnginfo=p_info)
    res_png = process_image_bytes(png_bytes, declared_mime_type="image/png")
    assert b"secret-gps-note" not in res_png.processed_bytes


def test_resize_and_aspect_ratio():
    # 3000x1500 -> max 1536 => 1536x768 (2:1 ratio preserved)
    large = Image.new("RGB", (3000, 1500), color=(80, 90, 100))
    buf = _encode(large, "PNG")
    res = process_image_bytes(buf, declared_mime_type="image/png")
    assert res.resized is True
    assert (res.original_width, res.original_height) == (3000, 1500)
    assert max(res.processed_width, res.processed_height) <= DEFAULT_MAX_DIMENSION
    assert res.processed_width == 1536
    assert res.processed_height == 768


def test_animated_webp_rejected():
    f1 = Image.new("RGB", (64, 64), color=(255, 0, 0))
    f2 = Image.new("RGB", (64, 64), color=(0, 0, 255))
    buf = io.BytesIO()
    f1.save(buf, format="WEBP", save_all=True, append_images=[f2], duration=100, loop=0)
    anim_bytes = buf.getvalue()
    _assert_raises_image_error(
        lambda: process_image_bytes(anim_bytes, declared_mime_type="image/webp")
    )


def test_unsupported_spoofed_corrupt_oversized_and_pixels():
    # Unsupported format (GIF)
    gif_bytes = _encode(Image.new("RGB", (32, 32), color=(1, 2, 3)), "GIF")
    _assert_raises_image_error(
        lambda: process_image_bytes(gif_bytes, declared_mime_type="image/gif")
    )
    # MIME spoofing: PDF bytes claiming image/jpeg
    _assert_raises_image_error(
        lambda: process_image_bytes(b"%PDF-1.4\nfake", declared_mime_type="image/jpeg")
    )
    # Spoofed extension via media_service
    _assert_raises_image_error(
        lambda: validate_and_process_image(
            filename="evil.exe",
            content_type="image/png",
            data=gif_bytes,
        )
    )
    # Corrupt JPEG header with garbage body
    _assert_raises_image_error(
        lambda: process_image_bytes(b"\xff\xd8\xff\xe0corruptgarbage", declared_mime_type="image/jpeg")
    )
    # Oversized payload (> 5 MB)
    _assert_raises_image_error(
        lambda: process_image_bytes(b"\xff\xd8\xff" + b"0" * MAX_IMAGE_BYTES, declared_mime_type="image/jpeg")
    )
    # Excessive pixel dimensions (custom low max_pixels test without allocating huge RAM)
    small_png = _encode(Image.new("RGB", (100, 100), color=(0, 0, 0)), "PNG")
    _assert_raises_image_error(
        lambda: process_image_bytes(small_png, declared_mime_type="image/png", max_pixels=5000)
    )
    assert DEFAULT_MAX_PIXELS == 25_000_000

    # Empty image
    _assert_raises_image_error(lambda: process_image_bytes(b""))

    # Image count guard
    validate_image_count(MAX_IMAGES_PER_MESSAGE)
    _assert_raises_image_error(lambda: validate_image_count(MAX_IMAGES_PER_MESSAGE + 1))

    # Filename traversal sanitization
    assert sanitize_media_filename("../../etc/photo.png") == "photo.png"
    assert sanitize_media_filename("C:\\Users\\x\\pic.jpg") == "pic.jpg"


def test_sql_migration_security_assertions():
    sql = (
        Path(__file__).resolve().parent.parent
        / "supabase"
        / "migrations"
        / "20261225_phase11a_media.sql"
    ).read_text(encoding="utf-8")
    assert "'user-media'" in sql
    assert "false," in sql  # private bucket
    assert "REVOKE ALL ON TABLE public.media_assets FROM authenticated;" in sql
    assert "REVOKE ALL ON TABLE public.message_media FROM authenticated;" in sql
    assert "REVOKE ALL ON TABLE public.media_assets FROM anon;" in sql
    assert "REVOKE ALL ON TABLE public.message_media FROM anon;" in sql
    assert "CONSTRAINT media_assets_id_user_id_key UNIQUE (id, user_id)" in sql
    assert "CONSTRAINT message_media_media_owner_fkey" in sql
    assert "FOREIGN KEY (media_id, user_id)" in sql
    assert "REFERENCES public.media_assets(id, user_id)" in sql
    assert "REFERENCES public.\"Messages\"(id) ON DELETE CASCADE" in sql
    assert "(storage.foldername(name))[1] = auth.uid()::text" in sql

    # Same-user conversation consistency enforced in INSERT & UPDATE WITH CHECK
    # while still allowing unscoped media (ma.conversation_id IS NULL)
    consistency_clause = "AND (ma.conversation_id IS NULL OR ma.conversation_id = m.conversation_id)"
    assert sql.count(consistency_clause) == 2

    # Ensure UPDATE preserves existing-row USING ownership check AND enforces WITH CHECK consistency
    update_section = sql.split('CREATE POLICY "Users can update own message media"', 1)[1].split(
        'DROP POLICY IF EXISTS "Users can delete own message media"', 1
    )[0]
    using_part, with_check_part = update_section.split("WITH CHECK", 1)
    assert "auth.uid() = user_id" in using_part
    assert "c.user_id = auth.uid()" in using_part
    assert "ma.user_id = auth.uid()" in using_part
    assert consistency_clause in with_check_part
    assert "c.user_id = auth.uid()" in with_check_part
    assert "ma.user_id = auth.uid()" in with_check_part


if __name__ == "__main__":
    test_valid_jpeg_png_webp()
    test_transparency_preserved()
    test_exif_orientation_and_metadata_stripping()
    test_resize_and_aspect_ratio()
    test_animated_webp_rejected()
    test_unsupported_spoofed_corrupt_oversized_and_pixels()
    test_sql_migration_security_assertions()
    print("ALL_MEDIA_IMAGE_TESTS_PASSED (7/7)")
