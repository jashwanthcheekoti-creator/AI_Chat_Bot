import json
import sys
import uuid
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

import requests
from google.genai import types

sys.path.insert(0, str(Path(__file__).resolve().parent))

from agent_loop import run_agent_stream
from tools import ToolExecutor, create_default_registry
from tools import document_search
from tools.document_search import (
    MAX_OUTPUT_CHARS,
    MAX_SNIPPET_CHARS,
    create_document_search_tool,
)

DOC_A = str(uuid.UUID("aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"))
DOC_B = str(uuid.UUID("bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb"))
DOC_OTHER = str(uuid.UUID("cccccccc-cccc-cccc-cccc-cccccccccccc"))
FAKE_CTX = {
    "user_id": "11111111-1111-1111-1111-111111111111",
    "user_token": "secret-caller-jwt-token",
    "document_ids": None,
}


def _make_response(status_code: int, json_body=None, raw_text: str | None = None):
    resp = MagicMock(spec=requests.Response)
    resp.status_code = status_code
    if raw_text is not None:
        resp.content = raw_text.encode("utf-8")
        resp.json.side_effect = ValueError("bad json")
    else:
        resp.content = json.dumps(json_body).encode("utf-8")
        resp.json.return_value = json_body
    return resp


def test_schema_excludes_auth_fields():
    tool = create_document_search_tool()
    schema_text = json.dumps(tool.parameters_schema).lower()
    assert "token" not in schema_text
    assert "jwt" not in schema_text
    assert "user_id" not in schema_text
    assert "query" in tool.parameters_schema["properties"]
    assert "document_ids" in tool.parameters_schema["properties"]
    assert "match_limit" in tool.parameters_schema["properties"]


def test_rpc_invocation_jwt_and_untrusted_tag():
    rpc_rows = [
        {
            "document_id": DOC_A,
            "filename": "architecture.pdf",
            "chunk_index": 2,
            "page_number": 3,
            "snippet": "NEXUS AI uses bounded chunk retrieval.",
            "rank": 0.91234,
        }
    ]
    registry = create_default_registry()
    executor = ToolExecutor(registry)

    with patch.object(document_search.requests, "post", return_value=_make_response(200, rpc_rows)) as mock_post:
        res = executor.execute(
            "search_documents",
            {"query": "bounded chunk retrieval", "match_limit": 4},
            context=FAKE_CTX,
        )
        assert res.ok is True
        assert res.response["source_trust"] == "untrusted_document_excerpt"
        assert res.response["result_count"] == 1
        assert res.response["results"][0]["filename"] == "architecture.pdf"
        assert res.response["results"][0]["document_id"] == DOC_A
        assert res.response["results"][0]["page_number"] == 3
        assert res.response["results"][0]["chunk_index"] == 2

        call_kwargs = mock_post.call_args.kwargs
        assert mock_post.call_args.args[0].endswith("/rest/v1/rpc/search_user_document_chunks")
        assert call_kwargs["headers"]["Authorization"] == f"Bearer {FAKE_CTX['user_token']}"
        assert call_kwargs["timeout"] == 8.0
        assert call_kwargs["json"]["match_limit"] == 4
        assert "OR" in call_kwargs["json"]["query_text"]


def test_cross_user_and_document_id_filtering():
    registry = create_default_registry()
    executor = ToolExecutor(registry)

    # Missing context must fail closed
    res_no_ctx = executor.execute("search_documents", {"query": "secret"}, context=None)
    assert res_no_ctx.ok is False

    # Invalid UUID must fail closed
    res_bad_uuid = executor.execute(
        "search_documents",
        {"query": "secret", "document_ids": ["not-a-uuid"]},
        context=FAKE_CTX,
    )
    assert res_bad_uuid.ok is False

    # Allowlist intersection prevents widening scope to DOC_OTHER
    scoped_ctx = {**FAKE_CTX, "document_ids": [DOC_A]}
    with patch.object(document_search.requests, "post") as mock_post:
        res = executor.execute(
            "search_documents",
            {"query": "anything", "document_ids": [DOC_OTHER]},
            context=scoped_ctx,
        )
        assert res.ok is True
        assert res.response["result_count"] == 0
        mock_post.assert_not_called()

    # Valid intersection narrows to [DOC_A]
    scoped_ctx_ab = {**FAKE_CTX, "document_ids": [DOC_A, DOC_B]}
    with patch.object(document_search.requests, "post", return_value=_make_response(200, [])) as mock_post:
        res = executor.execute(
            "search_documents",
            {"query": "hello world", "document_ids": [DOC_A, DOC_OTHER]},
            context=scoped_ctx_ab,
        )
        assert res.ok is True
        assert mock_post.call_args.kwargs["json"]["target_document_ids"] == [DOC_A]


def test_empty_timeout_malformed_and_truncation():
    registry = create_default_registry()
    executor = ToolExecutor(registry)

    # Empty result
    with patch.object(document_search.requests, "post", return_value=_make_response(200, [])):
        res = executor.execute("search_documents", {"query": "no matches"}, context=FAKE_CTX)
        assert res.ok is True
        assert res.response["result_count"] == 0

    # Timeout
    with patch.object(document_search.requests, "post", side_effect=requests.Timeout("timeout")):
        res = executor.execute("search_documents", {"query": "slow query"}, context=FAKE_CTX)
        assert res.ok is False
        assert "timed out" in res.response["error"].lower()

    # Malformed JSON
    with patch.object(document_search.requests, "post", return_value=_make_response(200, raw_text="{bad")):
        res = executor.execute("search_documents", {"query": "malformed"}, context=FAKE_CTX)
        assert res.ok is False

    # Snippet clipping + total output bounding
    huge_rows = [
        {
            "document_id": DOC_A,
            "filename": f"doc_{i}.pdf",
            "chunk_index": i,
            "page_number": i + 1,
            "snippet": "x" * 1200,
            "rank": 0.5,
        }
        for i in range(6)
    ]
    with patch.object(document_search.requests, "post", return_value=_make_response(200, huge_rows)):
        res = executor.execute("search_documents", {"query": "huge snippet"}, context=FAKE_CTX)
        assert res.ok is True
        assert len(json.dumps(res.response)) <= MAX_OUTPUT_CHARS
        for item in res.response["results"]:
            assert len(item["snippet"]) <= MAX_SNIPPET_CHARS


def test_agent_document_sources_dedup_and_cancellation():
    # Duplicate chunk rows from RPC should deduplicate in document_sources SSE event
    dup_rows = [
        {
            "document_id": DOC_A,
            "filename": "guide.pdf",
            "chunk_index": 1,
            "page_number": 2,
            "snippet": "Sensitive snippet body must not leak to citation event.",
            "rank": 0.9,
        },
        {
            "document_id": DOC_A,
            "filename": "guide.pdf",
            "chunk_index": 1,
            "page_number": 2,
            "snippet": "Sensitive snippet body must not leak to citation event.",
            "rank": 0.85,
        },
    ]

    fc = SimpleNamespace(
        id="call-doc-1",
        name="search_documents",
        args={"query": "guide snippet"},
    )
    part_fc = SimpleNamespace(function_call=fc, text=None)
    chunk_step1 = SimpleNamespace(candidates=[SimpleNamespace(content=SimpleNamespace(parts=[part_fc]))], text=None)
    chunk_step2 = SimpleNamespace(candidates=[], text="Found it in guide.pdf.")

    fake_client = MagicMock()
    fake_client.models.generate_content_stream.side_effect = [
        [chunk_step1],
        [chunk_step2],
    ]

    registry = create_default_registry()
    executor = ToolExecutor(registry)

    with patch.object(document_search.requests, "post", return_value=_make_response(200, dup_rows)):
        events = list(
            run_agent_stream(
                client=fake_client,
                model="fake-model",
                contents=[types.Content(role="user", parts=[types.Part.from_text(text="check guide")])],
                system_instruction="Be helpful.",
                max_output_tokens=512,
                input_budget_tokens=8000,
                registry=registry,
                executor=executor,
                execution_context=FAKE_CTX,
            )
        )

    doc_source_events = [p for e, p in events if e == "document_sources"]
    assert len(doc_source_events) == 1
    refs = doc_source_events[0]["document_sources"]
    assert len(refs) == 1
    assert refs[0] == {
        "document_id": DOC_A,
        "filename": "guide.pdf",
        "page_number": 2,
        "chunk_index": 1,
    }
    assert "snippet" not in refs[0]
    assert not any(e == "sources" for e, _ in events)
    assert any(e == "done" for e, _ in events)

    # Cancelled before step 0 emits nothing
    cancelled_events = list(
        run_agent_stream(
            client=fake_client,
            model="fake-model",
            contents=[types.Content(role="user", parts=[types.Part.from_text(text="hi")])],
            system_instruction="Be helpful.",
            max_output_tokens=512,
            input_budget_tokens=8000,
            registry=registry,
            executor=executor,
            is_cancelled=lambda: True,
            execution_context=FAKE_CTX,
        )
    )
    assert cancelled_events == []


if __name__ == "__main__":
    test_schema_excludes_auth_fields()
    test_rpc_invocation_jwt_and_untrusted_tag()
    test_cross_user_and_document_id_filtering()
    test_empty_timeout_malformed_and_truncation()
    test_agent_document_sources_dedup_and_cancellation()
    print("ALL_DOCUMENT_SEARCH_TESTS_PASSED (5/5 groups)")
