"""Probe the store so a caller can tell "no rows" from "no store"."""

from __future__ import annotations

from knowledge_hypergraph.application.dto import HealthDto, HealthInput
from knowledge_hypergraph.application.interfaces.port import IHypergraphPort
from knowledge_hypergraph.application.interfaces.use_case import IUseCase, use_case


@use_case
class CheckHealth(IUseCase[HealthInput, HealthDto]):
    """One read transaction, reported as a value rather than an exception."""

    port: IHypergraphPort

    async def __call__(self, data: HealthInput) -> HealthDto:
        """Ask the port; a failure is reported, because a probe must not throw."""
        del data  # the probe has no input; the DTO exists for the use case's typing
        status = await self.port.probe()
        return HealthDto(
            available=status.available,
            database=status.database,
            server_version=status.server_version,
            error=status.error,
        )
