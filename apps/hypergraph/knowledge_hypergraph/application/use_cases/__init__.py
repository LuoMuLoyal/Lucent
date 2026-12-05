"""One class per scenario; the composition root wires them to implementations."""

from .check_health import CheckHealth
from .run_query import RunQuery

__all__ = ["CheckHealth", "RunQuery"]
