"""The query scenario: what reaches the port, and what a caller gets back."""

from __future__ import annotations

import pytest

from knowledge_hypergraph.application import QueryResultDto, RunQuery, RunQueryInput
from knowledge_hypergraph.application.exceptions import StoreUnavailableError
from knowledge_hypergraph.domain.constants import MAX_ROW_LIMIT
from knowledge_hypergraph.domain.exceptions import StatementRefusedError
from tests.fakes.fake_hypergraph_port import FakeHypergraphPort, rows

pytestmark = pytest.mark.anyio

STATEMENT = "match $d isa drug, has name $n; $n == ?drug;"


async def test_rendered_statement_and_default_limit_reach_the_port() -> None:
    port = FakeHypergraphPort(result=rows({"name": "Warfarin"}))

    result = await RunQuery(port=port)(RunQueryInput(statement=STATEMENT, params={"drug": "Warfarin"}))

    assert isinstance(result, QueryResultDto)
    # render() keeps the statement's clauses; only the trailing terminator is dropped.
    assert port.executed == [(STATEMENT.removesuffix(";").replace("?drug", '"Warfarin"'), 100)]


async def test_rows_and_evidence_are_carried_through() -> None:
    port = FakeHypergraphPort(result=rows({"name": "Warfarin"}, {"name": "Ibuprofen"}))

    result = await RunQuery(port=port)(RunQueryInput(statement=STATEMENT, params={"drug": "x"}))

    assert result.columns == ("name",)
    assert tuple(row["name"] for row in result.rows) == ("Warfarin", "Ibuprofen")
    assert result.elapsed_ms == 7


@pytest.mark.parametrize("requested", [None, 0, -5])
async def test_a_missing_or_nonpositive_limit_becomes_the_default(requested: int | None) -> None:
    port = FakeHypergraphPort()

    await RunQuery(port=port)(RunQueryInput(statement=STATEMENT, params={"drug": "x"}, limit=requested))

    assert port.executed[0][1] == 100


async def test_a_limit_above_the_ceiling_is_clamped() -> None:
    port = FakeHypergraphPort()

    await RunQuery(port=port)(RunQueryInput(statement=STATEMENT, params={"drug": "x"}, limit=MAX_ROW_LIMIT * 5))

    assert port.executed[0][1] == MAX_ROW_LIMIT


async def test_a_write_never_reaches_the_port() -> None:
    port = FakeHypergraphPort()

    with pytest.raises(StatementRefusedError):
        await RunQuery(port=port)(RunQueryInput(statement="insert $x isa drug;"))

    assert port.executed == []


async def test_a_store_failure_propagates_as_an_application_error() -> None:
    port = FakeHypergraphPort(error=StoreUnavailableError("store unreachable"))

    with pytest.raises(StoreUnavailableError):
        await RunQuery(port=port)(RunQueryInput(statement=STATEMENT, params={"drug": "x"}))
