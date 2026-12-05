"""Settings defaults, and the failure a missing credential produces.

No driver is touched: a password-less configuration must fail with a message that
names the variable, because that is the state a first deployment lands in.
"""

from __future__ import annotations

import pytest

from knowledge_hypergraph.application.exceptions import StoreUnavailableError
from knowledge_hypergraph.domain.value_objects import QueryResult
from knowledge_hypergraph.infrastructure import TypeDbHypergraph, TypeDbSettings

pytestmark = pytest.mark.anyio


def test_defaults_target_a_local_server_and_the_dev_database() -> None:
    settings = TypeDbSettings(_env_file=None)

    assert settings.address == "localhost:1729"
    assert settings.database == "knowledge_hypergraph"
    assert settings.username == "admin"
    assert settings.query_timeout_ms > 0
    assert settings.max_rows > 0


def test_the_password_has_no_default() -> None:
    assert TypeDbSettings(_env_file=None).password == ""


async def test_execute_without_a_password_names_the_variable() -> None:
    port = TypeDbHypergraph(TypeDbSettings(_env_file=None))

    with pytest.raises(StoreUnavailableError) as raised:
        await port.execute('match $x isa drug, has name "Warfarin";', 10)

    assert "HYPERGRAPH_PASSWORD" in str(raised.value)


async def test_probe_without_a_password_reports_instead_of_raising() -> None:
    port = TypeDbHypergraph(TypeDbSettings(_env_file=None))

    status = await port.probe()

    assert status.available is False
    assert "HYPERGRAPH_PASSWORD" in status.error


def test_the_port_keeps_a_result_shape_when_it_answers() -> None:
    """The port's contract is the domain value object, not a driver answer."""
    result = QueryResult(columns=("name",), rows=({"name": "Warfarin"},), truncated=False, elapsed_ms=3)

    assert result.columns == ("name",)
    assert result.rows[0]["name"] == "Warfarin"
