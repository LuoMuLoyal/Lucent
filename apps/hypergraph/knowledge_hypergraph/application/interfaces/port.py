from abc import ABCMeta, abstractmethod
from typing import ClassVar, Literal

from knowledge_hypergraph.domain.value_objects import HealthStatus, QueryResult


class IPort(metaclass=ABCMeta):  # noqa: B024 - Architecture based component
    scope: ClassVar[Literal["request", "app"]] = "request"


class IHypergraphPort(IPort):
    """The only way a use case reaches the store.

    ``app`` scope: a connection pool is expensive and has no per-request state, so
    the composition root builds one instance for the process.
    """

    scope: ClassVar[Literal["request", "app"]] = "app"

    @abstractmethod
    async def probe(self) -> HealthStatus:
        """Open one read transaction and report whether the store answers."""

    @abstractmethod
    async def execute(self, statement: str, limit: int) -> QueryResult:
        """Run one already-rendered read-only statement, bounded by ``limit``."""
