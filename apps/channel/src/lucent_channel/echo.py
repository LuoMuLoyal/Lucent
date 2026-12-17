"""Echo ProcessHandler for discovery / smoke without Lucent assistant."""

from __future__ import annotations

from collections.abc import AsyncIterator
from typing import Any


async def echo_process(request: Any) -> AsyncIterator[Any]:
    """Ack inbound AgentRequest-shaped payloads with a completed text event.

    Uses duck-typing so this module imports before qwenpaw is fully resolved
    in editors; runtime pulls concrete Event/TextContent from qwenpaw.
    """
    from qwenpaw.app.channels.base import TextContent
    from qwenpaw.schemas import Event, MessageType, RunStatus

    parts = []
    if isinstance(request, dict):
        parts = list(request.get("content_parts") or [])
    else:
        parts = list(getattr(request, "content_parts", None) or [])

    texts: list[str] = []
    for part in parts:
        text = getattr(part, "text", None)
        if text:
            texts.append(str(text))
        elif isinstance(part, dict) and part.get("text"):
            texts.append(str(part["text"]))

    body = " ".join(texts).strip() or "(empty)"
    reply = TextContent(text=f"[lucent-channel echo] {body}")

    yield Event(
        type=MessageType.MESSAGE,
        status=RunStatus.COMPLETED,
        content=[reply],
    )
