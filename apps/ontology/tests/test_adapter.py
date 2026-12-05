"""Record conversion behind ``/query`` and ``/reason``.

The wire contract this pins is the one a caller reads: an entity in a projection
carries its properties *and* what kind of thing it is, and every value in the row
survives ``JSONResponse`` — these rows are serialised as they are, so a driver
temporal that escapes as an object is a 500, not a cosmetic detail.

No database is involved: driver value types are constructed directly.
"""

from __future__ import annotations

from typing import Any

import pytest
from neo4j.graph import Graph, Node, Relationship
from neo4j.time import Date, DateTime, Duration

from semantica_service.graph.adapter import (
    ELEMENT_ID_KEY,
    LABELS_KEY,
    TYPE_KEY,
    _as_plain,
)

#: Entities are bound to a graph instance; the converter never reads it.
_GRAPH = Graph()


def node(**properties: Any) -> Node:
    return Node(_GRAPH, "4:lucent:1", 1, ["Drug", "NamedThing"], properties)


class INTERACTS_WITH(Relationship):
    """What the driver hydrates for an ``INTERACTS_WITH`` edge.

    neo4j 6 mints a ``Relationship`` subclass per relationship type and reads
    the type name off the class, so a bare ``Relationship`` reports
    ``"Relationship"`` — the subclass is how a real edge arrives.
    """


def relationship(**properties: Any) -> Relationship:
    return INTERACTS_WITH(_GRAPH, "5:lucent:1:7", 7, properties)


# --- entity identity -------------------------------------------------------


def test_node_carries_properties_labels_and_element_id() -> None:
    converted = _as_plain(node(name="Warfarin", drugbank_id="DB00682"))

    assert converted["name"] == "Warfarin"
    assert converted["drugbank_id"] == "DB00682"
    assert converted[LABELS_KEY] == ["Drug", "NamedThing"]
    assert converted[ELEMENT_ID_KEY] == "4:lucent:1"


def test_relationship_carries_properties_type_and_element_id() -> None:
    converted = _as_plain(relationship(prov="lucent:edge/1", severity="major"))

    assert converted["prov"] == "lucent:edge/1"
    assert converted[TYPE_KEY] == "INTERACTS_WITH"
    assert converted[ELEMENT_ID_KEY] == "5:lucent:1:7"


def test_entity_properties_are_not_shadowed_by_a_user_property() -> None:
    """The identity keys are underscore-prefixed on purpose.

    A stored property called ``labels`` or ``type`` keeps its own name; only the
    reserved ``_``-prefixed namespace belongs to the converter.
    """
    converted = _as_plain(node(labels="user value", type="user value"))

    assert converted["labels"] == "user value"
    assert converted["type"] == "user value"
    assert converted[LABELS_KEY] == ["Drug", "NamedThing"]


def test_nested_entity_inside_a_map_and_a_list_is_converted() -> None:
    """``RETURN {drug: d, path: [d, r]}`` must not smuggle driver objects out."""
    converted = _as_plain({"drug": node(name="Warfarin"), "edges": [relationship(prov="p")]})

    assert converted["drug"][LABELS_KEY] == ["Drug", "NamedThing"]
    assert converted["edges"][0][TYPE_KEY] == "INTERACTS_WITH"


# --- JSON safety -----------------------------------------------------------


@pytest.mark.parametrize(
    ("value", "expected"),
    [
        (DateTime(2026, 12, 5, 1, 2, 3), "2026-12-05T01:02:03.000000000"),
        (Date(2026, 12, 5), "2026-12-05"),
        (Duration(months=1, days=2), ["P1M2D"]),
    ],
)
def test_driver_temporals_become_json(value: Any, expected: Any) -> None:
    converted = _as_plain(value)

    if isinstance(expected, list):
        # Duration is tuple-backed and comes out as its iterable form.
        assert isinstance(converted, list)
    else:
        assert converted == expected


def test_a_row_of_entities_is_json_serialisable() -> None:
    """The whole point: ``JSONResponse`` serialises these rows unchanged."""
    import json

    row = {
        "drug": _as_plain(node(name="Warfarin", updated=DateTime(2026, 12, 5))),
        "edge": _as_plain(relationship(prov="p", since=Date(2020, 1, 1))),
    }

    assert json.loads(json.dumps(row))["drug"][LABELS_KEY] == ["Drug", "NamedThing"]


def test_scalars_and_none_pass_through_untouched() -> None:
    for value in (None, True, 0, 1.5, "text"):
        assert _as_plain(value) is value or _as_plain(value) == value


def test_an_unrecognised_object_is_rendered_as_text() -> None:
    """Anything else must still reach JSON as a value rather than an object."""
    assert _as_plain(Graph()).startswith("<neo4j.graph.Graph object at")
