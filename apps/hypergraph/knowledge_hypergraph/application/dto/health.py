"""Input and output of the health scenario."""

from __future__ import annotations

from knowledge_hypergraph.application.interfaces.dto import dto


@dto
class HealthInput:
    """A probe takes no input; the DTO exists so the use case has a typed input."""

    reason: str = ""


@dto
class HealthDto:
    """Whether the store answers, which database it answered from, and why not."""

    available: bool
    database: str
    server_version: str = ""
    error: str = ""
