"""The TypeDB implementation of the hypergraph port.

Two deliberate choices:

* **The driver is imported lazily.** ``typedb-driver`` ships a native library, and
  a missing or broken install must surface as "store unavailable" on the health
  probe rather than as an import error that stops the process from booting.
* **Blocking calls run in a worker thread.** The driver is synchronous; calling it
  on the event loop would stall every concurrent request for the length of a query.

Everything the driver raises is translated into ``StoreUnavailableError`` here, so
the application layer never imports a driver type to name a failure.
"""

from __future__ import annotations

import re
import threading
import time
from collections.abc import Mapping
from typing import Any

from knowledge_hypergraph.application.exceptions import StatementRejectedError, StoreUnavailableError
from knowledge_hypergraph.application.interfaces.port import IHypergraphPort
from knowledge_hypergraph.domain.constants.error_kind import ErrorKind
from knowledge_hypergraph.domain.value_objects import HealthStatus, QueryResult

from .settings import TypeDbSettings

_UNREADABLE_ANSWER = "The statement produced an answer this port cannot read."

#: Driver error codes that mean the **statement** is wrong, not the store.
#:
#: Observed against TypeDB 3.15.0: ``[INF2]``/``[INF3]`` (unknown type or role
#: label), ``[QUA1]``+``[QEX8]`` (type inference), ``[TQL0]``/``[TQL03]`` (parser),
#: ``[TSV11]``/``[QEX1]`` (failed query), and the ``REP``/``WCP``/``CNT``/``FER``
#: families raised while a valid parse is being resolved. Everything else —
#: ``[CXN04]`` (no connection), ``[SRV3]`` (no such database), anything unnamed —
#: stays "store unavailable", because telling a caller to rewrite a query that
#: never reached a server sends it round a loop it cannot win.
_STATEMENT_ERROR_CODES = frozenset({"TQL", "QEX", "QUA", "INF", "WCP", "CNT", "REP", "TSV", "FER"})

#: ``[ABC123]`` — the code the driver prefixes to its messages.
_ERROR_CODE = re.compile(r"\[([A-Z]{3})\d+\]")

#: A cancellation is the statement's cost, not a missing server.
_TIMEOUT_MARKERS = ("timed out", "timeout", "deadline exceeded")


class TypeDbHypergraph(IHypergraphPort):
    """Read-only access to one TypeDB database, bounded by the settings' limits."""

    def __init__(self, settings: TypeDbSettings) -> None:
        """Store the settings; nothing connects until the first call."""
        self._settings = settings
        self._driver: Any = None
        self._lock = threading.Lock()

    # -- port -----------------------------------------------------------

    async def probe(self) -> HealthStatus:
        """Report reachability without raising: a probe that throws is useless."""
        import asyncio  # noqa: PLC0415 - the driver itself is imported lazily, see the module docstring

        return await asyncio.to_thread(self._probe)

    async def execute(self, statement: str, limit: int) -> QueryResult:
        """Run one read-only statement and collect at most ``limit`` rows."""
        import asyncio  # noqa: PLC0415 - see the module docstring

        return await asyncio.to_thread(self._execute, statement, min(limit, self._settings.max_rows))

    def close(self) -> None:
        """Close the driver if it was opened. Safe to call more than once."""
        with self._lock:
            driver, self._driver = self._driver, None
        if driver is not None:
            driver.close()

    # -- driver ---------------------------------------------------------

    def _connection(self) -> Any:  # noqa: ANN401 - driver object, unexported type
        """Open the driver once.

        TypeDB 3 CE has no password authentication: the driver is handed the
        configured credentials and a server that does not require them ignores
        them. Protection for this deployment comes from the network boundary and
        this service's own bearer token, not from a database password, so an empty
        password is a valid configuration rather than an error.
        """
        with self._lock:
            if self._driver is None:
                from typedb.driver import (  # noqa: PLC0415 - lazy, see the module docstring
                    Credentials,
                    DriverOptions,
                    DriverTlsConfig,
                    TypeDB,
                )

                self._driver = TypeDB.driver(
                    self._settings.address,
                    Credentials(self._settings.username, self._settings.password),
                    DriverOptions(
                        DriverTlsConfig.disabled(),
                        request_timeout_millis=self._settings.query_timeout_ms,
                    ),
                )
            return self._driver

    def _read_transaction(self, driver: Any) -> Any:  # noqa: ANN401 - driver object, unexported type
        """A read transaction carrying this service's timeout.

        The transaction type is the server-side gate: even a statement the domain
        guard let through cannot write, because the transaction will not.
        """
        from typedb.driver import (  # noqa: PLC0415 - lazy, see the module docstring
            TransactionOptions,
            TransactionType,
        )

        return driver.transaction(
            self._settings.database,
            TransactionType.READ,
            TransactionOptions(transaction_timeout_millis=self._settings.query_timeout_ms),
        )

    def _probe(self) -> HealthStatus:
        """Check that the driver opens and that the configured database exists."""
        try:
            driver = self._connection()
            exists = driver.databases.contains(self._settings.database)
            version = str(driver.server_version()) if hasattr(driver, "server_version") else ""
        except StoreUnavailableError as error:
            return HealthStatus(available=False, database=self._settings.database, error=str(error))
        except Exception as error:  # noqa: BLE001 - a probe reports, it does not raise
            return HealthStatus(available=False, database=self._settings.database, error=str(error))
        if not exists:
            return HealthStatus(
                available=False,
                database=self._settings.database,
                server_version=version,
                error=f"database '{self._settings.database}' does not exist",
            )
        return HealthStatus(available=True, database=self._settings.database, server_version=version)

    def _execute(self, statement: str, limit: int) -> QueryResult:
        """Run the statement and render its answer as JSON-shaped rows."""
        started = time.perf_counter()
        try:
            driver = self._connection()
            with self._read_transaction(driver) as transaction:
                # 3.x 的 query() 返回 Promise，必须 resolve() 才拿到可迭代的答案。
                answer = transaction.query(statement).resolve()
                columns, rows, more = _consume(answer, limit)
        except StoreUnavailableError:
            raise
        except StatementRejectedError:
            raise
        except Exception as error:
            raise translate_driver_error(error) from error

        return QueryResult(
            columns=columns,
            rows=rows,
            truncated=more,
            elapsed_ms=int((time.perf_counter() - started) * 1000),
        )


def _query_failed(error: BaseException) -> str:
    """One message shape for a driver failure, so TRY003 sees a short call site."""
    return f"TypeDB query failed: {error}"


def translate_driver_error(error: BaseException) -> Exception:
    """Say whether the store is missing or the statement is unreadable.

    The driver does not expose a structured code — only a message with bracketed
    codes — so the classification reads the first one it finds. An unrecognised
    message is treated as an outage: a wrong diagnosis that stops a rewrite is
    cheaper than one that makes the model chase a syntax error that is not there.
    """
    message = _query_failed(error)
    match = _ERROR_CODE.search(str(error))
    if match is not None and match.group(1) in _STATEMENT_ERROR_CODES:
        return StatementRejectedError(ErrorKind.SYNTAX, message)
    if any(marker in str(error).casefold() for marker in _TIMEOUT_MARKERS):
        return StatementRejectedError(ErrorKind.TIMEOUT, message)
    return StoreUnavailableError(message)


def _consume(
    answer: Any,  # noqa: ANN401 - driver answer object, unexported type
    limit: int,
) -> tuple[tuple[str, ...], tuple[Mapping[str, Any], ...], bool]:
    """Turn a driver answer into columns, rows, and whether more were left behind."""
    if answer.is_concept_rows():
        iterator = answer.as_concept_rows()
        collected: list[Mapping[str, Any]] = []
        columns: tuple[str, ...] = ()
        for row in iterator:
            if not columns:
                columns = tuple(str(name) for name in row.column_names())
            if len(collected) >= limit:
                return columns, tuple(collected), True
            collected.append({name: _render(row.get(name)) for name in columns})
        return columns, tuple(collected), False

    if answer.is_concept_documents():
        collected_docs: list[Mapping[str, Any]] = []
        for document in answer.as_concept_documents():
            if len(collected_docs) >= limit:
                return (), tuple(collected_docs), True
            rendered = _render(document)
            collected_docs.append(rendered if isinstance(rendered, Mapping) else {"value": rendered})
        return (), tuple(collected_docs), False

    raise StoreUnavailableError(_UNREADABLE_ANSWER)


def _render(value: Any) -> Any:  # noqa: ANN401 - driver concept, unexported type
    """Render one driver value as JSON-safe Python.

    Attributes carry their value; entities and relations become their identity
    (a TypeQL projection of an entity has no property bag to hand back, and
    inventing one here would be a second, quieter model).
    """
    if value is None or isinstance(value, (bool, int, float, str)):
        return value
    if isinstance(value, Mapping):
        return {str(key): _render(item) for key, item in value.items()}
    concept = _render_concept(value)
    if concept is not None:
        return concept
    iso_format = getattr(value, "iso_format", None)
    return iso_format() if callable(iso_format) else str(value)


def _render_concept(value: object) -> dict[str, object] | object | None:
    """Render a TypeDB concept, or ``None`` when the value is not one."""
    try:
        if value.is_attribute():  # type: ignore[attr-defined]
            return _render(value.as_attribute().get_value())  # type: ignore[attr-defined,no-any-return]
        if value.is_entity():  # type: ignore[attr-defined]
            entity = value.as_entity()  # type: ignore[attr-defined]
            return {"type": str(entity.get_type().get_label()), "iid": str(entity.get_iid())}
        if value.is_relation():  # type: ignore[attr-defined]
            relation = value.as_relation()  # type: ignore[attr-defined]
            return {"type": str(relation.get_type().get_label()), "iid": str(relation.get_iid())}
    except AttributeError:
        return None
    return None
