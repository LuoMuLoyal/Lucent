"""Errors of a scenario: the machinery failed, the rules did not.

They are deliberately separate from ``DomainError``: a driver that cannot reach
TypeDB is an infrastructure fact, and the interfaces layer answers it differently
(``INTERNAL``, not a rewrite-worthy refusal).
"""


class ApplicationError(Exception):
    """Base class of the errors of a scenario itself: the call carries no credentials, a port is unavailable."""


class StoreUnavailableError(ApplicationError):
    """The hypergraph store could not be reached, or the transaction was refused."""
