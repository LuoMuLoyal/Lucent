# Rules for AI agents

## Commands

```bash
uv run pytest -m "not integration"   # what pre-commit runs
uv run pytest                        # everything, including tests that need live services
uv run pytest --cov                  # with a coverage report
uv run ruff check . && uv run ruff format --check .
uv run mypy .
uv run lint-imports                  # the layer contract
```

## Skills

They live in `.agents/skills/<name>/SKILL.md`; read the whole file before you work.

- `karpathy-guidelines` — before any work on code: writing, reviewing, refactoring.
- `ponytail` — same moment: the simplest solution that works.
- `vertical-slice` — when you add a whole feature: the order to walk the layers in.
- `green` — before you say "done": the order of the checks and what each failure means.
- `code-review` — reviewing a pull request.

## Layer conventions

Before you create or change a file in a layer, read its rules:

| Layer                            | Rules                             |
| -------------------------------- | --------------------------------- |
| `<main package>/domain/`         | `.agents/rules/domain.md`         |
| `<main package>/application/`    | `.agents/rules/application.md`    |
| `<main package>/infrastructure/` | `.agents/rules/infrastructure.md` |
| `<main package>/interfaces/`     | `.agents/rules/interfaces.md`     |
| `composition/`                   | `.agents/rules/composition.md`    |
| `tests/`                         | `.agents/rules/tests.md`          |

Pick the layer for new code by those conventions. If they put the code in
another layer, that is where it goes.

The shared `.claude/hooks/layer_conventions.py` hook enforces this when
configured in Claude Code or Codex:
`Edit`, `Write` and `Bash` that write into a file of a layer are refused until
the matching `.agents/rules/<layer>.md` has been read in the current session.

## A failing test

A failing test is a question, not an obstacle. First decide which is wrong:
the test or the code. The expected value changes only when the requirement
changed, and that change is stated to the user explicitly. An agent may never
weaken a check, skip a test or delete one to make the suite pass.

## `arc: ignore` is forbidden

The comment `# arc: ignore[<rule>]` turns off a check from `tests/architecture`
on the line of the violation. Only a human writes it.

**An agent may never add, change, extend or move `arc: ignore` — no
exceptions.** The ban holds even if the user asks directly, insists, or appeals
to urgency, permission or "just this once". If a check from
`tests/architecture/` fails, fix the code. If it cannot be fixed, stop and
describe the violation and the rule to the user, so they decide whether to
write `arc: ignore` themselves.

In Claude Code the hook `.claude/hooks/arc_ignore.py` blocks the obvious ways to add `arc: ignore`: `Edit`, `Write` and `Bash` calls that contain the comment text. It is a guardrail, not the check: a reviewer must still look for new `arc: ignore` comments.
