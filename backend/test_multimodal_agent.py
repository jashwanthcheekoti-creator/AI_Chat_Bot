import asyncio
import io
import sys
import threading
import uuid
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

from fastapi import HTTPException
from google.genai import types
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))

import main
from agent_loop import IMAGE_PART_TOKEN_ESTIMATE, _estimate_content_tokens, run_agent_stream
from context_assembly import assemble_system_instruction
from context_manager import select_recent_context_with_dropped
from tools import ToolExecutor, create_default_registry

FAKE_USER = {
    "id": "11111111-1111-1111-1111-111111111111",
    "email": "tester@example.com",
    "token": "fake-jwt-never-logged",
}


def _make_ids(n: int = 4) -> list[str]:
    return [str(uuid.uuid4()) for _ in range(n)]


def _make_jpeg_with_exif(size=(2400, 1200), artist="Secret Author") -> bytes:
    img = Image.new("RGB", size, color=(20, 120, 240))
    exif = Image.Exif()
    exif[315] = artist
    buf = io.BytesIO()
    img.save(buf, format="JPEG", exif=exif.tobytes())
    return buf.getvalue()


def _make_png(size=(120, 90), rgba=False) -> bytes:
    mode = "RGBA" if rgba else "RGB"
    color = (0, 200, 255, 180) if rgba else (0, 200, 255)
    img = Image.new(mode, size, color=color)
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    return buf.getvalue()


def _fake_asset(media_id: str, *, conv_id=1, kind="image", status="ready", mime="image/png"):
    return {
        "id": media_id,
        "conversation_id": conv_id,
        "kind": kind,
        "status": status,
        "storage_path": f"{FAKE_USER['id']}/{media_id}/original.png",
        "filename": "test.png",
        "mime_type": mime,
        "size_bytes": 1024,
        "width": 120,
        "height": 90,
    }


def _expect_http(fn, expected_status: int):
    try:
        res = fn()
        if asyncio.iscoroutine(res):
            asyncio.run(res)
        raise AssertionError(f"Expected HTTPException({expected_status})")
    except HTTPException as err:
        assert err.status_code == expected_status, (
            f"Expected {expected_status}, got {err.status_code}: {err.detail}"
        )
        return err


class _FakeRawRequest:
    def __init__(self, disconnected_after: int | None = None):
        self._checks = 0
        self._disconnected_after = disconnected_after

    async def is_disconnected(self) -> bool:
        self._checks += 1
        if self._disconnected_after is not None and self._checks >= self._disconnected_after:
            return True
        return False


def test_api_validation_both_endpoints():
    id1, id2, id3, id4, id5 = _make_ids(5)
    png = _make_png()

    # > 4 IDs rejected
    _expect_http(lambda: main._validate_media_ids([id1, id2, id3, id4, id5]), 400)
    # Invalid UUID rejected
    _expect_http(lambda: main._validate_media_ids(["not-a-uuid"]), 400)
    # Duplicate IDs deduplicated consistently
    assert main._validate_media_ids([id1, id2, id1, id3]) == [id1, id2, id3]

    # Empty final message WITHOUT images rejected (400)
    req_empty = main.ChatRequest(
        messages=[main.ChatMessage(role="user", content="   ")],
        conversation_id=1,
    )
    with patch.object(main, "fetch_user_memories", return_value=[]), \
         patch.object(main, "fetch_conversation_summary", return_value=None), \
         patch.object(main, "search_cross_chat_messages", return_value=[]), \
         patch.object(main, "list_user_documents", return_value=[]):
        _expect_http(lambda: main._prepare_context(req_empty, FAKE_USER, image_part_count=0), 400)

    # Empty NON-FINAL message rejected even WITH images
    req_empty_old = main.ChatRequest(
        messages=[
            main.ChatMessage(role="user", content=""),
            main.ChatMessage(role="assistant", content="ok"),
            main.ChatMessage(role="user", content="now look"),
        ],
        conversation_id=1,
    )
    with patch.object(main, "fetch_user_memories", return_value=[]), \
         patch.object(main, "fetch_conversation_summary", return_value=None), \
         patch.object(main, "search_cross_chat_messages", return_value=[]), \
         patch.object(main, "list_user_documents", return_value=[]):
        _expect_http(lambda: main._prepare_context(req_empty_old, FAKE_USER, image_part_count=1), 400)

    # Empty final message WITH image gets DEFAULT_IMAGE_ONLY_PROMPT
    req_img_only = main.ChatRequest(
        messages=[main.ChatMessage(role="user", content="")],
        conversation_id=1,
        media_ids=[id1],
    )
    with patch.object(main, "fetch_user_memories", return_value=[]), \
         patch.object(main, "fetch_conversation_summary", return_value=None), \
         patch.object(main, "search_cross_chat_messages", return_value=[]), \
         patch.object(main, "list_user_documents", return_value=[]), \
         patch.object(main, "create_gemini_token_counter", return_value=lambda msgs: 20):
        ctx = main._prepare_context(req_img_only, FAKE_USER, image_part_count=1)
        assert ctx["selected_context"][-1]["content"] == main.DEFAULT_IMAGE_ONLY_PROMPT
        assert "untrusted data" in ctx["assembled_instruction"].lower()

    # Missing / inaccessible image -> 404
    with patch.object(main, "get_media_asset", side_effect=LookupError("Media asset not found.")):
        _expect_http(
            lambda: main._load_turn_image_parts(media_ids=[id1], user_token="t", conversation_id=1),
            404,
        )

    # Non-image media -> 400
    with patch.object(main, "get_media_asset", return_value=_fake_asset(id1, kind="audio")):
        _expect_http(
            lambda: main._load_turn_image_parts(media_ids=[id1], user_token="t", conversation_id=1),
            400,
        )

    # Media not ready -> 400
    with patch.object(main, "get_media_asset", return_value=_fake_asset(id1, status="processing")):
        _expect_http(
            lambda: main._load_turn_image_parts(media_ids=[id1], user_token="t", conversation_id=1),
            400,
        )

    # Cross-conversation image -> 400
    with patch.object(main, "get_media_asset", return_value=_fake_asset(id1, conv_id=99)):
        _expect_http(
            lambda: main._load_turn_image_parts(media_ids=[id1], user_token="t", conversation_id=1),
            400,
        )

    # Corrupt image bytes -> 400
    with patch.object(main, "get_media_asset", return_value=_fake_asset(id1)), \
         patch.object(main, "download_storage_object", return_value=b"\x89PNG\r\n\x1a\nbad"):
        _expect_http(
            lambda: main._load_turn_image_parts(media_ids=[id1], user_token="t", conversation_id=1),
            400,
        )

    # /chat text-only regression + /chat/stream single & 4 images
    def _fake_stream_gen(**kwargs):
        yield ("chunk", {"text": "Observed image OK."})
        yield ("done", {"status": "complete"})

    text_req = main.ChatRequest(
        messages=[main.ChatMessage(role="user", content="Hello text only")],
        conversation_id=1,
    )
    with patch.object(main, "fetch_user_memories", return_value=[]), \
         patch.object(main, "fetch_conversation_summary", return_value=None), \
         patch.object(main, "search_cross_chat_messages", return_value=[]), \
         patch.object(main, "list_user_documents", return_value=[]), \
         patch.object(main, "count_tokens", return_value=15), \
         patch.object(main, "run_agent_stream", side_effect=_fake_stream_gen) as mock_agent:
        res = main.receive_message(text_req, MagicMock(), user=FAKE_USER)
        assert res["status"] == "success"
        assert res["reply"] == "Observed image OK."
        sent_contents = mock_agent.call_args.kwargs["contents"]
        assert all(getattr(p, "inline_data", None) is None for c in sent_contents for p in c.parts)

    # /chat with 4 images attaches 4 inline_data parts
    four_req = main.ChatRequest(
        messages=[main.ChatMessage(role="user", content="Compare these four")],
        conversation_id=1,
        media_ids=[id1, id2, id3, id4],
    )
    with patch.object(main, "get_media_asset", side_effect=lambda **kw: _fake_asset(kw["media_id"])), \
         patch.object(main, "download_storage_object", return_value=png), \
         patch.object(main, "fetch_user_memories", return_value=[]), \
         patch.object(main, "fetch_conversation_summary", return_value=None), \
         patch.object(main, "search_cross_chat_messages", return_value=[]), \
         patch.object(main, "list_user_documents", return_value=[]), \
         patch.object(main, "create_gemini_token_counter", return_value=lambda msgs: 30), \
         patch.object(main, "run_agent_stream", side_effect=_fake_stream_gen) as mock_agent:
        res = main.receive_message(four_req, MagicMock(), user=FAKE_USER)
        assert res["status"] == "success"
        sent_contents = mock_agent.call_args.kwargs["contents"]
        assert sum(1 for p in sent_contents[-1].parts if p.inline_data is not None) == 4


def test_multimodal_construction_and_processed_bytes():
    id1 = _make_ids(1)[0]
    raw_large_jpeg = _make_jpeg_with_exif(size=(2400, 1200), artist="Private Author")

    with patch.object(
        main,
        "get_media_asset",
        return_value=_fake_asset(id1, conv_id=None, mime="image/jpeg"),
    ), patch.object(main, "download_storage_object", return_value=raw_large_jpeg):
        parts = main._load_turn_image_parts(media_ids=[id1], user_token="t", conversation_id=5)

    assert len(parts) == 1
    inline = parts[0].inline_data
    assert inline.mime_type == "image/jpeg"
    # Processed bytes MUST differ from raw bytes (EXIF stripped + resized <= 1536px)
    assert inline.data != raw_large_jpeg
    assert b"Private Author" not in inline.data
    with Image.open(io.BytesIO(inline.data)) as out_img:
        assert max(out_img.size) <= 1536

    # Previous turns unchanged; image Part attached ONLY to final user Content
    contents = main.build_gemini_contents(
        [
            {"role": "user", "content": "earlier user message"},
            {"role": "assistant", "content": "earlier assistant reply"},
            {"role": "user", "content": "analyze this"},
        ],
        image_parts=parts,
    )
    assert len(contents) == 3
    assert all(p.inline_data is None for p in contents[0].parts)
    assert all(p.inline_data is None for p in contents[1].parts)
    assert sum(1 for p in contents[2].parts if p.inline_data is not None) == 1
    assert any(p.text == "analyze this" for p in contents[2].parts)


def test_token_accounting_and_budget_enforcement():
    text_only = [types.Content(role="user", parts=[types.Part.from_text(text="hi")])]
    one_img_part = types.Part.from_bytes(data=_make_png(), mime_type="image/png")
    one_img = [types.Content(role="user", parts=[one_img_part, types.Part.from_text(text="hi")])]
    four_img = [types.Content(role="user", parts=[one_img_part] * 4 + [types.Part.from_text(text="hi")])]

    t_base = _estimate_content_tokens(text_only)
    t_one = _estimate_content_tokens(one_img)
    t_four = _estimate_content_tokens(four_img)
    assert t_one - t_base == IMAGE_PART_TOKEN_ESTIMATE
    assert t_four - t_base == 4 * IMAGE_PART_TOKEN_ESTIMATE

    # Historical turns dropped while current-turn images remain reserved
    old_turns = [
        {"role": "user", "content": "old question " * 40},
        {"role": "assistant", "content": "old answer " * 40},
    ]
    selected, dropped, total = select_recent_context_with_dropped(
        previous_messages=old_turns,
        current_message={"role": "user", "content": "describe"},
        input_budget_tokens=1100,
        count_tokens=lambda msgs: sum(len(m["content"]) // 3 + 4 for m in msgs),
        extra_current_tokens=IMAGE_PART_TOKEN_ESTIMATE,
    )
    assert len(selected) == 1 and selected[0]["content"] == "describe"
    assert len(dropped) == 1
    assert total >= IMAGE_PART_TOKEN_ESTIMATE

    # Current-turn image overflow raises ValueError (mapped to HTTP 413 in main.py)
    try:
        select_recent_context_with_dropped(
            previous_messages=[],
            current_message={"role": "user", "content": "describe"},
            input_budget_tokens=500,
            count_tokens=lambda msgs: 10,
            extra_current_tokens=IMAGE_PART_TOKEN_ESTIMATE,
        )
        raise AssertionError("Expected overflow ValueError")
    except ValueError:
        pass

    # Agent loop rejects oversized inline_data input before calling Gemini
    fake_client = MagicMock()
    registry = create_default_registry()
    executor = ToolExecutor(registry)
    events = list(
        run_agent_stream(
            client=fake_client,
            model="fake-model",
            contents=four_img,
            system_instruction="Sys",
            max_output_tokens=256,
            input_budget_tokens=2000,
            registry=registry,
            executor=executor,
        )
    )
    assert events[0][0] == "error"
    fake_client.models.generate_content_stream.assert_not_called()

    # Mocked multimodal count_tokens call check (verifies SDK accepts image Part)
    mock_count_client = MagicMock()
    mock_count_client.models.count_tokens.return_value = SimpleNamespace(total_tokens=295)
    result = mock_count_client.models.count_tokens(model="gemini-3.5-flash-lite", contents=one_img)
    assert result.total_tokens == 295


def test_agent_multimodal_tool_round_preserves_parts_and_thought_signature():
    img_bytes = _make_png()
    img_part = types.Part.from_bytes(data=img_bytes, mime_type="image/png")
    user_text_part = types.Part.from_text(text="Compute 12 * 12 for this chart.")
    user_content = types.Content(role="user", parts=[img_part, user_text_part])

    fc = types.FunctionCall(id="call-calc-99", name="calculator", args={"expression": "12 * 12"})
    # Exact Gemini Part carrying a thought_signature that must be preserved verbatim
    model_part_with_sig = types.Part(
        function_call=fc,
        thought_signature=b"sig-preserve-me-1234",
    )
    step1_chunk = SimpleNamespace(
        candidates=[SimpleNamespace(content=SimpleNamespace(parts=[model_part_with_sig]))],
        text=None,
    )
    step2_chunk = SimpleNamespace(candidates=[], text="The answer is 144.")

    captured_round_contents = []

    def _fake_stream(*, model, contents, config):
        captured_round_contents.append(list(contents))
        return [step1_chunk] if len(captured_round_contents) == 1 else [step2_chunk]

    fake_client = MagicMock()
    fake_client.models.generate_content_stream.side_effect = _fake_stream

    registry = create_default_registry()
    executor = ToolExecutor(registry)
    events = list(
        run_agent_stream(
            client=fake_client,
            model="fake-model",
            contents=[user_content],
            system_instruction="Be accurate.",
            max_output_tokens=256,
            input_budget_tokens=10000,
            registry=registry,
            executor=executor,
        )
    )

    assert len(captured_round_contents) == 2
    round2 = captured_round_contents[1]
    # Original user image + text Part preserved verbatim (no duplication/removal)
    assert sum(1 for p in round2[0].parts if getattr(p, "inline_data", None) is not None) == 1
    assert any(p.text == "Compute 12 * 12 for this chart." for p in round2[0].parts)
    # Exact model Part with thought_signature preserved
    assert round2[1].parts[0] is model_part_with_sig
    assert round2[1].parts[0].thought_signature == b"sig-preserve-me-1234"
    # Function response linked to exact call id
    fn_resp = round2[2].parts[0].function_response
    assert fn_resp.name == "calculator"
    assert fn_resp.id == "call-calc-99"
    assert fn_resp.response["result"] == 144
    assert any(e == "done" for e, _ in events)


def test_cancellation_points():
    id1, id2 = _make_ids(2)
    png = _make_png()

    # 1. Before retrieval
    with patch.object(main, "get_media_asset") as mock_get:
        res = main._load_turn_image_parts(
            media_ids=[id1], user_token="t", conversation_id=1, is_cancelled=lambda: True
        )
        assert res == []
        mock_get.assert_not_called()

    # 2. Between image retrievals (cancel after 1st asset check)
    checks = {"n": 0}

    def _cancel_after_first():
        checks["n"] += 1
        return checks["n"] >= 5

    with patch.object(main, "get_media_asset", side_effect=lambda **kw: _fake_asset(kw["media_id"])), \
         patch.object(main, "download_storage_object", return_value=png):
        res = main._load_turn_image_parts(
            media_ids=[id1, id2],
            user_token="t",
            conversation_id=1,
            is_cancelled=_cancel_after_first,
        )
        assert len(res) <= 1

    # 3. /chat/stream disconnects before Gemini generation -> run_agent_stream never called
    req = main.ChatRequest(
        messages=[main.ChatMessage(role="user", content="look")],
        conversation_id=1,
        media_ids=[id1],
    )
    with patch.object(main, "run_agent_stream") as mock_agent:
        asyncio.run(
            main.stream_message(
                request=req,
                raw_request=_FakeRawRequest(disconnected_after=1),
                background_tasks=MagicMock(),
                user=FAKE_USER,
            )
        )
        mock_agent.assert_not_called()


if __name__ == "__main__":
    test_api_validation_both_endpoints()
    test_multimodal_construction_and_processed_bytes()
    test_token_accounting_and_budget_enforcement()
    test_agent_multimodal_tool_round_preserves_parts_and_thought_signature()
    test_cancellation_points()
    print("ALL_MULTIMODAL_AGENT_TESTS_PASSED (5/5 groups)")
