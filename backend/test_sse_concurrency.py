import asyncio
import json
import os
import queue
import sys
import threading
import time
import unittest
from unittest.mock import patch

from fastapi import BackgroundTasks

sys.path.insert(0, os.path.dirname(__file__))

import main
from rate_limit import rate_limiter

FAKE_USER = {
    "id": "00000000-0000-0000-0000-000000000001",
    "email": "qa@example.com",
    "token": "fake-jwt",
}


class FakeRequest:
    def __init__(self, disconnected_after: int | None = None, disconnect_event: threading.Event | None = None):
        self.calls = 0
        self.disconnected_after = disconnected_after
        self.disconnect_event = disconnect_event

    async def is_disconnected(self) -> bool:
        self.calls += 1
        if self.disconnect_event is not None and self.disconnect_event.is_set():
            return True
        if self.disconnected_after is not None and self.calls >= self.disconnected_after:
            return True
        return False


class TestSseConcurrency(unittest.TestCase):
    def setUp(self):
        rate_limiter.reset()

    def test_ordered_event_delivery_and_multiple_events(self):
        expected = [
            ("tool_start", {"id": "1", "name": "web_search", "summary": "q"}),
            ("tool_result", {"id": "1", "name": "web_search", "status": "success", "summary": "q"}),
            ("sources", {"sources": [{"title": "A", "url": "https://example.com"}]}),
            ("document_sources", {"document_sources": [{"document_id": "d1", "filename": "a.pdf"}]}),
            ("chunk", {"text": "Hello "}),
            ("chunk", {"text": "world!"}),
            ("done", {"status": "complete"}),
        ]

        q: queue.Queue = queue.Queue(maxsize=4)
        cancel = threading.Event()
        worker = threading.Thread(
            target=main._run_producer_to_queue,
            args=(lambda: iter(expected), q, cancel, 0.1),
            daemon=True,
        )
        worker.start()

        async def consume():
            out = []
            async for ev in main._consume_event_queue(q, cancel, FakeRequest().is_disconnected, poll_interval_seconds=0.01):
                out.append(ev)
            return out

        got = asyncio.run(consume())
        worker.join(timeout=2.0)
        self.assertFalse(worker.is_alive())
        self.assertEqual(got, expected)
        self.assertFalse(cancel.is_set())

    def test_queue_saturation_preserves_all_events_without_dropping(self):
        count = 40
        expected = [("chunk", {"text": f"tok-{i}"}) for i in range(count)] + [("done", {"status": "complete"})]
        q: queue.Queue = queue.Queue(maxsize=2)
        cancel = threading.Event()
        worker = threading.Thread(
            target=main._run_producer_to_queue,
            args=(lambda: iter(expected), q, cancel, 0.05),
            daemon=True,
        )
        worker.start()

        async def consume_slowly():
            out = []
            async for ev in main._consume_event_queue(q, cancel, FakeRequest().is_disconnected, poll_interval_seconds=0.005):
                out.append(ev)
                if len(out) % 5 == 0:
                    await asyncio.sleep(0.01)
            return out

        got = asyncio.run(consume_slowly())
        worker.join(timeout=2.0)
        self.assertFalse(worker.is_alive())
        self.assertEqual(got, expected)

    def test_cancellation_while_queue_is_full_exits_without_deadlock(self):
        q: queue.Queue = queue.Queue(maxsize=2)
        cancel = threading.Event()

        def infinite_producer():
            i = 0
            while True:
                yield ("chunk", {"text": str(i)})
                i += 1

        worker = threading.Thread(
            target=main._run_producer_to_queue,
            args=(infinite_producer, q, cancel, 0.05),
            daemon=True,
        )
        worker.start()

        # Let queue saturate completely
        deadline = time.monotonic() + 1.0
        while not q.full() and time.monotonic() < deadline:
            time.sleep(0.01)
        self.assertTrue(q.full())

        cancel.set()
        worker.join(timeout=2.0)
        self.assertFalse(worker.is_alive())

    def test_cancellation_while_upstream_is_silent(self):
        q: queue.Queue = queue.Queue(maxsize=4)
        cancel = threading.Event()
        release_producer = threading.Event()
        disconnect_ev = threading.Event()

        def silent_producer():
            release_producer.wait(timeout=2.0)
            yield ("chunk", {"text": "late"})

        worker = threading.Thread(
            target=main._run_producer_to_queue,
            args=(silent_producer, q, cancel, 0.05),
            daemon=True,
        )
        worker.start()

        async def run():
            async def trigger_disconnect():
                await asyncio.sleep(0.05)
                disconnect_ev.set()

            task = asyncio.create_task(trigger_disconnect())
            events = []
            async for ev in main._consume_event_queue(
                q,
                cancel,
                FakeRequest(disconnect_event=disconnect_ev).is_disconnected,
                poll_interval_seconds=0.01,
            ):
                events.append(ev)
            await task
            return events

        got = asyncio.run(run())
        release_producer.set()
        worker.join(timeout=2.0)
        self.assertEqual(got, [])
        self.assertTrue(cancel.is_set())
        self.assertFalse(worker.is_alive())

    def test_producer_exception_sanitized_and_no_leak(self):
        secret = "SUPER_SECRET_UPSTREAM_TRACE_98765"
        q: queue.Queue = queue.Queue(maxsize=4)
        cancel = threading.Event()

        def exploding_producer():
            yield ("chunk", {"text": "partial"})
            raise RuntimeError(secret)

        worker = threading.Thread(
            target=main._run_producer_to_queue,
            args=(exploding_producer, q, cancel, 0.05),
            daemon=True,
        )
        worker.start()

        async def consume():
            out = []
            async for ev in main._consume_event_queue(q, cancel, FakeRequest().is_disconnected, poll_interval_seconds=0.01):
                out.append(ev)
            return out

        got = asyncio.run(consume())
        worker.join(timeout=2.0)
        self.assertFalse(worker.is_alive())
        self.assertEqual(got[0], ("chunk", {"text": "partial"}))
        self.assertEqual(got[1][0], "error")
        self.assertEqual(got[1][1]["message"], main._SSE_GENERIC_ERROR_MESSAGE)
        self.assertNotIn(secret, json.dumps(got))

    def test_consumer_aclose_sets_cancel_event(self):
        q: queue.Queue = queue.Queue(maxsize=4)
        cancel = threading.Event()
        q.put(("chunk", {"text": "first"}))
        q.put(("chunk", {"text": "second"}))

        async def run():
            gen = main._consume_event_queue(q, cancel, FakeRequest().is_disconnected, poll_interval_seconds=0.01)
            first = await gen.__anext__()
            self.assertEqual(first, ("chunk", {"text": "first"}))
            await gen.aclose()

        asyncio.run(run())
        self.assertTrue(cancel.is_set())

    def test_stream_message_non_blocking_sse_and_summary_task(self):
        fake_ctx = {
            "selected_context": [{"role": "user", "content": "hi"}],
            "assembled_instruction": "sys",
            "execution_context": {"user_id": FAKE_USER["id"], "user_token": FAKE_USER["token"], "document_ids": None},
            "exclude_tools": set(),
            "memory_saved_event": {"content": "remembered", "category": "general", "duplicate": False},
            "dropped_turns": [{"role": "user", "content": "old"}],
            "summary_text": "prev",
            "summary_upto_id": 10,
        }

        def slow_stream(**kwargs):
            time.sleep(0.08)
            yield ("chunk", {"text": "Part 1 "})
            time.sleep(0.08)
            yield ("chunk", {"text": "Part 2"})
            yield ("done", {"status": "complete"})

        req = main.ChatRequest(
            conversation_id=42,
            messages=[main.ChatMessage(role="user", content="hello")],
        )
        bg = BackgroundTasks()
        raw_req = FakeRequest()

        with patch.object(main, "_prepare_context", return_value=fake_ctx), \
             patch.object(main, "build_gemini_contents", return_value=[]), \
             patch.object(main, "run_agent_stream", side_effect=slow_stream):

            async def run():
                ticks = 0

                async def ticker():
                    nonlocal ticks
                    while ticks < 6:
                        await asyncio.sleep(0.02)
                        ticks += 1

                tick_task = asyncio.create_task(ticker())
                resp = await main.stream_message(req, raw_req, bg, user=FAKE_USER)
                self.assertEqual(resp.headers.get("cache-control"), "no-cache")
                self.assertEqual(resp.headers.get("x-accel-buffering"), "no")
                body = []
                async for piece in resp.body_iterator:
                    body.append(piece.decode("utf-8") if isinstance(piece, bytes) else piece)
                await tick_task
                return "".join(body), ticks

            full_body, ticks = asyncio.run(run())

        self.assertGreaterEqual(ticks, 3)
        self.assertIn("event: memory_saved", full_body)
        self.assertIn("event: chunk", full_body)
        self.assertIn("Part 1 ", full_body)
        self.assertIn("Part 2", full_body)
        self.assertIn("event: done", full_body)
        self.assertEqual(len(bg.tasks), 1)
        self.assertIs(bg.tasks[0].func, main._maybe_update_summary_background)

    def test_stream_message_skips_summary_task_on_error(self):
        fake_ctx = {
            "selected_context": [{"role": "user", "content": "hi"}],
            "assembled_instruction": "sys",
            "execution_context": {"user_id": FAKE_USER["id"], "user_token": FAKE_USER["token"], "document_ids": None},
            "exclude_tools": set(),
            "memory_saved_event": None,
            "dropped_turns": [{"role": "user", "content": "old"}],
            "summary_text": "prev",
            "summary_upto_id": 10,
        }

        def failing_stream(**kwargs):
            yield ("chunk", {"text": "partial"})
            raise RuntimeError("INTERNAL_SECRET_BOOM")

        req = main.ChatRequest(
            conversation_id=42,
            messages=[main.ChatMessage(role="user", content="hello")],
        )
        bg = BackgroundTasks()

        with patch.object(main, "_prepare_context", return_value=fake_ctx), \
             patch.object(main, "build_gemini_contents", return_value=[]), \
             patch.object(main, "run_agent_stream", side_effect=failing_stream):

            async def run():
                resp = await main.stream_message(req, FakeRequest(), bg, user=FAKE_USER)
                body = []
                async for piece in resp.body_iterator:
                    body.append(piece.decode("utf-8") if isinstance(piece, bytes) else piece)
                return "".join(body)

            full_body = asyncio.run(run())

        self.assertIn("event: error", full_body)
        self.assertNotIn("INTERNAL_SECRET_BOOM", full_body)
        self.assertEqual(len(bg.tasks), 0)


if __name__ == "__main__":
    unittest.main(verbosity=2)
