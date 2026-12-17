"""Lucent ProcessHandler: resolve binding → assistant turn → Event."""

from __future__ import annotations

import re
from collections.abc import AsyncIterator
from typing import Any

from lucent_channel.lucent_client import LucentChannelClient

_PAIRING_RE = re.compile(r"(?i)\b(?:pair|配对|绑定)[:：\s]*([0-9a-f]{8})\b")


def _attr(obj: Any, name: str, default: Any = None) -> Any:
    if isinstance(obj, dict):
        return obj.get(name, default)
    return getattr(obj, name, default)


def extract_text(request: Any) -> str:
    parts = list(_attr(request, "content_parts", None) or [])
    texts: list[str] = []
    for part in parts:
        text = _attr(part, "text", None)
        if text:
            texts.append(str(text))
        elif isinstance(part, dict) and part.get("text"):
            texts.append(str(part["text"]))
    return " ".join(texts).strip()


def extract_channel_meta(request: Any) -> tuple[str, str, str | None]:
    """Best-effort channel / platform user / conversation from AgentRequest."""
    channel = str(
        _attr(request, "channel_id", None)
        or _attr(request, "channel", None)
        or _attr(request, "channel_type", None)
        or ""
    ).strip()
    user_id = str(
        _attr(request, "user_id", None)
        or _attr(request, "sender_id", None)
        or _attr(request, "platform_user_id", None)
        or ""
    ).strip()
    session_id = _attr(request, "session_id", None) or _attr(
        request, "conversation_id", None
    )
    platform_conversation = str(session_id).strip() if session_id else None

    meta = _attr(request, "metadata", None) or _attr(request, "meta", None)
    if isinstance(meta, dict):
        channel = channel or str(
            meta.get("channel") or meta.get("channel_id") or ""
        ).strip()
        user_id = user_id or str(
            meta.get("platform_user_id")
            or meta.get("user_id")
            or meta.get("sender_id")
            or ""
        ).strip()
        if not platform_conversation:
            raw = meta.get("platform_conversation_id") or meta.get("session_id")
            if raw:
                platform_conversation = str(raw).strip()

    return channel, user_id, platform_conversation


def extract_pairing_code(text: str) -> str | None:
    match = _PAIRING_RE.search(text)
    if match:
        return match.group(1).lower()
    stripped = text.strip()
    if re.fullmatch(r"[0-9a-f]{8}", stripped, flags=re.IGNORECASE):
        return stripped.lower()
    return None


async def lucent_process(request: Any) -> AsyncIterator[Any]:
    """ProcessHandler that forwards inbound IM turns to Lucent assistant."""
    from qwenpaw.app.channels.base import TextContent
    from qwenpaw.schemas import Event, MessageType, RunStatus

    client = LucentChannelClient()
    text = extract_text(request)
    channel, platform_user_id, platform_conversation = extract_channel_meta(
        request
    )

    async def completed(message: str) -> AsyncIterator[Any]:
        yield Event(
            type=MessageType.MESSAGE,
            status=RunStatus.COMPLETED,
            content=[TextContent(text=message)],
        )

    if not client.configured:
        async for event in completed(
            "[lucent-channel] LUCENT_BASE_URL / CHANNEL_SIDECAR_SECRET unset; "
            f"echo: {text or '(empty)'}"
        ):
            yield event
        return

    if not channel or not platform_user_id:
        async for event in completed(
            "无法识别渠道用户身份，请确认侧车把 channel 与 platform user id 传入请求。"
        ):
            yield event
        return

    pairing = extract_pairing_code(text)
    try:
        resolved = await client.resolve(
            channel=channel,
            platform_user_id=platform_user_id,
            platform_conversation_id=platform_conversation,
            pairing_code=pairing,
        )
    except Exception as exc:  # noqa: BLE001 — surface to IM as text
        async for event in completed(f"绑定查询失败：{exc}"):
            yield event
        return

    if not resolved.get("bound"):
        reason = resolved.get("reason") or "unbound"
        if reason == "invalid_pairing":
            msg = "配对码无效或已过期，请在 Lucent / Luminous 重新生成后发送。"
        elif reason == "disabled":
            msg = "该渠道绑定已禁用。"
        elif reason == "unknown_channel":
            msg = f"未知渠道：{channel}"
        else:
            msg = (
                "尚未绑定 Lucent 账号。请在应用中生成配对码，"
                "然后在此会话发送：配对 <码>"
            )
        async for event in completed(msg):
            yield event
        return

    # After a successful pair-only message, acknowledge without a model turn.
    if pairing and text.strip().lower() in {
        pairing,
        f"pair {pairing}",
        f"配对 {pairing}",
        f"配对:{pairing}",
        f"绑定 {pairing}",
        f"绑定:{pairing}",
    }:
        async for event in completed("绑定成功。之后可以直接对话。"):
            yield event
        return

    turn_text = text or "(empty)"
    try:
        result = await client.turn(
            user_id=str(resolved["userId"]),
            text=turn_text,
            conversation_id=resolved.get("conversationId") or None,
            binding_id=resolved.get("bindingId") or None,
            platform_conversation_id=platform_conversation,
        )
    except Exception as exc:  # noqa: BLE001
        async for event in completed(f"助手调用失败：{exc}"):
            yield event
        return

    content = str(result.get("content") or "").strip() or "(empty reply)"
    # confirmation_required / runner 降级：助手信封先落成纯文本，渠道侧不挂卡片。
    lowered = content.lower()
    if "confirmation_required" in lowered or "需要确认" in content:
        content = (
            "需要你在 Lucent / Luminous 中确认后继续。"
            f"\n{content}"
        )
    if "runner" in lowered and (
        "offline" in lowered or "不可用" in content or "unavailable" in lowered
    ):
        content = f"本机 runner 暂不可用，已降级为云端回复。\n{content}"
    async for event in completed(content):
        yield event
