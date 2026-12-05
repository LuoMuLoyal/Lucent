"""Why a statement was refused.

The classification is part of the contract, not an implementation detail: the
Lucent side decides from it whether rewriting the statement can help. A syntax
error and a timeout both mean "try again differently"; a syntax error means the
rewrite is worth an attempt, a timeout does not.
"""

from enum import Enum


class ErrorKind(Enum):
    """The refusal classes the gRPC contract exposes."""

    NOT_READ_ONLY = "not_read_only"
    MULTIPLE_STATEMENTS = "multiple_statements"
    SYNTAX = "syntax_error"
    UNSUPPORTED_FEATURE = "unsupported_feature"
    TIMEOUT = "timeout"
    INTERNAL = "internal"
