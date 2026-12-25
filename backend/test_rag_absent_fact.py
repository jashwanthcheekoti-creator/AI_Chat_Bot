import os
import sys
import unittest
from types import SimpleNamespace

sys.path.insert(0, os.path.dirname(__file__))

from google.genai import types

from agent_loop import NO_DOCUMENT_EVIDENCE_MESSAGE, run_agent_stream
from tools.executor import ToolExecutor
from tools.registry import ToolDefinition, ToolRegistry
from pydantic import BaseModel, Field


class SearchArgs(BaseModel):
    query: str = Field(min_length=1)


def _chunk_fc(name: str, args: dict, call_id: str = "call-1"):
    fc = types.FunctionCall(id=call_id, name=name, args=args)
    part = types.Part(function_call=fc)
    return SimpleNamespace(
        text=None,
        candidates=[SimpleNamespace(content=SimpleNamespace(parts=[part]))],
    )


def _chunk_text(text: str | None):
    part = types.Part(text=text) if text is not None else types.Part(text="")
    return SimpleNamespace(
        text=text,
        candidates=[SimpleNamespace(content=SimpleNamespace(parts=[part]))],
    )


class _FakeModels:
    def __init__(self, steps):
        self._steps = list(steps)
        self._idx = 0

    def generate_content_stream(self, **kwargs):
        step = self._steps[self._idx]
        self._idx += 1
        if isinstance(step, Exception):
            raise step
        for item in step:
            yield item


class _FakeClient:
    def __init__(self, steps):
        self.models = _FakeModels(steps)


def _make_registry(handler):
    reg = ToolRegistry()
    reg.register(
        ToolDefinition(
            name="search_documents",
            description="Search uploaded documents",
            parameters_schema=SearchArgs.model_json_schema(),
            args_model=SearchArgs,
            handler=handler,
        )
    )
    return reg


class TestRagAbsentFact(unittest.TestCase):
    def test_relevant_fact_found_emits_citations_and_answer(self):
        def handler(args):
            return {
                "source_trust": "untrusted_document_excerpt",
                "results": [
                    {
                        "document_id": "11111111-1111-1111-1111-111111111111",
                        "filename": "facts.txt",
                        "chunk_index": 0,
                        "page_number": None,
                        "snippet": "Codename is BLUE_COMET.",
                    }
                ],
                "result_count": 1,
            }

        reg = _make_registry(handler)
        client = _FakeClient([
            [_chunk_fc("search_documents", {"query": "codename"})],
            [_chunk_text("The codename is BLUE_COMET.")],
        ])
        events = list(
            run_agent_stream(
                client=client,
                model="fake",
                contents=[types.Content(role="user", parts=[types.Part(text="codename?")])],
                system_instruction="sys",
                max_output_tokens=256,
                input_budget_tokens=4096,
                registry=reg,
                executor=ToolExecutor(reg),
            )
        )
        names = [e[0] for e in events]
        self.assertIn("document_sources", names)
        self.assertIn(("chunk", {"text": "The codename is BLUE_COMET."}), events)
        self.assertEqual(events[-1], ("done", {"status": "complete"}))

    def test_absent_fact_empty_gemini_reply_emits_fallback_chunk(self):
        def handler(args):
            return {
                "source_trust": "untrusted_document_excerpt",
                "results": [],
                "result_count": 0,
                "message": "No matching passages were found in the uploaded document(s).",
            }

        reg = _make_registry(handler)
        client = _FakeClient([
            [_chunk_fc("search_documents", {"query": "CEO birthday"})],
            [_chunk_text("")],  # Gemini returns empty text after empty search
        ])
        events = list(
            run_agent_stream(
                client=client,
                model="fake",
                contents=[types.Content(role="user", parts=[types.Part(text="CEO birthday?")])],
                system_instruction="sys",
                max_output_tokens=256,
                input_budget_tokens=4096,
                registry=reg,
                executor=ToolExecutor(reg),
            )
        )
        self.assertEqual(
            events.count(("chunk", {"text": NO_DOCUMENT_EVIDENCE_MESSAGE})),
            1,
        )
        self.assertEqual(events[-1], ("done", {"status": "complete"}))
        self.assertNotIn("error", [e[0] for e in events])

    def test_absent_fact_max_steps_emits_fallback_chunk(self):
        def handler(args):
            return {"source_trust": "untrusted_document_excerpt", "results": [], "result_count": 0}

        reg = _make_registry(handler)
        client = _FakeClient([
            [_chunk_fc("search_documents", {"query": "CEO birthday"}, call_id="c1")],
            [_chunk_fc("search_documents", {"query": "birthday CEO"}, call_id="c2")],
        ])
        events = list(
            run_agent_stream(
                client=client,
                model="fake",
                contents=[types.Content(role="user", parts=[types.Part(text="CEO birthday?")])],
                system_instruction="sys",
                max_output_tokens=256,
                input_budget_tokens=4096,
                registry=reg,
                executor=ToolExecutor(reg),
                max_steps=2,
            )
        )
        self.assertIn(("chunk", {"text": NO_DOCUMENT_EVIDENCE_MESSAGE}), events)
        self.assertEqual(events[-1], ("done", {"status": "complete"}))

    def test_retrieval_exception_still_emits_error_not_absent_fallback(self):
        def handler(args):
            raise RuntimeError("DB_TIMEOUT")

        reg = _make_registry(handler)
        client = _FakeClient([
            [_chunk_fc("search_documents", {"query": "CEO birthday"})],
            [_chunk_text("")],
        ])
        events = list(
            run_agent_stream(
                client=client,
                model="fake",
                contents=[types.Content(role="user", parts=[types.Part(text="CEO birthday?")])],
                system_instruction="sys",
                max_output_tokens=256,
                input_budget_tokens=4096,
                registry=reg,
                executor=ToolExecutor(reg),
            )
        )
        self.assertIn("tool_error", [e[0] for e in events])
        self.assertEqual(events[-1][0], "error")
        self.assertNotIn(("chunk", {"text": NO_DOCUMENT_EVIDENCE_MESSAGE}), events)

    def test_normal_chat_empty_gemini_reply_still_emits_error(self):
        reg = ToolRegistry()
        client = _FakeClient([[_chunk_text("")]])
        events = list(
            run_agent_stream(
                client=client,
                model="fake",
                contents=[types.Content(role="user", parts=[types.Part(text="hi")])],
                system_instruction="sys",
                max_output_tokens=256,
                input_budget_tokens=4096,
                registry=reg,
                executor=ToolExecutor(reg),
            )
        )
        self.assertEqual(events[-1], ("error", {"message": "The AI returned an empty response."}))

    def test_gemini_exception_emits_sanitized_error(self):
        reg = ToolRegistry()
        client = _FakeClient([RuntimeError("UPSTREAM_SECRET_123")])
        events = list(
            run_agent_stream(
                client=client,
                model="fake",
                contents=[types.Content(role="user", parts=[types.Part(text="hi")])],
                system_instruction="sys",
                max_output_tokens=256,
                input_budget_tokens=4096,
                registry=reg,
                executor=ToolExecutor(reg),
            )
        )
        self.assertEqual(events[-1][0], "error")
        self.assertNotIn("UPSTREAM_SECRET_123", str(events))


if __name__ == "__main__":
    unittest.main(verbosity=2)
