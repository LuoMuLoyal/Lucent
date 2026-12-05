"""Whether the store can answer, and which database it is answering from."""

from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True, slots=True)
class HealthStatus:
    """The outcome of a probe: reachable or not, and why not when it is not."""

    available: bool
    database: str
    server_version: str = ""
    error: str = ""
