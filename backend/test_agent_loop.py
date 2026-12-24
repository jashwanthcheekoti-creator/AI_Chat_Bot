import sys
import time
from pathlib import Path
from types import SimpleNamespace

sys.path.insert(0, str(Path(__file__).resolve().parent))

from google.genai import types
from pydantic import BaseModel

from agent_loop import run_agent_stream
from tools import ToolDefinition, ToolExecutor, ToolRegistry, create_default_registry
from tools.builtin_tools import safe_calculate


class _SleepArgs(BaseModel):
    seconds: float = 0.0


class _BigOutputArgs(BaseModel):
    size: int = 5000


def _fake_stream_chunk(parts=None, text=None):
    return SimpleNamespace(
        text=text,
        candidates=[SimpleNamespace(content=SimpleNamespace(parts=parts or []))],
    )


def _fake_fc_part(name, args, call_id="c1", thought_signature=b"sig-xyz"):
    fc = types.FunctionCall(id=call_id, name=name, args=args)
    return SimpleNamespace(text=None, function_call=fc, thought_signature=thought_signature)


class _FakeClient:
    def __init__(self, rounds):
        self._rounds = list(rounds)
        self.calls = []
        self.models = self

    def generate_content_stream(self, *, model, contents, config):
        self.calls.append({"model": model, "contents": list(contents), "config": config})
        if not self._rounds:
            return []
        return self._rounds.pop(0)


# ---------------------------------------------------------------------------
# 1. Calculator tests
# ---------------------------------------------------------------------------

def test_calculator_valid():
    assert safe_calculate("2 + 3 * (4 + 5)") == 29
    assert safe_calculate("sqrt(144)") == 12.0
    assert safe_calculate("2 ** 10") == 1024
    assert safe_calculate("round(pi, 2)") == 3.14
    assert safe_calculate("-abs(-7)") == -7


def test_calculator_invalid_and_limits():
    for bad in [
        "__import__('os').system('echo hi')",
        "eval('1+1')",
        "open('/etc/passwd')",
        "1 / 0",
        "10 // 0",
        "2 ** 101",
        "10 ** 20",
        "sqrt(-1)",
        "log(0)",
        "1 +",
        "a" * 201,
        "True + 1",
    ]:
        try:
            safe_calculate(bad)
            raise AssertionError(f"Expected ValueError for: {bad}")
        except ValueError:
            pass


# ---------------------------------------------------------------------------
# 2. Date/time tests
# ---------------------------------------------------------------------------

def test_datetime_timezones():
    reg = create_default_registry()
    ex = ToolExecutor(reg)

    r_utc = ex.execute("get_current_datetime", {})
    assert r_utc.ok and r_utc.response["timezone"] == "UTC"

    r_ist = ex.execute("get_current_datetime", {"timezone": "Asia/Kolkata"})
    assert r_ist.ok and r_ist.response["timezone"] == "Asia/Kolkata"

    r_bad = ex.execute("get_current_datetime", {"timezone": "Mars/Olympus"})
    assert not r_bad.ok and "Unknown IANA timezone" in r_bad.response["error"]


# ---------------------------------------------------------------------------
# 3. Validation, unknown tool, timeout, truncation
# ---------------------------------------------------------------------------

def test_validation_unknown_timeout_truncation():
    reg = create_default_registry()
    reg.register(
        ToolDefinition(
            name="slow",
            description="Sleeps",
            parameters_schema=_SleepArgs.model_json_schema(),
            args_model=_SleepArgs,
            handler=lambda a: (time.sleep(a.seconds), {"ok": True})[1],
            timeout_seconds=0.1,
            max_output_chars=200,
        )
    )
    reg.register(
        ToolDefinition(
            name="big",
            description="Returns big text",
            parameters_schema=_BigOutputArgs.model_json_schema(),
            args_model=_BigOutputArgs,
            handler=lambda a: {"text": "x" * a.size},
            timeout_seconds=2.0,
            max_output_chars=200,
        )
    )
    ex = ToolExecutor(reg)

    # Unknown tool
    u = ex.execute("nonexistent", {})
    assert not u.ok and "Unknown tool" in u.response["error"]

    # Invalid args
    bad = ex.execute("calculator", {})
    assert not bad.ok and "Invalid arguments" in bad.response["error"]

    # Timeout
    slow = ex.execute("slow", {"seconds": 0.6})
    assert not slow.ok and "timed out" in slow.response["error"]

    # Truncation
    big = ex.execute("big", {"size": 2000})
    assert big.ok and big.truncated is True and big.response["result_truncated"] is True


# ---------------------------------------------------------------------------
# 4. Agent loop: multi-call, multi-round, thought_signature, recovery, limits
# ---------------------------------------------------------------------------

def test_agent_loop_multiple_calls_and_rounds():
    reg = create_default_registry()
    ex = ToolExecutor(reg)

    fc1 = _fake_fc_part("calculator", {"expression": "10 * 5"}, call_id="c1", thought_signature=b"sig-1")
    fc2 = _fake_fc_part("get_current_datetime", {"timezone": "UTC"}, call_id="c2", thought_signature=b"sig-2")
    fc3 = _fake_fc_part("calculator", {"expression": "1 / 0"}, call_id="c3", thought_signature=b"sig-3")

    fake_client = _FakeClient([
        [_fake_stream_chunk(parts=[fc1, fc2])],
        [_fake_stream_chunk(parts=[fc3])],
        [_fake_stream_chunk(text="Result is 50 and division by zero failed gracefully.")],
    ])

    events = list(
        run_agent_stream(
            client=fake_client,
            model="test-model",
            contents=[types.Content(role="user", parts=[types.Part.from_text(text="Compute")])],
            system_instruction="BASE",
            max_output_tokens=256,
            input_budget_tokens=8000,
            registry=reg,
            executor=ex,
        )
    )

    types_seq = [e[0] for e in events]
    assert types_seq.count("tool_start") == 3
    assert types_seq.count("tool_result") == 2
    assert types_seq.count("tool_error") == 1
    assert types_seq[-2:] == ["chunk", "done"]

    # Verify original thought_signature was preserved in round 2 contents
    round2_model_msg = fake_client.calls[1]["contents"][1]
    assert round2_model_msg.role == "model"
    assert round2_model_msg.parts[0].thought_signature == b"sig-1"

    # Verify tool output never leaked into text chunks
    text_out = "".join(p["text"] for t, p in events if t == "chunk")
    assert text_out == "Result is 50 and division by zero failed gracefully."


def test_agent_loop_max_rounds():
    reg = create_default_registry()
    ex = ToolExecutor(reg)
    loop_round = [_fake_stream_chunk(parts=[_fake_fc_part("calculator", {"expression": "1+1"})])]
    fake_client = _FakeClient([loop_round, loop_round, loop_round, loop_round])

    events = list(
        run_agent_stream(
            client=fake_client,
            model="test-model",
            contents=[types.Content(role="user", parts=[types.Part.from_text(text="loop")])],
            system_instruction="BASE",
            max_output_tokens=256,
            input_budget_tokens=8000,
            registry=reg,
            executor=ex,
            max_steps=4,
        )
    )
    assert len(fake_client.calls) == 4
    assert events[-1][0] == "error"
    assert "maximum number of tool steps" in events[-1][1]["message"]


def test_agent_loop_cancellation_and_budget():
    reg = create_default_registry()
    ex = ToolExecutor(reg)

    # Immediate cancellation
    fake_client = _FakeClient([])
    events = list(
        run_agent_stream(
            client=fake_client,
            model="test-model",
            contents=[types.Content(role="user", parts=[types.Part.from_text(text="hi")])],
            system_instruction="BASE",
            max_output_tokens=256,
            input_budget_tokens=8000,
            registry=reg,
            executor=ex,
            is_cancelled=lambda: True,
        )
    )
    assert events == [] and len(fake_client.calls) == 0

    # Budget exceeded before call
    events = list(
        run_agent_stream(
            client=fake_client,
            model="test-model",
            contents=[types.Content(role="user", parts=[types.Part.from_text(text="x" * 2000)])],
            system_instruction="BASE",
            max_output_tokens=256,
            input_budget_tokens=100,
            registry=reg,
            executor=ex,
        )
    )
    assert len(events) == 1 and events[0][0] == "error"
    assert "token budget" in events[0][1]["message"]


def test_bounded_executor_prevents_worker_accumulation():
    reg = ToolRegistry()
    reg.register(
        ToolDefinition(
            name="hang",
            description="Hangs briefly",
            parameters_schema=_SleepArgs.model_json_schema(),
            args_model=_SleepArgs,
            handler=lambda a: (time.sleep(a.seconds), {"ok": True})[1],
            timeout_seconds=0.05,
            max_output_chars=200,
        )
    )
    ex = ToolExecutor(reg, max_workers=1)
    first = ex.execute("hang", {"seconds": 0.4})
    assert not first.ok and "timed out" in first.response["error"]

    # While the single worker is still occupied, second call must fail fast as busy
    second = ex.execute("hang", {"seconds": 0.1})
    assert not second.ok and "busy" in second.response["error"].lower()

    time.sleep(0.45)
    # Once released, the slot is usable again
    third = ex.execute("hang", {"seconds": 0.0})
    assert third.ok and third.response == {"ok": True}


if __name__ == "__main__":
    test_calculator_valid()
    test_calculator_invalid_and_limits()
    test_datetime_timezones()
    test_validation_unknown_timeout_truncation()
    test_agent_loop_multiple_calls_and_rounds()
    test_agent_loop_max_rounds()
    test_agent_loop_cancellation_and_budget()
    test_bounded_executor_prevents_worker_accumulation()
    print("ALL_AGENT_LOOP_TESTS_PASSED (8/8)")
