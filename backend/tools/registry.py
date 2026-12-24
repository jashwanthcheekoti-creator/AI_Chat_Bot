from dataclasses import dataclass, field
from typing import Any, Callable

from google.genai import types
from pydantic import BaseModel


@dataclass(frozen=True)
class ToolDefinition:
    """
    Declarative specification for an executable NEXUS AI tool.
    """
    name: str
    description: str
    parameters_schema: dict[str, Any]
    args_model: type[BaseModel]
    handler: Callable[[BaseModel], dict[str, Any]]
    timeout_seconds: float = 5.0
    max_output_chars: int = 2000
    requires_auth: bool = True
    requires_context: bool = False
    metadata: dict[str, Any] = field(default_factory=dict)

    def to_function_declaration(self) -> types.FunctionDeclaration:
        return types.FunctionDeclaration(
            name=self.name,
            description=self.description,
            parameters_json_schema=self.parameters_schema,
        )


class ToolRegistry:
    """
    Central registry mapping tool names to validated ToolDefinition entries.
    """

    def __init__(self) -> None:
        self._tools: dict[str, ToolDefinition] = {}

    def register(self, tool: ToolDefinition) -> None:
        if not tool.name or not isinstance(tool.name, str):
            raise ValueError("Tool name must be a non-empty string.")
        if tool.name in self._tools:
            raise ValueError(f"Tool '{tool.name}' is already registered.")
        self._tools[tool.name] = tool

    def get(self, name: str) -> ToolDefinition | None:
        return self._tools.get(name)

    def list_names(self) -> list[str]:
        return list(self._tools.keys())

    def to_gemini_tool(
        self,
        exclude_names: set[str] | None = None,
    ) -> types.Tool | None:
        excluded = exclude_names or set()
        declarations = [
            tool.to_function_declaration()
            for tool in self._tools.values()
            if tool.name not in excluded
        ]
        if not declarations:
            return None
        return types.Tool(function_declarations=declarations)

    def estimate_declaration_tokens(
        self,
        exclude_names: set[str] | None = None,
    ) -> int:
        """
        Conservative local estimate of token overhead for all active tool declarations.
        """
        import json
        import math

        excluded = exclude_names or set()
        payload = [
            {
                "name": t.name,
                "description": t.description,
                "parameters": t.parameters_schema,
            }
            for t in self._tools.values()
            if t.name not in excluded
        ]
        if not payload:
            return 0
        return math.ceil(len(json.dumps(payload)) / 3.5) + 16
