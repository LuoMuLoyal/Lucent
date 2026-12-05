"""The read-only guard: what this service will and will not run.

The rules live in the domain because they are about the statement's meaning, not
about gRPC or TypeDB: a second statement, or a write smuggled into a pipeline, is
refused before any connection is opened.
"""

import pytest

from knowledge_hypergraph.domain.constants import ErrorKind
from knowledge_hypergraph.domain.exceptions import StatementRefusedError
from knowledge_hypergraph.domain.value_objects import QueryStatement


def test_a_match_pipeline_is_accepted_with_its_clauses() -> None:
    statement = QueryStatement.parse("match $d isa drug, has name $n; $n == ?drug; reduce $count = count;")

    assert statement.placeholders == ("drug",)


def test_a_semicolon_inside_a_literal_is_not_a_separator() -> None:
    statement = QueryStatement.parse('match $x isa drug, has name "a;b";')

    assert statement.placeholders == ()
    assert "a;b" in statement.text


def test_an_inline_regex_flag_is_not_a_placeholder() -> None:
    """``(?i)`` is a regex group, not a slot named ``i``.

    A model writing a case-insensitive ``like`` pattern produces exactly this, and
    reading the flag as a placeholder turned a runnable statement into
    "Missing values for ['i']".
    """
    statement = QueryStatement.parse('match $d isa drug, has name $n; $n like "(?i)x";')

    assert statement.placeholders == ()


def test_a_whole_regex_is_passed_as_the_value_it_quotes() -> None:
    """The pattern is a value, so the flag travels inside the parameter.

    Rendering inlines a value as one string literal: a placeholder cannot live
    *inside* a literal without producing ``"(?i)"Lepirudin""``. That is why the
    statement says ``like ?pattern`` and the pattern — flag included — is the
    parameter.
    """
    statement = QueryStatement.parse("match $d isa drug, has name $n; $n like ?pattern;")

    assert statement.render({"pattern": "(?i)lepirudin"}) == (
        'match $d isa drug, has name $n; $n like "(?i)lepirudin";'
    )


def test_an_empty_statement_is_a_syntax_error() -> None:
    with pytest.raises(StatementRefusedError) as raised:
        QueryStatement.parse("   ")

    assert raised.value.kind is ErrorKind.SYNTAX


def test_a_write_at_the_front_is_refused() -> None:
    with pytest.raises(StatementRefusedError) as raised:
        QueryStatement.parse("insert $x isa drug;")

    assert raised.value.kind is ErrorKind.NOT_READ_ONLY


def test_a_write_in_a_later_clause_is_refused() -> None:
    with pytest.raises(StatementRefusedError) as raised:
        QueryStatement.parse("match $x isa drug; delete $x;")

    assert raised.value.kind is ErrorKind.NOT_READ_ONLY


def test_a_second_match_is_a_second_statement() -> None:
    with pytest.raises(StatementRefusedError) as raised:
        QueryStatement.parse("match $x isa drug; match $y isa pathway;")

    assert raised.value.kind is ErrorKind.MULTIPLE_STATEMENTS


def test_an_unknown_leading_keyword_is_a_syntax_error() -> None:
    with pytest.raises(StatementRefusedError) as raised:
        QueryStatement.parse("select $x isa drug;")

    assert raised.value.kind is ErrorKind.SYNTAX


def test_values_are_quoted_and_escaped() -> None:
    statement = QueryStatement.parse("match $d isa drug, has name $n; $n == ?drug;")

    rendered = statement.render({"drug": 'O\'Brien "the" one\nnext'})

    assert '$n == "O\'Brien \\"the\\" one\nnext";' in rendered


@pytest.mark.parametrize(
    ("value", "literal"),
    [("12", "12"), ("-3.5", "-3.5"), ("true", "true"), ("FALSE", "false")],
)
def test_numbers_and_booleans_are_inlined_bare(value: str, literal: str) -> None:
    statement = QueryStatement.parse("match $x isa drug, has year $y; $y == ?year;")

    assert f"$y == {literal};" in statement.render({"year": value})


def test_numeric_looking_text_that_is_not_a_number_is_quoted() -> None:
    statement = QueryStatement.parse("match $x isa drug, has name $n; $n == ?name;")

    assert '$n == "12a";' in statement.render({"name": "12a"})


def test_a_value_for_an_absent_placeholder_is_refused() -> None:
    statement = QueryStatement.parse("match $x isa drug;")

    with pytest.raises(StatementRefusedError) as raised:
        statement.render({"drug": "Warfarin"})

    assert raised.value.kind is ErrorKind.SYNTAX


def test_a_missing_value_is_refused() -> None:
    statement = QueryStatement.parse("match $d isa drug, has name $n; $n == ?drug;")

    with pytest.raises(StatementRefusedError) as raised:
        statement.render({})

    assert "drug" in raised.value.message
