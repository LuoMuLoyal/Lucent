"""The health scenario reports a state instead of throwing."""

from __future__ import annotations

import pytest

from knowledge_hypergraph.application import CheckHealth, HealthDto, HealthInput
from knowledge_hypergraph.application.exceptions import StoreUnavailableError
from knowledge_hypergraph.domain.value_objects import HealthStatus
from tests.fakes.fake_hypergraph_port import FakeHypergraphPort

pytestmark = pytest.mark.anyio


async def test_a_reachable_store_is_reported_with_its_version() -> None:
    port = FakeHypergraphPort(
        status=HealthStatus(available=True, database="knowledge_hypergraph", server_version="3.15.0")
    )

    result = await CheckHealth(port=port)(HealthInput())

    assert isinstance(result, HealthDto)
    assert result.available is True
    assert result.database == "knowledge_hypergraph"
    assert result.server_version == "3.15.0"
    assert result.error == ""


async def test_an_unreachable_store_is_reported_rather_than_raised() -> None:
    port = FakeHypergraphPort(status=HealthStatus(available=False, database="x", error="connection refused"))

    result = await CheckHealth(port=port)(HealthInput())

    assert result.available is False
    assert result.error == "connection refused"


async def test_a_port_failure_still_surfaces_as_an_application_error() -> None:
    port = FakeHypergraphPort(error=StoreUnavailableError("driver missing"))

    with pytest.raises(StoreUnavailableError):
        await CheckHealth(port=port)(HealthInput())
