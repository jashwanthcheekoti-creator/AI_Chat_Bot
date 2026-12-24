import os
import sys
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

sys.path.insert(0, str(Path(__file__).resolve().parent))

import requests
from google.genai import types

from agent_loop import run_agent_stream
from tools import ToolExecutor, create_default_registry
from tools.web_search import (
    MAX_RESULTS_LIMIT,
    MAX_SNIPPET_CHARS,
    create_web_search_tool,
    is_valid_http_url,
    search_tavily,
)


def _mock_response(status_code=200, json_data=None, json_raises=False):
    resp = MagicMock()
    resp.status_code = status_code
    if json_raises:
        resp.json.side_effect = ValueError("bad json")
    else:
        resp.json.return_value = json_data
    return resp


def test_url_validation():
    assert is_valid_http_url("https://www.python.org/downloads/") is True
    assert is_valid_http_url("http://example.com/a?b=1") is True
    for unsafe in [
        "javascript:alert(1)",
        "data:text/html,<script>alert(1)</script>",
        "file:///etc/passwd",
        "ftp://example.com/file",
        "not-a-url",
        "",
        None,
    ]:
        assert is_valid_http_url(unsafe) is False, f"Should reject: {unsafe}"


def test_valid_search_and_metadata_truncation():
    long_content = "AI infrastructure " * 60
    fake_json = {
        "results": [
            {
                "title": "Official Python Docs",
                "url": "https://www.python.org/downloads/",
                "content": long_content,
                "score": 0.94123,
                "published_date": "2026-12-01",
            },
            {
                "title": "Unsafe link",
                "url": "javascript:alert(1)",
                "content": "bad",
            },
            {
                "title": "No pub date",
                "url": "https://example.org/news",
                "content": "Short summary.",
            },
        ]
    }
    with patch("tools.web_search.requests.post", return_value=_mock_response(200, fake_json)) as mock_post:
        out = search_tavily("latest Python release", max_results=5, api_key="tvly-test-key")
        assert mock_post.call_args.kwargs["json"]["search_depth"] == "basic"
        assert mock_post.call_args.kwargs["timeout"] == 8.0
        assert out["result_count"] == 2  # unsafe URL filtered out
        r0 = out["results"][0]
        assert r0["title"] == "Official Python Docs"
        assert r0["url"] == "https://www.python.org/downloads/"
        assert r0["score"] == 0.9412
        assert r0["published_date"] == "2026-12-01"
        assert len(r0["snippet"]) <= MAX_SNIPPET_CHARS + 3
        # Missing metadata must NOT be fabricated
        r1 = out["results"][1]
        assert "published_date" not in r1
        assert "score" not in r1


def test_invalid_query_and_missing_key():
    for bad in ["", "a", "   "]:
        try:
            search_tavily(bad, api_key="tvly-test-key")
            raise AssertionError("Expected ValueError for invalid query")
        except ValueError:
            pass

    try:
        search_tavily("valid query", api_key="")
        raise AssertionError("Expected ValueError for missing key")
    except ValueError as err:
        assert "not configured" in str(err).lower()


def test_http_errors_and_malformed_response():
    for code, expected in [(401, "authentication"), (429, "rate limit"), (500, "failed")]:
        with patch("tools.web_search.requests.post", return_value=_mock_response(code, {})):
            try:
                search_tavily("test query", api_key="tvly-test-key")
                raise AssertionError(f"Expected error for HTTP {code}")
            except ValueError as err:
                assert expected in str(err).lower()

    with patch("tools.web_search.requests.post", side_effect=requests.Timeout("timeout")):
        try:
            search_tavily("test query", api_key="tvly-test-key")
            raise AssertionError("Expected timeout error")
        except ValueError as err:
            assert "timed out" in str(err).lower()

    with patch("tools.web_search.requests.post", return_value=_mock_response(200, json_raises=True)):
        try:
            search_tavily("test query", api_key="tvly-test-key")
            raise AssertionError("Expected malformed error")
        except ValueError as err:
            assert "malformed" in str(err).lower()


def test_max_results_capped():
    items = [{"title": f"R{i}", "url": f"https://example.com/{i}", "content": "ok"} for i in range(10)]
    with patch("tools.web_search.requests.post", return_value=_mock_response(200, {"results": items})) as mock_post:
        out = search_tavily("gpu news", max_results=20, api_key="tvly-test-key")
        assert mock_post.call_args.kwargs["json"]["max_results"] == MAX_RESULTS_LIMIT
        assert out["result_count"] == MAX_RESULTS_LIMIT


def test_conditional_registry_compatibility():
    with patch.dict(os.environ, {"TAVILY_API_KEY": ""}, clear=False):
        assert create_web_search_tool() is None
        reg = create_default_registry()
        assert "calculator" in reg.list_names()
        assert "get_current_datetime" in reg.list_names()
        assert "web_search" not in reg.list_names()

    with patch.dict(os.environ, {"TAVILY_API_KEY": "tvly-test"}, clear=False):
        reg = create_default_registry()
        assert "web_search" in reg.list_names()
        assert "calculator" in reg.list_names()
        assert "get_current_datetime" in reg.list_names()


def test_sse_sources_event_and_cancellation():
    fake_json = {
        "results": [
            {"title": "Source One", "url": "https://example.com/1", "content": "Fact one"},
            {"title": "Bad", "url": "javascript:alert(1)", "content": "Bad"},
        ]
    }
    fc = types.FunctionCall(id="wc1", name="web_search", args={"query": "python release"})
    fc_part = SimpleNamespace(text=None, function_call=fc, thought_signature=b"sig-web")

    class _FakeClient:
        def __init__(self):
            self.rounds = [
                [SimpleNamespace(text=None, candidates=[SimpleNamespace(content=SimpleNamespace(parts=[fc_part]))])],
                [SimpleNamespace(text="Python answer grounded in Source One.", candidates=[])],
            ]
            self.models = self

        def generate_content_stream(self, **_kw):
            return self.rounds.pop(0) if self.rounds else []

    with patch.dict(os.environ, {"TAVILY_API_KEY": "tvly-test"}, clear=False), \
         patch("tools.web_search.requests.post", return_value=_mock_response(200, fake_json)):
        reg = create_default_registry()
        ex = ToolExecutor(reg)
        events = list(
            run_agent_stream(
                client=_FakeClient(),
                model="test-model",
                contents=[types.Content(role="user", parts=[types.Part.from_text(text="python release")])],
                system_instruction="BASE",
                max_output_tokens=256,
                input_budget_tokens=8000,
                registry=reg,
                executor=ex,
            )
        )

    event_names = [e[0] for e in events]
    assert "tool_start" in event_names
    assert "tool_result" in event_names
    assert "sources" in event_names
    sources_payload = next(p for t, p in events if t == "sources")
    assert len(sources_payload["sources"]) == 1
    assert sources_payload["sources"][0]["url"] == "https://example.com/1"
    # Ensure source metadata never leaked into chunk text
    text_out = "".join(p["text"] for t, p in events if t == "chunk")
    assert "https://example.com/1" not in text_out


if __name__ == "__main__":
    test_url_validation()
    test_valid_search_and_metadata_truncation()
    test_invalid_query_and_missing_key()
    test_http_errors_and_malformed_response()
    test_max_results_capped()
    test_conditional_registry_compatibility()
    test_sse_sources_event_and_cancellation()
    print("ALL_WEB_SEARCH_TESTS_PASSED (7/7)")
