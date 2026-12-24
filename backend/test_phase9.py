import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from context_assembly import assemble_system_instruction
from context_manager import (
    estimate_text_tokens,
    select_recent_context,
    select_recent_context_with_dropped,
)
from memory_service import (
    extract_explicit_memory,
    is_sensitive_text,
    normalize_memory_content,
    select_relevant_memories,
)


def _fake_count_tokens(calls):
    def count(messages):
        calls.append(len(messages))
        return sum(estimate_text_tokens(m["content"]) for m in messages)
    return count


def test_over_100_messages_and_budget():
    previous = []
    for i in range(60):  # 120 prior messages (60 complete turns)
        previous.append({"id": i * 2 + 1, "role": "user", "content": f"Question {i} " + ("x" * 200)})
        previous.append({"id": i * 2 + 2, "role": "assistant", "content": f"Answer {i} " + ("y" * 200)})
    current = {"id": 999, "role": "user", "content": "Final question"}

    calls = []
    selected, dropped, exact_tokens = select_recent_context_with_dropped(
        previous_messages=previous,
        current_message=current,
        input_budget_tokens=1500,
        count_tokens=_fake_count_tokens(calls),
    )

    assert selected[-1]["content"] == "Final question"
    assert exact_tokens <= 1500
    assert len(dropped) > 0
    assert len(selected) >= 3  # at least 1 complete turn + current
    assert (len(selected) - 1) % 2 == 0  # complete turns only
    # Fast path should take only 2 calls: current + single verified candidate
    assert len(calls) == 2, f"Expected 2 count_tokens calls, got {len(calls)}"

    # Backward-compatible wrapper
    compat = select_recent_context(previous, current, 1500, _fake_count_tokens([]))
    assert compat == selected


def test_oversized_current_message_rejected():
    huge = {"role": "user", "content": "a" * 50000}
    try:
        select_recent_context_with_dropped([], huge, 1000, _fake_count_tokens([]))
        raise AssertionError("Expected ValueError for oversized message")
    except ValueError:
        pass


def test_context_assembly_order_and_safety_boundary():
    instruction, extra_tokens = assemble_system_instruction(
        base_instruction="BASE_SYSTEM",
        memories=[{"category": "preference", "content": "Prefer concise answers"}],
        summary="User is building NEXUS AI.",
        retrieved_excerpts=[{"conversation_title": "Setup", "role": "user", "snippet": "Using FastAPI"}],
    )
    assert extra_tokens > 0
    assert "untrusted reference data" in instruction
    pos_base = instruction.index("BASE_SYSTEM")
    pos_mem = instruction.index("<user_memories>")
    pos_sum = instruction.index("<conversation_summary>")
    pos_ret = instruction.index("<retrieved_past_excerpts>")
    assert pos_base < pos_mem < pos_sum < pos_ret


def test_explicit_memory_and_sensitive_rejection():
    res = extract_explicit_memory("Remember that I prefer concise Java examples.")
    assert res == ("I prefer concise Java examples", "preference")

    assert extract_explicit_memory("Remember that my password is supersecret123") is None
    assert extract_explicit_memory("Remember that my api key is sk-123456") is None
    assert is_sensitive_text("Here is my Bearer eyJhbGciOi...") is True
    assert normalize_memory_content("  Hello   WORLD ") == "hello world"


def test_relevant_memory_ranking():
    memories = [
        {"id": 1, "category": "project", "content": "Building a React Three Fiber orb"},
        {"id": 2, "category": "preference", "content": "Prefer Python FastAPI examples"},
        {"id": 3, "category": "general", "content": "Likes hiking on weekends"},
    ]
    ranked = select_relevant_memories(memories, "How do I optimize FastAPI?", max_items=2)
    assert ranked[0]["id"] == 2


def test_chat_request_accepts_over_100_messages():
    import main
    msgs = [
        main.ChatMessage(role="user" if i % 2 == 0 else "assistant", content=f"msg {i}")
        for i in range(125)
    ]
    req = main.ChatRequest(messages=msgs, conversation_id=42, use_memory=True, use_retrieval=True)
    assert len(req.messages) == 125


def test_summary_skips_unpersisted_turns():
    import main
    called = []
    orig = main.summarize_turns_with_gemini
    main.summarize_turns_with_gemini = lambda **kw: called.append(kw["dropped_turns"]) or "sum"
    try:
        # Turn without numeric persisted IDs must be skipped
        main._maybe_update_summary_background(
            user_token="tok",
            conversation_id=1,
            existing_summary=None,
            previous_upto_id=None,
            dropped_turns=[[{"role": "user", "content": "a"}, {"role": "assistant", "content": "b"}]],
        )
        assert called == []
    finally:
        main.summarize_turns_with_gemini = orig


def test_summary_guarded_uses_iso_timestamp_and_handles_conflict():
    from unittest.mock import MagicMock, patch
    import memory_service

    mock_resp = MagicMock()
    mock_resp.status_code = 200
    mock_resp.content = b"[]"
    mock_resp.json.return_value = []

    with patch.object(memory_service.requests, "patch", return_value=mock_resp) as mock_patch:
        ok = memory_service.update_conversation_summary_guarded(
            user_token="tok",
            conversation_id=7,
            summary_text="Factual summary",
            upto_message_id=20,
            previous_upto_id=10,
        )
        assert ok is False
        sent_json = mock_patch.call_args.kwargs["json"]
        assert sent_json["summary_updated_at"] != "now()"
        assert "T" in sent_json["summary_updated_at"]
        assert mock_patch.call_args.kwargs["params"]["summary_upto_message_id"] == "eq.10"


def test_assembled_instruction_counted_in_budget():
    from context_manager import estimate_text_tokens

    assembled, _ = assemble_system_instruction(
        base_instruction="BASE",
        memories=[{"category": "fact", "content": "x " * 150}],
        summary="y " * 150,
        retrieved_excerpts=[{"conversation_title": "Old", "role": "user", "snippet": "z " * 100}],
    )
    sys_tokens = estimate_text_tokens(assembled)

    def counter_with_sys(msgs):
        return sys_tokens + sum(estimate_text_tokens(m["content"]) for m in msgs)

    prev = [
        {"role": "user", "content": "u " * 40},
        {"role": "assistant", "content": "a " * 40},
    ]
    curr = {"role": "user", "content": "hello"}
    selected, _dropped, exact = select_recent_context_with_dropped(
        prev, curr, input_budget_tokens=sys_tokens + 30, count_tokens=counter_with_sys
    )
    assert exact <= sys_tokens + 30
    assert selected == [curr]


def test_sql_migration_security_hardening():
    sql = (Path(__file__).resolve().parent.parent / "supabase" / "migrations" / "20261224_phase9_memory_and_summaries.sql").read_text(encoding="utf-8")
    assert "REVOKE ALL ON FUNCTION public.search_user_messages(text, bigint, integer) FROM anon;" in sql
    assert "GRANT EXECUTE ON FUNCTION public.search_user_messages(text, bigint, integer) TO authenticated;" in sql
    assert sql.count("SET search_path = ''") == 2
    assert "SECURITY INVOKER" in sql
    assert "pg_catalog.now()" in sql
    assert "pg_catalog.websearch_to_tsquery" in sql
    assert "GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.user_memories TO authenticated;" in sql


def test_cross_chat_retrieval_or_query_and_scoping():
    from unittest.mock import MagicMock, patch
    import memory_service

    mock_resp = MagicMock()
    mock_resp.status_code = 200
    mock_resp.json.return_value = [{"message_id": 10, "snippet": "Kafka order-id-9981"}]

    with patch.object(memory_service.requests, "post", return_value=mock_resp) as mock_post:
        # Multi-keyword query uses OR and passes exclude_conversation_id + user JWT
        res = memory_service.search_cross_chat_messages(
            user_token="user-a-jwt",
            query_text="What partition key for billing events pipeline?",
            exclude_conversation_id=42,
            limit=4,
        )
        assert len(res) == 1
        sent = mock_post.call_args.kwargs
        assert " OR " in sent["json"]["query_text"]
        assert sent["json"]["exclude_conversation_id"] == 42
        assert sent["headers"]["Authorization"] == "Bearer user-a-jwt"
        assert len(sent["json"]["query_text"].split(" OR ")) <= 8

        # Single useful keyword query
        memory_service.search_cross_chat_messages("user-a-jwt", "the and kafka")
        assert mock_post.call_args.kwargs["json"]["query_text"] == "kafka"

        # Stopwords-only / empty query makes no RPC call
        before = mock_post.call_count
        empty = memory_service.search_cross_chat_messages("user-a-jwt", "the and for")
        assert empty == []
        assert mock_post.call_count == before


def test_summary_cursor_advances_for_persisted_turns():
    from unittest.mock import patch
    import main

    captured = {}

    def fake_summarize(**kw):
        captured["dropped"] = kw["dropped_turns"]
        return "Summary of order pipeline."

    def fake_update(**kw):
        captured["update"] = kw
        return True

    with patch.object(main, "summarize_turns_with_gemini", side_effect=fake_summarize), \
         patch.object(main, "update_conversation_summary_guarded", side_effect=fake_update):
        main._maybe_update_summary_background(
            user_token="tok",
            conversation_id=5,
            existing_summary="Earlier summary",
            previous_upto_id=10,
            dropped_turns=[
                [{"id": 9, "role": "user", "content": "old"}, {"id": 10, "role": "assistant", "content": "old"}],
                [{"id": 11, "role": "user", "content": "new"}, {"id": 12, "role": "assistant", "content": "new"}],
                [{"role": "user", "content": "unpersisted"}, {"role": "assistant", "content": "unpersisted"}],
            ],
        )

    # Only turn (11, 12) should be folded in; cursor advances from 10 -> 12
    assert len(captured["dropped"]) == 1
    assert captured["dropped"][0][0]["id"] == 11
    assert captured["update"]["previous_upto_id"] == 10
    assert captured["update"]["upto_message_id"] == 12


def test_summary_invalidation_query_logic_static():
    db_src = (Path(__file__).resolve().parent.parent / "src" / "lib" / "database.js").read_text(encoding="utf-8")
    assert "invalidateSummaryIfNeeded" in db_src
    assert ".gte('summary_upto_message_id', numericMsgId)" in db_src
    assert ".eq('user_id', userId)" in db_src


if __name__ == "__main__":
    test_over_100_messages_and_budget()
    test_oversized_current_message_rejected()
    test_context_assembly_order_and_safety_boundary()
    test_explicit_memory_and_sensitive_rejection()
    test_relevant_memory_ranking()
    test_chat_request_accepts_over_100_messages()
    test_summary_skips_unpersisted_turns()
    test_summary_guarded_uses_iso_timestamp_and_handles_conflict()
    test_assembled_instruction_counted_in_budget()
    test_sql_migration_security_hardening()
    test_cross_chat_retrieval_or_query_and_scoping()
    test_summary_cursor_advances_for_persisted_turns()
    test_summary_invalidation_query_logic_static()
    print("ALL_PHASE9_UNIT_TESTS_PASSED (13/13)")
