"""Errors of a scenario: the machinery failed, the rules did not.

They are deliberately separate from ``DomainError``: a driver that cannot reach
TypeDB is an infrastructure fact, and the interfaces layer answers it differently
(``INTERNAL``/``UNAVAILABLE``, not a rewrite-worthy refusal).

The one exception is :class:`StatementRejectedError`. The store refusing a
statement — a type label that does not exist, a clause the server cannot parse —
is neither a broken rule of this service nor an outage: it is a *tool* failure of
the caller's statement, and the caller can fix it. Reporting it as
``STORE_UNAVAILABLE`` would tell the model the graph is down and stop it from
rewriting a query that was one word away from running.
"""

from __future__ import annotations

from knowledge_hypergraph.domain.constants.error_kind import ErrorKind


class ApplicationError(Exception):
    """Base class of the errors of a scenario itself: the call carries no credentials, a port is unavailable."""


class StoreUnavailableError(ApplicationError):
    """The hypergraph store could not be reached, or the transaction was refused."""


class StatementRejectedError(ApplicationError):
    """The store parsed the statement and refused it.

    Carries the refusal class so the interfaces layer can name it in the wire
    contract, exactly like a domain refusal. ``SYNTAX`` is the default because a
    driver error that names a type, a role or a variable is a statement that
    cannot be read; a cancellation carries ``TIMEOUT``.
    """

    def __init__(self, kind: ErrorKind, message: str) -> None:
        """Record the refusal class alongside the driver's own message."""
        super().__init__(message)
        self.kind = kind
        self.message = message
