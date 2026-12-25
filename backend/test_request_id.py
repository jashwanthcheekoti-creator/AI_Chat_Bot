import os
import sys
import unittest

from fastapi.testclient import TestClient

sys.path.insert(0, os.path.dirname(__file__))

import main


class TestRequestCorrelationId(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(main.app)

    def test_missing_request_id_generates_unique_id(self):
        r1 = self.client.get("/health")
        r2 = self.client.get("/health")
        self.assertEqual(r1.status_code, 200)
        self.assertEqual(r2.status_code, 200)
        id1 = r1.headers.get("X-Request-ID")
        id2 = r2.headers.get("X-Request-ID")
        self.assertTrue(id1 and len(id1) == 32)
        self.assertTrue(id2 and len(id2) == 32)
        self.assertNotEqual(id1, id2)

    def test_valid_incoming_request_id_preserved(self):
        custom = "client-req_123.abc"
        r = self.client.get("/health", headers={"X-Request-ID": custom})
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.headers.get("X-Request-ID"), custom)

    def test_invalid_incoming_request_id_replaced(self):
        for bad in ["bad id with spaces", "bad\r\nInjected: 1", "x" * 100, "<script>"]:
            r = self.client.get("/health", headers={"X-Request-ID": bad.replace("\r", "").replace("\n", "")})
            self.assertEqual(r.status_code, 200)
            returned = r.headers.get("X-Request-ID")
            self.assertTrue(returned)
            self.assertNotEqual(returned, bad)
            self.assertEqual(len(returned), 32)

    def test_resolve_request_id_rejects_crlf_and_overlong(self):
        self.assertEqual(len(main._resolve_request_id("ok\r\nevil")), 32)
        self.assertEqual(len(main._resolve_request_id("a" * 65)), 32)
        self.assertEqual(main._resolve_request_id("valid-ID_09.1"), "valid-ID_09.1")

    def test_unauthenticated_stream_still_returns_request_id(self):
        r = self.client.post("/chat/stream", json={"messages": [{"role": "user", "content": "hi"}]})
        self.assertEqual(r.status_code, 401)
        self.assertTrue(r.headers.get("X-Request-ID"))

    def test_authenticated_sse_stream_returns_request_id_and_logs_safely(self):
        import concurrent.futures
        from unittest.mock import patch

        fake_user = {"id": "00000000-0000-0000-0000-000000000001", "email": "qa@example.com", "token": "SECRET_JWT_XYZ"}
        fake_ctx = {
            "selected_context": [{"role": "user", "content": "SECRET_PROMPT_BODY"}],
            "assembled_instruction": "sys",
            "execution_context": {"user_id": fake_user["id"], "user_token": fake_user["token"], "document_ids": None},
            "exclude_tools": set(),
            "memory_saved_event": None,
            "dropped_turns": [],
            "summary_text": None,
            "summary_upto_id": None,
        }

        def fake_stream(**kwargs):
            yield ("chunk", {"text": "ok"})
            yield ("done", {"status": "complete"})

        main.app.dependency_overrides[main.require_authenticated_user] = lambda: fake_user
        try:
            with patch.object(main, "_prepare_context", return_value=fake_ctx), \
                 patch.object(main, "build_gemini_contents", return_value=[]), \
                 patch.object(main, "run_agent_stream", side_effect=fake_stream), \
                 self.assertLogs(level="INFO") as logs:
                r = self.client.post(
                    "/chat/stream",
                    headers={"X-Request-ID": "sse-trace-001", "Authorization": "Bearer SECRET_JWT_XYZ"},
                    json={"messages": [{"role": "user", "content": "SECRET_PROMPT_BODY"}]},
                )
            self.assertEqual(r.status_code, 200)
            self.assertEqual(r.headers.get("X-Request-ID"), "sse-trace-001")
            joined_logs = "\n".join(logs.output)
            self.assertIn("req_id=sse-trace-001", joined_logs)
            self.assertNotIn("SECRET_JWT_XYZ", joined_logs)
            self.assertNotIn("SECRET_PROMPT_BODY", joined_logs)

            # Concurrent requests preserve distinct X-Request-ID headers
            def hit(rid):
                return self.client.get("/health", headers={"X-Request-ID": rid}).headers.get("X-Request-ID")

            with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
                ids = [f"concurrent-{i}" for i in range(8)]
                got = list(pool.map(hit, ids))
            self.assertEqual(got, ids)
        finally:
            main.app.dependency_overrides.clear()

    def test_concurrent_sse_worker_exceptions_log_distinct_request_ids(self):
        import concurrent.futures
        from unittest.mock import patch

        fake_user = {"id": "00000000-0000-0000-0000-000000000001", "email": "qa@example.com", "token": "SECRET_JWT_ABC"}
        fake_ctx = {
            "selected_context": [{"role": "user", "content": "SECRET_PROMPT_ABC"}],
            "assembled_instruction": "sys",
            "execution_context": {"user_id": fake_user["id"], "user_token": fake_user["token"], "document_ids": None},
            "exclude_tools": set(),
            "memory_saved_event": None,
            "dropped_turns": [],
            "summary_text": None,
            "summary_upto_id": None,
        }

        def failing_stream(**kwargs):
            raise RuntimeError("boom-simulated-failure")
            yield  # pragma: no cover

        req_ids = [f"sse-err-{i}" for i in range(4)]

        def run_one(rid):
            return self.client.post(
                "/chat/stream",
                headers={"X-Request-ID": rid, "Authorization": "Bearer SECRET_JWT_ABC"},
                json={"messages": [{"role": "user", "content": "SECRET_PROMPT_ABC"}]},
            )

        main.app.dependency_overrides[main.require_authenticated_user] = lambda: fake_user
        try:
            with patch.object(main, "_prepare_context", return_value=fake_ctx), \
                 patch.object(main, "build_gemini_contents", return_value=[]), \
                 patch.object(main, "run_agent_stream", side_effect=failing_stream), \
                 self.assertLogs(level="INFO") as logs:
                with concurrent.futures.ThreadPoolExecutor(max_workers=4) as pool:
                    responses = list(pool.map(run_one, req_ids))

            self.assertEqual([r.status_code for r in responses], [200] * 4)
            self.assertEqual([r.headers.get("X-Request-ID") for r in responses], req_ids)

            error_lines = [line for line in logs.output if "Gemini streaming failed." in line]
            self.assertEqual(len(error_lines), 4)
            for rid in req_ids:
                self.assertTrue(any(f"req_id={rid} Gemini streaming failed." in line for line in error_lines))

            joined = "\n".join(logs.output)
            self.assertNotIn("SECRET_JWT_ABC", joined)
            self.assertNotIn("SECRET_PROMPT_ABC", joined)
        finally:
            main.app.dependency_overrides.clear()


if __name__ == "__main__":
    unittest.main(verbosity=2)
