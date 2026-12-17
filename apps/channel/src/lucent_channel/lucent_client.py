"""HTTP client for Lucent channel internal APIs."""

from __future__ import annotations

import os
from typing import Any

import httpx


class LucentChannelClient:
    """Talks to monolith `/api/v1/channels/internal/*` with sidecar secret."""

    def __init__(
        self,
        *,
        base_url: str | None = None,
        secret: str | None = None,
        timeout: float = 120.0,
    ) -> None:
        self.base_url = (
            base_url or os.environ.get("LUCENT_BASE_URL") or ""
        ).rstrip("/")
        self.secret = secret or os.environ.get("CHANNEL_SIDECAR_SECRET") or ""
        self.timeout = timeout

    @property
    def configured(self) -> bool:
        return bool(self.base_url) and bool(self.secret)

    def _headers(self) -> dict[str, str]:
        return {
            "x-channel-sidecar-secret": self.secret,
            "content-type": "application/json",
            "accept": "application/json",
        }

    async def resolve(
        self,
        *,
        channel: str,
        platform_user_id: str,
        platform_conversation_id: str | None = None,
        pairing_code: str | None = None,
    ) -> dict[str, Any]:
        body: dict[str, Any] = {
            "channel": channel,
            "platformUserId": platform_user_id,
        }
        if platform_conversation_id:
            body["platformConversationId"] = platform_conversation_id
        if pairing_code:
            body["pairingCode"] = pairing_code
        async with httpx.AsyncClient(timeout=self.timeout) as client:
            response = await client.post(
                f"{self.base_url}/api/v1/channels/internal/resolve",
                headers=self._headers(),
                json=body,
            )
            response.raise_for_status()
            return response.json()

    async def turn(
        self,
        *,
        user_id: str,
        text: str,
        conversation_id: str | None = None,
        binding_id: str | None = None,
        platform_conversation_id: str | None = None,
        language: str | None = None,
    ) -> dict[str, Any]:
        body: dict[str, Any] = {
            "userId": user_id,
            "text": text,
        }
        if conversation_id:
            body["conversationId"] = conversation_id
        if binding_id:
            body["bindingId"] = binding_id
        if platform_conversation_id:
            body["platformConversationId"] = platform_conversation_id
        if language:
            body["language"] = language
        async with httpx.AsyncClient(timeout=self.timeout) as client:
            response = await client.post(
                f"{self.base_url}/api/v1/channels/internal/turn",
                headers=self._headers(),
                json=body,
            )
            response.raise_for_status()
            return response.json()

    async def sidecar_config(self) -> dict[str, Any]:
        """Pull enabled channel bot configs (secrets decrypted)."""
        async with httpx.AsyncClient(timeout=self.timeout) as client:
            response = await client.get(
                f"{self.base_url}/api/v1/channels/internal/sidecar-config",
                headers=self._headers(),
            )
            response.raise_for_status()
            return response.json()
