"""DTOs: the only shapes a use case accepts and returns."""

from .health import HealthDto, HealthInput
from .run_query import QueryResultDto, RunQueryInput

__all__ = ["HealthDto", "HealthInput", "QueryResultDto", "RunQueryInput"]
