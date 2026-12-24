import ast
import math
import operator
from datetime import datetime, timezone
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from pydantic import BaseModel, Field

from tools.document_search import create_document_search_tool
from tools.registry import ToolDefinition, ToolRegistry
from tools.web_search import create_web_search_tool

# ---------------------------------------------------------------------------
# A. Safe AST Calculator (NO eval / exec)
# ---------------------------------------------------------------------------

MAX_EXPR_LENGTH = 200
MAX_EXPONENT = 100
MAX_MAGNITUDE = 1e15

_BINARY_OPS = {
    ast.Add: operator.add,
    ast.Sub: operator.sub,
    ast.Mult: operator.mul,
    ast.Div: operator.truediv,
    ast.FloorDiv: operator.floordiv,
    ast.Mod: operator.mod,
    ast.Pow: operator.pow,
}

_UNARY_OPS = {
    ast.UAdd: operator.pos,
    ast.USub: operator.neg,
}

_SAFE_FUNCTIONS = {
    "abs": abs,
    "round": round,
    "sqrt": math.sqrt,
    "floor": math.floor,
    "ceil": math.ceil,
    "log": math.log,
    "log10": math.log10,
    "sin": math.sin,
    "cos": math.cos,
    "tan": math.tan,
}

_SAFE_CONSTANTS = {
    "pi": math.pi,
    "e": math.e,
}


class CalculatorArgs(BaseModel):
    expression: str = Field(
        min_length=1,
        max_length=MAX_EXPR_LENGTH,
        description="Safe mathematical expression (e.g., '123 * (45 + 6)', 'sqrt(144)', '2 ** 10').",
    )


def _check_magnitude(value: float | int) -> float | int:
    if isinstance(value, bool):
        raise ValueError("Boolean values are not allowed.")
    if not isinstance(value, (int, float)):
        raise ValueError("Unsupported numeric result type.")
    if math.isnan(value) or math.isinf(value):
        raise ValueError("Result is not a finite number.")
    if abs(value) > MAX_MAGNITUDE:
        raise ValueError(f"Value exceeds maximum allowed magnitude ({MAX_MAGNITUDE:.0e}).")
    return value


def _eval_ast_node(node: ast.AST) -> float | int:
    if isinstance(node, ast.Expression):
        return _eval_ast_node(node.body)

    if isinstance(node, ast.Constant):
        if isinstance(node.value, bool) or not isinstance(node.value, (int, float)):
            raise ValueError("Only numeric constants are allowed.")
        return _check_magnitude(node.value)

    if isinstance(node, ast.Name):
        if node.id in _SAFE_CONSTANTS:
            return _SAFE_CONSTANTS[node.id]
        raise ValueError(f"Unsupported identifier: {node.id}")

    if isinstance(node, ast.UnaryOp):
        op_fn = _UNARY_OPS.get(type(node.op))
        if op_fn is None:
            raise ValueError("Unsupported unary operator.")
        return _check_magnitude(op_fn(_eval_ast_node(node.operand)))

    if isinstance(node, ast.BinOp):
        op_fn = _BINARY_OPS.get(type(node.op))
        if op_fn is None:
            raise ValueError("Unsupported binary operator.")
        left = _eval_ast_node(node.left)
        right = _eval_ast_node(node.right)

        if isinstance(node.op, ast.Pow):
            if abs(right) > MAX_EXPONENT:
                raise ValueError(f"Exponent exceeds maximum allowed limit ({MAX_EXPONENT}).")
            if left == 0 and right < 0:
                raise ValueError("Division by zero.")
            if left < 0 and not float(right).is_integer():
                raise ValueError("Complex numbers are not supported.")

        if isinstance(node.op, (ast.Div, ast.FloorDiv, ast.Mod)) and right == 0:
            raise ValueError("Division by zero.")

        result = op_fn(left, right)
        return _check_magnitude(result)

    if isinstance(node, ast.Call):
        if not isinstance(node.func, ast.Name) or node.func.id not in _SAFE_FUNCTIONS:
            raise ValueError("Unsupported function call.")
        if node.keywords:
            raise ValueError("Keyword arguments are not supported.")
        fn = _SAFE_FUNCTIONS[node.func.id]
        evaluated_args = [_eval_ast_node(arg) for arg in node.args]
        if len(evaluated_args) == 0 or len(evaluated_args) > 2:
            raise ValueError("Invalid number of function arguments.")
        if node.func.id == "sqrt" and evaluated_args[0] < 0:
            raise ValueError("Square root of a negative number is not supported.")
        if node.func.id in ("log", "log10") and evaluated_args[0] <= 0:
            raise ValueError("Logarithm input must be positive.")
        result = fn(*evaluated_args)
        return _check_magnitude(result)

    raise ValueError("Unsupported expression syntax.")


def safe_calculate(expression: str) -> float | int:
    cleaned = (expression or "").strip()
    if not cleaned:
        raise ValueError("Expression cannot be empty.")
    if len(cleaned) > MAX_EXPR_LENGTH:
        raise ValueError(f"Expression exceeds maximum length ({MAX_EXPR_LENGTH} characters).")
    try:
        parsed = ast.parse(cleaned, mode="eval")
    except SyntaxError as err:
        raise ValueError("Invalid mathematical expression syntax.") from err
    return _eval_ast_node(parsed)


def _calculator_handler(args: CalculatorArgs) -> dict:
    value = safe_calculate(args.expression)
    return {
        "expression": args.expression.strip(),
        "result": value,
    }


# ---------------------------------------------------------------------------
# B. Current Date & Time (explicit IANA timezone or UTC)
# ---------------------------------------------------------------------------

class DateTimeArgs(BaseModel):
    timezone: str | None = Field(
        default=None,
        max_length=64,
        description=(
            "Optional IANA timezone name (e.g., 'UTC', 'Asia/Kolkata', "
            "'America/New_York'). If omitted, returns UTC explicitly."
        ),
    )


def _datetime_handler(args: DateTimeArgs) -> dict:
    tz_input = (args.timezone or "").strip()
    if not tz_input:
        now = datetime.now(timezone.utc)
        return {
            "iso": now.isoformat(),
            "date": now.strftime("%Y-%m-%d"),
            "time": now.strftime("%H:%M:%S"),
            "weekday": now.strftime("%A"),
            "timezone": "UTC",
            "note": "No timezone was specified, so UTC was used.",
        }

    try:
        zone = ZoneInfo(tz_input)
    except ZoneInfoNotFoundError as err:
        raise ValueError(
            f"Unknown IANA timezone '{tz_input}'. Use a valid name like 'UTC' or 'Asia/Kolkata'."
        ) from err

    now = datetime.now(zone)
    return {
        "iso": now.isoformat(),
        "date": now.strftime("%Y-%m-%d"),
        "time": now.strftime("%H:%M:%S"),
        "weekday": now.strftime("%A"),
        "timezone": tz_input,
        "utc_offset": now.strftime("%z"),
    }


# ---------------------------------------------------------------------------
# Default Registry Factory
# ---------------------------------------------------------------------------

def create_default_registry() -> ToolRegistry:
    registry = ToolRegistry()

    registry.register(
        ToolDefinition(
            name="calculator",
            description=(
                "Safely evaluate arithmetic and basic mathematical expressions "
                "(+, -, *, /, //, %, **, parentheses, abs, round, sqrt, floor, "
                "ceil, log, log10, sin, cos, tan, pi, e). Use this whenever "
                "exact numeric calculation is required."
            ),
            parameters_schema=CalculatorArgs.model_json_schema(),
            args_model=CalculatorArgs,
            handler=_calculator_handler,
            timeout_seconds=3.0,
            max_output_chars=1000,
        )
    )

    registry.register(
        ToolDefinition(
            name="get_current_datetime",
            description=(
                "Return the current date, time, and weekday. Pass an explicit "
                "IANA timezone (e.g. 'Asia/Kolkata', 'America/New_York') if the "
                "user specifies one; otherwise UTC is returned explicitly."
            ),
            parameters_schema=DateTimeArgs.model_json_schema(),
            args_model=DateTimeArgs,
            handler=_datetime_handler,
            timeout_seconds=3.0,
            max_output_chars=1000,
        )
    )

    web_search_tool = create_web_search_tool()
    if web_search_tool is not None:
        registry.register(web_search_tool)

    registry.register(create_document_search_tool())

    return registry
