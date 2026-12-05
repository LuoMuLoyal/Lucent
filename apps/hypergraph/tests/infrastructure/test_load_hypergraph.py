"""The loader's pathway shaping, checked without a database.

Two properties are worth pinning here, and both are about not losing the n-ary
shape:

* membership has to come from the pathway's own ``drugs`` array, not from "the
  row being imported" — otherwise every pathway keeps exactly one member, which
  is a pair, and a pair is what the property graph already had;
* a pathway mentioned by many drugs must be written once, not once per drug.

The third property is about not drowning the shape in noise: a pathway whose
members are mostly outside the batch has nothing left to relate, so it is
dropped rather than written as a one-member "membership".
"""

from __future__ import annotations

import json

from scripts.load_hypergraph import collect_pathways, pathway_statements


def _row(drugbank_id: str, pathways: list[dict[str, object]]) -> dict[str, object]:
    return {
        "drugbank_id": drugbank_id,
        "name": drugbank_id,
        "pathways": json.dumps({"pathway": pathways}),
    }


def _pathway(smpdb_id: str, name: str, members: list[str]) -> dict[str, object]:
    return {
        "smpdb-id": smpdb_id,
        "name": name,
        "category": "drug_action",
        "drugs": {"drug": [{"drugbank-id": m, "name": m} for m in members]},
    }


def test_every_imported_member_becomes_a_membership() -> None:
    rows = [_row("DB1", [_pathway("SMP1", "P1", ["DB1", "DB2"])])]

    pathways = collect_pathways(rows, {"DB1", "DB2"})
    statements = pathway_statements(pathways)

    memberships = [s for s in statements if "pathway-membership" in s]
    assert len(memberships) == 2


def test_a_member_outside_this_batch_is_skipped() -> None:
    """A drug outside the batch has no instance, so its role would dangle."""
    rows = [_row("DB1", [_pathway("SMP1", "P1", ["DB1", "DB9"])])]

    pathways = collect_pathways(rows, {"DB1", "DB2"})

    # 只剩一个成员 → 通路整个被丢掉，因为"一个成员的成员关系"就是二元边。
    assert pathways == {}


def test_a_pathway_mentioned_by_several_rows_is_written_once() -> None:
    shared = _pathway("SMP1", "P1", ["DB1", "DB2"])
    rows = [_row("DB1", [shared]), _row("DB2", [shared])]

    pathways = collect_pathways(rows, {"DB1", "DB2"})
    statements = pathway_statements(pathways)

    inserts = [s for s in statements if s.startswith("insert $p isa pathway")]
    assert len(inserts) == 1
    assert len([s for s in statements if "pathway-membership" in s]) == 2


def test_the_pathway_keeps_its_attributes() -> None:
    rows = [_row("DB1", [_pathway("SMP1", "P1", ["DB1", "DB2"])])]

    statements = pathway_statements(collect_pathways(rows, {"DB1", "DB2"}))

    assert 'has name "P1"' in statements[0]
    assert 'has category "drug_action"' in statements[0]
