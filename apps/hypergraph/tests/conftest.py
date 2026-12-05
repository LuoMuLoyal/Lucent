"""Shared test wiring.

Async use-case tests run on anyio's pytest plugin, so every async test module
carries ``pytestmark = pytest.mark.anyio`` and the backend is pinned here: one
backend keeps failures reproducible instead of half-running on trio.
"""

from __future__ import annotations

import pytest


@pytest.fixture
def anyio_backend() -> str:
    """Run async tests on asyncio; the service itself only uses asyncio."""
    return "asyncio"
