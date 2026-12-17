"""Minimal AgentScope stub so QwenPaw channel load works without the real SDK.

Lucent strips agentscope from uv deps (IM-only sidecar). Plugin load and
``Config()`` still import a handful of agentscope symbols via QwenPaw
validators / tools metadata. This stub satisfies those imports; it is not a
working LLM runtime.
"""

from __future__ import annotations

import enum
import importlib.abc
import importlib.machinery
import importlib.util
import sys
import types
from typing import Any


class _StubMeta(type):
    def __instancecheck__(cls, instance: Any) -> bool:  # noqa: N804
        return True

    def __subclasscheck__(cls, subclass: type) -> bool:  # noqa: N804
        return True


class _Stub(metaclass=_StubMeta):
    def __init__(self, *args: Any, **kwargs: Any) -> None:
        for key, value in kwargs.items():
            setattr(self, key, value)

    def __call__(self, *args: Any, **kwargs: Any) -> Any:
        return self

    def __await__(self):
        async def _done():
            return self

        return _done().__await__()

    def __iter__(self):
        return iter(())

    def __bool__(self) -> bool:
        return False


class _EnumStub(enum.Enum):
    DONE = "done"
    PENDING = "pending"
    UNKNOWN = "unknown"


def _install_module(name: str, attrs: dict[str, Any]) -> types.ModuleType:
    mod = types.ModuleType(name)
    mod.__dict__.update(attrs)
    mod.__path__ = []  # mark as package-capable
    sys.modules[name] = mod
    return mod


def install_agentscope_stub() -> None:
    """Register stub modules under ``agentscope.*`` (idempotent)."""
    if sys.modules.get("agentscope") is not None and getattr(
        sys.modules["agentscope"],
        "_lucent_stub",
        False,
    ):
        return

    # Clear partial real/failed imports so we own the package.
    for key in list(sys.modules):
        if key == "agentscope" or key.startswith("agentscope."):
            del sys.modules[key]

    message_attrs = {
        "Msg": _Stub,
        "UserMsg": _Stub,
        "AssistantMsg": _Stub,
        "SystemMsg": _Stub,
        "TextBlock": _Stub,
        "DataBlock": _Stub,
        "HintBlock": _Stub,
        "ThinkingBlock": _Stub,
        "ToolCallBlock": _Stub,
        "ToolResultBlock": _Stub,
        "ToolCallState": _EnumStub,
        "ToolResultState": _EnumStub,
        "Base64Source": _Stub,
        "URLSource": _Stub,
        "Usage": _Stub,
    }
    tool_attrs = {
        "ToolChunk": _Stub,
        "ToolResponse": _Stub,
        "Toolkit": _Stub,
        "ToolBase": _Stub,
        "ToolChoice": _Stub,
        "FunctionTool": _Stub,
    }
    model_attrs = {
        "ChatModelBase": _Stub,
        "ChatResponse": _Stub,
        "ChatUsage": _Stub,
        "FinishedReason": _EnumStub,
        "OpenAIChatModel": _Stub,
        "OpenAIResponseModel": _Stub,
        "AnthropicChatModel": _Stub,
        "GeminiChatModel": _Stub,
        "DashScopeChatModel": _Stub,
    }
    formatter_attrs = {
        "FormatterBase": _Stub,
        "OpenAIChatFormatter": _Stub,
        "OpenAIResponseFormatter": _Stub,
        "AnthropicChatFormatter": _Stub,
        "GeminiChatFormatter": _Stub,
    }
    agent_attrs = {
        "Agent": _Stub,
        "ContextConfig": _Stub,
        "InjectionConfig": _Stub,
        "ReActConfig": _Stub,
    }
    classifier_attrs = {
        "ClassifierModelBase": _Stub,
        "ChoiceAnswer": _Stub,
    }
    credential_attrs = {
        "CredentialBase": _Stub,
        "TypeSafeCredential": _Stub,
        "OpenAICredential": _Stub,
        "AnthropicCredential": _Stub,
        "GeminiCredential": _Stub,
        "DashScopeCredential": _Stub,
    }
    permission_attrs = {
        "PermissionBehavior": _EnumStub,
        "PermissionContext": _Stub,
        "PermissionDecision": _Stub,
        "PermissionEngine": _Stub,
        "PermissionMode": _EnumStub,
    }

    root = _install_module(
        "agentscope",
        {"_lucent_stub": True, "__version__": "0.0.0+lucent-stub"},
    )
    _install_module("agentscope.message", message_attrs)
    _install_module("agentscope.message._block", {
        "TextBlock": _Stub,
        "URLSource": _Stub,
        "DataBlock": _Stub,
        "Base64Source": _Stub,
    })
    _install_module("agentscope.tool", tool_attrs)
    _install_module("agentscope.state", {"AgentState": _Stub})
    _install_module("agentscope.model", model_attrs)
    _install_module("agentscope.model._model_response", {
        "ChatResponse": _Stub,
        "FinishedReason": _EnumStub,
    })
    _install_module("agentscope.model._model_usage", {"ChatUsage": _Stub})
    _install_module("agentscope.formatter", formatter_attrs)
    _install_module("agentscope.agent", agent_attrs)
    _install_module("agentscope.classifier", classifier_attrs)
    _install_module("agentscope.credential", credential_attrs)
    _install_module("agentscope.credential._openai", {
        "OpenAICredential": _Stub,
    })
    _install_module("agentscope.embedding", {"EmbeddingModelBase": _Stub})
    _install_module("agentscope.event", {
        "EventType": _EnumStub,
        "ReplyEndEvent": _Stub,
    })
    _install_module("agentscope.middleware", {"MiddlewareBase": _Stub})
    _install_module("agentscope.permission", permission_attrs)
    _install_module("agentscope.skill", {"Skill": _Stub})
    _install_module("agentscope.types", {"ReplyFinishedReason": _EnumStub})
    _install_module("agentscope.workspace", {"LocalWorkspace": _Stub})

    class _Finder(importlib.abc.MetaPathFinder):
        def find_spec(  # noqa: D102
            self,
            fullname: str,
            path: Any,
            target: Any = None,
        ) -> importlib.machinery.ModuleSpec | None:
            if fullname != "agentscope" and not fullname.startswith(
                "agentscope."
            ):
                return None
            if fullname in sys.modules:
                return importlib.util.find_spec(fullname)
            # Unknown submodule → empty stub package
            _install_module(fullname, {})
            return importlib.util.find_spec(fullname)

    # Prefer our finder ahead of path-based loaders.
    sys.meta_path.insert(0, _Finder())
    # Keep reference so GC doesn't drop it.
    root._lucent_finder = _Finder  # type: ignore[attr-defined]
