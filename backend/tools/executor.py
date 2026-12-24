import json
import logging
import threading
from concurrent.futures import ThreadPoolExecutor, TimeoutError as FuturesTimeoutError
from dataclasses import dataclass
from typing import Any

from pydantic import ValidationError

from tools.registry import ToolRegistry

DEFAULT_MAX_WORKERS = 4


@dataclass(frozen=True)
class ToolExecutionResult:
    name: str
    call_id: str | None
    ok: bool
    response: dict[str, Any]
    summary: str
    truncated: bool = False


def _truncate_json_safe(data: dict[str, Any], max_chars: int) -> tuple[dict[str, Any], bool]:
    encoded = json.dumps(data, ensure_ascii=False)
    if len(encoded) <= max_chars:
        return data, False

    clipped = encoded[: max(64, max_chars - 64)]
    return {
        "result_truncated": True,
        "preview": clipped + "...",
    }, True


class ToolExecutor:
    """
    Safely executes registered tools using a single BOUNDED shared thread pool:
    - Argument validation via Pydantic model.
    - Bounded concurrency via Semaphore (prevents worker accumulation when tools hang).
    - Explicit timeout enforcement.
    - Output size truncation.
    - Structured error responses (never crashes the agent loop).
    """

    def __init__(
        self,
        registry: ToolRegistry,
        max_workers: int = DEFAULT_MAX_WORKERS,
    ) -> None:
        self._registry = registry
        self._max_workers = max(1, int(max_workers))
        self._pool = ThreadPoolExecutor(
            max_workers=self._max_workers,
            thread_name_prefix="nexus-tool",
        )
        self._slots = threading.Semaphore(self._max_workers)

    def _run_with_slot(self, handler, validated_args, context=None, pass_context=False):
        try:
            if pass_context:
                return handler(validated_args, context=context)
            return handler(validated_args)
        finally:
            self._slots.release()

    def execute(
        self,
        name: str,
        raw_args: dict[str, Any] | None,
        call_id: str | None = None,
        context: dict[str, Any] | None = None,
    ) -> ToolExecutionResult:
        tool = self._registry.get(name)
        if tool is None:
            return ToolExecutionResult(
                name=name,
                call_id=call_id,
                ok=False,
                response={"error": f"Unknown tool: {name}"},
                summary="Unknown tool requested",
            )

        args_dict = raw_args if isinstance(raw_args, dict) else {}
        try:
            validated_args = tool.args_model.model_validate(args_dict)
        except ValidationError as err:
            first_msg = err.errors()[0]["msg"] if err.errors() else "Invalid arguments."
            return ToolExecutionResult(
                name=name,
                call_id=call_id,
                ok=False,
                response={"error": f"Invalid arguments: {first_msg}"},
                summary="Invalid tool arguments",
            )

        if not self._slots.acquire(blocking=False):
            logging.warning(
                "Tool '%s' rejected: all %s tool workers are busy.",
                name,
                self._max_workers,
            )
            return ToolExecutionResult(
                name=name,
                call_id=call_id,
                ok=False,
                response={"error": "Tool executor is temporarily busy. Please retry."},
                summary="Executor busy",
            )

        try:
            future = self._pool.submit(
                self._run_with_slot,
                tool.handler,
                validated_args,
                context,
                tool.requires_context,
            )
        except Exception:
            self._slots.release()
            logging.exception("Failed to submit tool '%s' to executor pool.", name)
            return ToolExecutionResult(
                name=name,
                call_id=call_id,
                ok=False,
                response={"error": f"Tool '{name}' could not be started."},
                summary="Execution error",
            )

        try:
            raw_result = future.result(timeout=tool.timeout_seconds)
            if not isinstance(raw_result, dict):
                raw_result = {"result": raw_result}

            bounded, truncated = _truncate_json_safe(
                raw_result, tool.max_output_chars
            )
            summary = "Result returned (truncated)" if truncated else "Completed"
            return ToolExecutionResult(
                name=name,
                call_id=call_id,
                ok=True,
                response=bounded,
                summary=summary,
                truncated=truncated,
            )
        except FuturesTimeoutError:
            future.cancel()
            logging.warning("Tool '%s' timed out after %ss.", name, tool.timeout_seconds)
            return ToolExecutionResult(
                name=name,
                call_id=call_id,
                ok=False,
                response={"error": f"Tool '{name}' timed out after {tool.timeout_seconds}s."},
                summary="Timed out",
            )
        except ValueError as err:
            return ToolExecutionResult(
                name=name,
                call_id=call_id,
                ok=False,
                response={"error": str(err)},
                summary=str(err)[:80],
            )
        except Exception:
            logging.exception("Tool '%s' execution failed.", name)
            return ToolExecutionResult(
                name=name,
                call_id=call_id,
                ok=False,
                response={"error": f"Tool '{name}' failed while executing."},
                summary="Execution error",
            )
