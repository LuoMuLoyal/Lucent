# Tests — how they are written, whoever writes them.

The layout mirrors the package: tests/domain, tests/application,
tests/infrastructure, tests/interfaces, tests/composition.
tests/architecture checks the structure of the code, tests/fakes holds
fakes of ports, tests/hooks checks the Claude Code hooks, and test_codegen.py
(with the code generator) checks its guards.

A test states behaviour.

- The name is a claim about it: test_create_item_rejects_negative_quantity,
  not test_create_item_2.
- One scenario per test: arrange, act, assert. parametrize is for a table
  of inputs that share one behaviour.
- Assert a concrete value. "Something came back" (is not None, len > 0,
  isinstance) is not a check.
- A new test fails without the change it covers. A bug fix starts with a
  test that reproduces the bug.

A failing test is a question, not an obstacle.

- First decide which is wrong: the test or the code.
- The expected value changes only when the requirement changed, and the
  change is stated explicitly.
- A test is never weakened, skipped or deleted to make the suite pass.

domain — rules and invariants, edge values, domain errors.

- Plain objects only: no mocks, no I/O, no async.

application — a use case scenario end to end: input and output, the state
of the ports after the call, branches on domain errors, the permission check.

- Ports are replaced by fakes from tests/fakes: an in-memory subclass of
  the port, not a Mock. Assert the result and the state of the fake, never
  which methods were called and with what.
- A fake of a store keeps copies, and returns copies, as long as what it
  keeps is mutable: handing out the very object it stores lets a use case
  that mutates an entity and forgets to save it pass, because the stored
  object changed with it. Frozen entities need no copying.
- Domain rules are not tested again here.

infrastructure — the contract of a port on the real technology: what was
written is read back, a missing record gives the answer the port promises.

- No business scenarios.
- The implementation is built with its settings directly
  (JsonStore(JsonSettings(path=tmp_path / "store.json"))): the container is
  not involved and no environment variable is set.
- A test that needs live services is marked pytestmark = pytest.mark.integration.
  Pre-commit runs pytest -m "not integration", so those run in CI or by hand,
  with the services up. A test that needs no services is not marked: an
  in-memory adapter runs in pre-commit like any other test.

interfaces — the mapping: status codes, the shape of the response,
authentication, an error turned into a status, no extra fields leaving
the service.

- The adapter is called directly with the use case it needs; the entrypoint
  that resolves it from the container is covered in tests/composition.
- A fake use case is a plain class with async **call** and inherits
  nothing: IUseCase is a Protocol, so it type-checks anywhere the real use
  case is expected, and auto-wiring — which registers every subclass —
  never sees it. A fake of a port does subclass its port: implementations
  are taken from the package only, never from tests.
- Every endpoint of a handwritten router gets a test here: the status, the
  body, and the error it turns into a status.

composition — the application is assembled: the container builds and the
app starts. These tests catch wiring errors (a port without an
implementation, two use cases with one key) that every other test, built
from fakes, never sees.

Everywhere:

- Async tests are marked @pytest.mark.anyio.
- No sleep, no real time, no unseeded randomness: time and identifiers come
  through ports and are fixed in fakes.
- Frameworks are not tested: request validation, pydantic parsing and
  dependency resolution work without our tests.
- Coverage is a report (pytest --cov), not a goal: a test that exists only
  to raise it is not written.
