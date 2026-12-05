"""Row ceilings for one query.

A cap exists because a projection over a large hypergraph returns a document set
that no model should receive: the tool's answer is a handful of rows that support
one claim, not a dump of the graph.
"""

#: Rows returned when the caller does not ask for a specific number.
DEFAULT_ROW_LIMIT = 100

#: Never return more than this, whatever the caller asks for.
MAX_ROW_LIMIT = 1_000
