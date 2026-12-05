"""Errors of the hypergraph domain.

They subclass ``DomainError`` so a caller can catch the whole family, and each
carries an :class:`ErrorKind` so the interfaces layer can name the refusal in the
wire contract without translating a message.
"""

from .constants.error_kind import ErrorKind


class DomainError(Exception):
    """Base class of the errors of this domain: a broken rule, not a failure of the machinery."""


class StatementRefusedError(DomainError):
    """A statement the service will not run.

    Raised for the checks that are rules rather than infrastructure failures:
    the statement is not read-only, it carries more than one statement, or it
    cannot be rendered from the supplied parameters.
    """

    def __init__(self, kind: ErrorKind, message: str) -> None:
        """Record the refusal class alongside the human-readable reason."""
        super().__init__(message)
        self.kind = kind
        self.message = message
