"""What a driver failure is called, decided without a driver.

The messages below are copied from TypeDB 3.15.0, not invented: the classification
reads the bracketed code the server puts in front of one, so each case pins the
code that was actually observed. A wrong answer here is expensive — a statement
reported as "store unavailable" stops the caller from ever rewriting it.
"""

from __future__ import annotations

import pytest

from knowledge_hypergraph.application.exceptions import StatementRejectedError, StoreUnavailableError
from knowledge_hypergraph.domain.constants.error_kind import ErrorKind
from knowledge_hypergraph.infrastructure.typedb_hypergraph import translate_driver_error


def _driver_error(message: str) -> Exception:
    """The shape the driver raises: a RuntimeError whose text carries the code."""
    return RuntimeError(message)


@pytest.mark.parametrize(
    "message",
    [
        "[INF2] Type label 'nope' not found.\nCaused: [QUA1] Type inference error while compiling query annotations.",
        "[INF3] Role label not found 'bogus'.",
        "[TQL0] [TQL03] TypeQL Error: There is a syntax error\nNear 1:23",
        "[FER5] The variable 'pw-name' is not available.",
    ],
)
def test_a_statement_the_server_cannot_read_is_a_syntax_rejection(message: str) -> None:
    translated = translate_driver_error(_driver_error(message))

    assert isinstance(translated, StatementRejectedError)
    assert translated.kind is ErrorKind.SYNTAX


def test_a_cancelled_transaction_is_a_timeout_not_an_outage() -> None:
    translated = translate_driver_error(_driver_error("[SRV12] Transaction timed out after 20000 ms."))

    assert isinstance(translated, StatementRejectedError)
    assert translated.kind is ErrorKind.TIMEOUT


@pytest.mark.parametrize(
    "message",
    [
        "[CXN04] Connection Error: Unable to connect to TypeDB server(s).",
        "[SRV3] Database 'nope_db' not found.",
        "",
    ],
)
def test_a_store_that_cannot_answer_stays_unavailable(message: str) -> None:
    translated = translate_driver_error(_driver_error(message))

    assert isinstance(translated, StoreUnavailableError)
    assert str(translated) == f"TypeDB query failed: {message}"


def test_the_driver_message_survives_the_translation() -> None:
    translated = translate_driver_error(_driver_error("[INF2] Type label 'nope' not found."))

    assert str(translated) == "TypeDB query failed: [INF2] Type label 'nope' not found."
