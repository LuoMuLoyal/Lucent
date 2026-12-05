"""A read-only TypeQL statement, and the rules that make it one.

Three rules, all of them the caller's problem rather than the driver's:

* **Read-only.** The statement must open a ``match`` pipeline. ``insert``,
  ``delete``, ``update``, ``define`` and ``undefine`` are refused here, before the
  statement can reach a server; the driver's read transaction is the second gate.
* **One statement.** A TypeQL statement is a ``match`` pipeline followed by
  clauses, each terminated by ``;`` — so a semicolon alone means nothing. What
  makes a second statement is a clause that opens with a statement keyword
  (``match``/``insert``/``delete``/``update``/``define``/``undefine``), and the
  scan below tracks quoting so a ``;`` inside a literal is not one.
* **Placeholders, not interpolation by the caller.** TypeQL has no parameter
  binding, so values are inlined; doing that in the model's own text means relying
  on it to escape quotes correctly, and drug names carry apostrophes. The
  statement carries ``?name`` slots, and rendering them is this module's job.
"""

from __future__ import annotations

import re
from collections.abc import Mapping
from dataclasses import dataclass

from knowledge_hypergraph.domain.constants.error_kind import ErrorKind
from knowledge_hypergraph.domain.exceptions import StatementRefusedError

#: A placeholder is a ``?`` followed by an identifier — but **not** a regex group.
#:
#: TypeQL has no ``?`` syntax of its own; the placeholder layer is ours. That made
#: ``(?i)`` — an inline regex flag, which a model writes routinely inside a ``like``
#: pattern — indistinguishable from a placeholder named ``i``, and the request then
#: failed with "Missing values for ['i']". A ``?`` directly after an opening paren is
#: a group, never a slot: ``(substance: $d, target: $m)`` is the only place parens
#: meet roles, and roles are named, not slotted.
_PLACEHOLDER = re.compile(r"(?<!\()\?([A-Za-z_][A-Za-z0-9_]*)")

#: Read pipelines open with ``match``; everything else in TypeQL writes or defines.
_READ_OPENERS = frozenset({"match"})

#: Statement kinds TypeQL may open with, so a write can be named in the refusal.
_WRITE_OPENERS = frozenset({"insert", "delete", "update", "define", "undefine"})

#: Keywords that begin *another statement* rather than continuing this pipeline.
_STATEMENT_OPENERS = _READ_OPENERS | _WRITE_OPENERS

_ESCAPES = {
    "\\": "\\\\",
    '"': '\\"',
    "\n": "\n",
    "\r": "\r",
    "\t": "\t",
}

_NUMERIC = re.compile(r"-?\d+(?:\.\d+)?")


@dataclass(frozen=True, slots=True)
class QueryStatement:
    """One read-only statement plus the placeholders it still needs."""

    text: str
    placeholders: tuple[str, ...]

    @classmethod
    def parse(cls, raw: str) -> QueryStatement:
        """Validate ``raw`` as a single read-only statement.

        Raises:
            StatementRefusedError: with ``SYNTAX`` when the text is empty or cannot be
                read, ``MULTIPLE_STATEMENTS`` when it carries a second statement,
                and ``NOT_READ_ONLY`` when it opens with anything but ``match``.
        """
        text = raw.strip()
        if not text:
            raise StatementRefusedError(ErrorKind.SYNTAX, "The statement is empty.")

        # TypeQL 要求语句以 `;` 结束，所以这里**不剥**分号：校验只看子句，
        # 语句本身按原样下发（render 也只替换占位符）。
        clauses = _split_clauses(text)
        opener = _first_word(clauses[0]) if clauses else ""
        if opener in _WRITE_OPENERS:
            raise StatementRefusedError(
                ErrorKind.NOT_READ_ONLY,
                f"'{opener}' is not read-only; this service only runs 'match' pipelines.",
            )
        if opener not in _READ_OPENERS:
            raise StatementRefusedError(
                ErrorKind.SYNTAX,
                f"A TypeQL statement must open with 'match', got '{opener or text[:20]}'.",
            )

        _refuse_a_second_statement(clauses)
        return cls(text=_terminated(text), placeholders=tuple(_PLACEHOLDER.findall(text)))

    def render(self, values: Mapping[str, str]) -> str:
        """Inline ``values`` into the statement's placeholders.

        Values are quoted as TypeQL string literals after escaping, except for
        integers, decimals and booleans, which are inlined bare so a comparison
        such as ``has year ?year`` keeps meaning a number rather than a string.

        Raises:
            StatementRefusedError: with ``SYNTAX`` when a placeholder has no value or a
                value is supplied for a placeholder the statement does not carry.
        """
        unknown = set(values) - set(self.placeholders)
        if unknown:
            raise StatementRefusedError(
                ErrorKind.SYNTAX,
                f"No placeholder named {sorted(unknown)} in the statement.",
            )
        missing = [name for name in self.placeholders if name not in values]
        if missing:
            raise StatementRefusedError(ErrorKind.SYNTAX, f"Missing values for {missing}.")

        def _substitute(match: re.Match[str]) -> str:
            return _literal(values[match.group(1)])

        return _PLACEHOLDER.sub(_substitute, self.text)


def _terminated(text: str) -> str:
    """Ensure the statement carries its terminator; TypeQL rejects one without it."""
    return text if text.rstrip().endswith(";") else f"{text.rstrip()};"


def _split_clauses(text: str) -> list[str]:
    """Split on ``;`` outside quoted literals; drop blank segments."""
    clauses: list[str] = []
    current: list[str] = []
    quote: str | None = None
    escaped = False
    for character in text:
        if escaped:
            escaped = False
            current.append(character)
            continue
        if character == "\\":
            escaped = True
            current.append(character)
            continue
        if quote is not None:
            if character == quote:
                quote = None
            current.append(character)
            continue
        if character in {'"', "'"}:
            quote = character
            current.append(character)
            continue
        if character == ";":
            clauses.append("".join(current))
            current = []
            continue
        current.append(character)
    clauses.append("".join(current))
    return [clause.strip() for clause in clauses if clause.strip()]


def _refuse_a_second_statement(clauses: list[str]) -> None:
    """Raise when a clause after the first one opens a statement of its own.

    A clause beginning with ``reduce``/``fetch``/``sort``/``limit``/``offset``/
    ``group`` continues the pipeline and is allowed; one beginning with a statement
    keyword is a second statement, and within it a write is the more serious fact.
    """
    for clause in clauses[1:]:
        opener = _first_word(clause)
        if opener in _WRITE_OPENERS:
            raise StatementRefusedError(
                ErrorKind.NOT_READ_ONLY,
                f"'{opener}' is not read-only; this service only runs 'match' pipelines.",
            )
        if opener in _STATEMENT_OPENERS:
            raise StatementRefusedError(
                ErrorKind.MULTIPLE_STATEMENTS,
                "The request carries more than one statement; send one per call.",
            )


def _first_word(text: str) -> str:
    """The leading keyword, lowercased; ``""`` when the text has none."""
    head = text.split(maxsplit=1)[0] if text.split() else ""
    return head.strip(";").lower()


def _literal(value: str) -> str:
    """Render one parameter as a TypeQL literal."""
    if value.lower() in {"true", "false"}:
        return value.lower()
    if _NUMERIC.fullmatch(value):
        return value
    escaped = "".join(_ESCAPES.get(character, character) for character in value)
    return f'"{escaped}"'
