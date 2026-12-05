"""Settings defaults and the port's contract without a database.

No driver is touched here: ``probe`` reports ``available=False`` when the server is
absent, and the settings are asserted against their documented defaults. That is
the state a first deployment lands in, so it is the state worth pinning.
"""

from __future__ import annotations

from knowledge_hypergraph.domain.value_objects import QueryResult
from knowledge_hypergraph.infrastructure import TypeDbHypergraph, TypeDbSettings

pytestmark = __import__("pytest").mark.anyio


def test_defaults_target_a_local_server_and_the_dev_database() -> None:
    settings = TypeDbSettings(_env_file=None)

    assert settings.address == "localhost:1729"
    assert settings.database == "knowledge_hypergraph"
    assert settings.username == "admin"
    assert settings.query_timeout_ms > 0
    assert settings.max_rows > 0


def test_the_password_is_optional() -> None:
    """TypeDB 3 CE has no password auth; empty is a valid configuration."""
    assert TypeDbSettings(_env_file=None).password == ""


async def test_probe_with_an_unreachable_server_reports_instead_of_raising() -> None:
    settings = TypeDbSettings(_env_file=None, address="127.0.0.1:1", query_timeout_ms=200)

    status = await TypeDbHypergraph(settings).probe()

    assert status.available is False
    assert status.error


def test_the_port_keeps_the_domain_result_shape() -> None:
    result = QueryResult(columns=("name",), rows=({"name": "Warfarin"},), truncated=False, elapsed_ms=3)

    assert result.columns == ("name",)
    assert result.rows[0]["name"] == "Warfarin"
