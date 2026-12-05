"""Load the drug knowledge hypergraph from the DrugBank parquet.

Two passes:

* ``--schema`` replays ``scripts/schema.tql``. TypeDB's ``define`` is a no-op for
  a type that already matches, so this is safe to re-run.
* the default pass reads ``drugbank_drugs.parquet`` and writes the P0 subset:
  drugs, molecules, ``acts-on`` (with its action and organism), pathways and
  ``pathway-membership`` — the last one being the genuinely n-ary relation the
  property graph could not express.

Evidence (``article`` / ``supported-by``) is deliberately **not** loaded here: the
schema carries it, and wiring it before the n-ary shape has been shown to answer
something useful would only lengthen the loop. It lands in P1.

Idempotency: ``drugbank-id``, ``molecule-id`` and ``smpdb-id`` are ``@key``, so a
second run's ``insert`` is refused by the store. Those refusals are counted as
"skipped" rather than treated as failures, which makes a re-run a no-op without a
read-check per item.

Run from ``apps/hypergraph``::

    uv run python scripts/load_hypergraph.py --schema
    uv run python scripts/load_hypergraph.py --limit 500
"""

from __future__ import annotations

import argparse
import json
import sys
import time
from collections import Counter
from collections.abc import Iterator
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

from pyarrow import parquet

APP_ROOT = Path(__file__).resolve().parents[1]
#: apps/hypergraph → apps → Lucent → Lumos, then the data archive.
SOURCE = APP_ROOT.parents[2] / "DrugDataBase" / "derived" / "drugbank" / "drugbank_drugs.parquet"
SCHEMA = Path(__file__).resolve().parent / "schema.tql"

#: Source rows per reported progress tick.
PROGRESS_EVERY = 100

_COLUMNS = ["drugbank_id", "name", "cas_number", "average_mass", "groups", "targets", "pathways"]


@dataclass
class Tally:
    """What the loader wrote, and what it refused to write twice."""

    rows: int = 0
    statements: int = 0
    skipped: Counter[str] = field(default_factory=Counter)


def rows(limit: int | None) -> Iterator[dict[str, Any]]:
    """Yield source rows, newest batch at a time."""
    table = parquet.ParquetFile(SOURCE)
    seen = 0
    for batch in table.iter_batches(columns=_COLUMNS):
        for row in batch.to_pylist():
            if limit is not None and seen >= limit:
                return
            seen += 1
            yield row


def decode(value: Any) -> Any:  # noqa: ANN401 - JSON payload, shape unknown by design
    """Decode a JSON-encoded column, tolerating DrugBank's literal nulls."""
    if isinstance(value, (str, bytes)):
        try:
            return json.loads(value)
        except json.JSONDecodeError:
            return None
    return value


def as_list(value: Any, key: str) -> list[Any]:  # noqa: ANN401 - JSON payload
    """DrugBank wraps a single child in a dict and several in a list."""
    if isinstance(value, list):
        return value
    if isinstance(value, dict):
        inner = value.get(key, value)
        return inner if isinstance(inner, list) else [inner]
    return []


def text(value: Any) -> str:  # noqa: ANN401 - JSON scalar
    """Escape a value for a TypeQL double-quoted literal."""
    return str(value).replace("\\", "\\\\").replace('"', '\\"')


def quoted(value: Any) -> str:  # noqa: ANN401 - JSON scalar
    """A TypeQL string literal."""
    return f'"{text(value)}"'


def statements_for(row: dict[str, Any]) -> list[str]:  # noqa: C901 - one row's shape, spelled out
    """Build the insert statements for one DrugBank row.

    Every statement that links instances starts with ``match``: in TypeQL a query
    is one pipeline, so a variable cannot travel between two calls. Matching the
    drug by its key is the only way to relate a newly-written molecule to it.
    """
    drugbank_id = row.get("drugbank_id")
    if not drugbank_id:
        return []
    drug_id = text(drugbank_id)

    attributes = [f"has drugbank-id {quoted(drugbank_id)}"]
    if row.get("name"):
        attributes.append(f"has name {quoted(row['name'])}")
    if row.get("cas_number"):
        attributes.append(f"has cas-number {quoted(row['cas_number'])}")
    if row.get("average_mass"):
        attributes.append(f"has mass {float(row['average_mass'])}")
    groups = [group.strip() for group in str(row.get("groups") or "").split(";") if group.strip()]
    attributes.extend(f"has groups {quoted(group)}" for group in groups)

    statements = [f"insert $d isa drug, {', '.join(attributes)};"]

    for target in as_list(decode(row.get("targets")), "target"):
        if not isinstance(target, dict):
            continue
        molecule_id = target.get("id") or target.get("name")
        if not molecule_id:
            continue
        molecule = text(molecule_id)
        molecule_name = target.get("name")
        name_clause = f", has name {quoted(molecule_name)}" if molecule_name else ""
        statements.append(f"insert $m isa molecule, has molecule-id {quoted(molecule_id)}{name_clause};")

        actions = [
            str(item.get("action") if isinstance(item, dict) else item)
            for item in as_list(target.get("actions"), "action")
            if item
        ] or ["unknown"]
        organism = target.get("organism")
        observations = "".join(f", has action {quoted(action)}" for action in actions)
        if organism:
            observations += f", has organism {quoted(organism)}"
        statements.append(
            f"match $d isa drug, has drugbank-id {quoted(drug_id)}; "
            f"$m isa molecule, has molecule-id {quoted(molecule)}; "
            f"insert $a isa acts-on (substance: $d, target: $m){observations};"
        )

    for pathway in as_list(decode(row.get("pathways")), "pathway"):
        if not isinstance(pathway, dict) or not pathway.get("smpdb-id"):
            continue
        smpdb_id = text(pathway["smpdb-id"])
        details = f"has smpdb-id {quoted(pathway['smpdb-id'])}"
        if pathway.get("name"):
            details += f", has name {quoted(pathway['name'])}"
        if pathway.get("category"):
            details += f", has category {quoted(pathway['category'])}"
        statements.append(f"insert $p isa pathway, {details};")
        statements.append(
            f"match $d isa drug, has drugbank-id {quoted(drug_id)}; "
            f"$p isa pathway, has smpdb-id {quoted(smpdb_id)}; "
            f"insert (pathway: $p, member: $d) isa pathway-membership;"
        )

    return statements


def main() -> int:
    """Load the P0 subset, reporting progress and every refusal it swallowed."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--schema", action="store_true", help="Load scripts/schema.tql and exit.")
    parser.add_argument("--limit", type=int, default=None, help="Stop after N source rows.")
    parser.add_argument("--database", default=None, help="Database name; defaults to settings.")
    args = parser.parse_args()

    from typedb.driver import (  # noqa: PLC0415 - lazy, see the port's docstring
        Credentials,
        DriverOptions,
        DriverTlsConfig,
        TransactionType,
        TypeDB,
    )

    from knowledge_hypergraph.infrastructure import (  # noqa: PLC0415 - lazy, see the port's docstring
        TypeDbSettings,
    )

    settings = TypeDbSettings()
    if not settings.password:
        print("HYPERGRAPH_PASSWORD is not set; refusing to write.", file=sys.stderr)
        return 2
    database = args.database or settings.database
    if not SOURCE.is_file():
        print(f"source not found: {SOURCE}", file=sys.stderr)
        return 2

    with TypeDB.driver(
        settings.address,
        Credentials(settings.username, settings.password),
        DriverOptions(DriverTlsConfig.disabled()),
    ) as driver:
        if args.schema:
            with driver.transaction(database, TransactionType.SCHEMA) as transaction:
                transaction.query(SCHEMA.read_text(encoding="utf-8"))
                transaction.commit()
            print(f"schema loaded into {database}")
            return 0

        tally = Tally()
        started = time.perf_counter()
        for row in rows(args.limit):
            tally.rows += 1
            for statement in statements_for(row):
                try:
                    with driver.transaction(database, TransactionType.WRITE) as transaction:
                        transaction.query(statement)
                        transaction.commit()
                    tally.statements += 1
                except Exception as error:  # noqa: BLE001 - a duplicate key is expected on a re-run
                    tally.skipped[type(error).__name__] += 1
            if tally.rows % PROGRESS_EVERY == 0:
                elapsed = time.perf_counter() - started
                print(f"  {tally.rows} rows, {tally.statements} statements ({tally.rows / elapsed:.1f} rows/s)")
        elapsed = time.perf_counter() - started
        print(
            f"loaded {tally.rows} rows as {tally.statements} statements in {elapsed:.1f}s; "
            f"skipped {dict(tally.skipped)}"
        )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
