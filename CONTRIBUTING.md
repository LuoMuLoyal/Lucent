# Contributing to Lucent

## Branch Naming

- `feat/<short-description>` — new features
- `fix/<short-description>` — bug fixes
- `docs/<short-description>` — documentation changes
- `refactor/<short-description>` — code restructuring without feature changes
- `chore/<short-description>` — tooling, dependencies, CI

## Commit Convention

使用约定式提交（Conventional Commits）：

```
type(scope): 中文摘要
```

- `type`: feat, fix, docs, refactor, test, chore
- `scope`: 模块名（如 auth, medicines, assistant, dose, record, analysis）
- 摘要：中文，简洁描述变更内容
- **只有存在破坏性变更或与之前行为不兼容时才写 commit body**；普通提交保持单行摘要即可

## Pull Requests

One PR does one thing. If two unrelated things need doing, open two PRs — reviewers
budget attention by file count, and a wider scope is exactly what buries the handful
of files that actually need reading.

Use the same format for the PR title as for the commit subject
(`type(scope): short summary`), adding `!` after the type for a breaking change.
**The title is the only field that reaches `git log --oneline` and the release notes**,
so "Fix bug" and "Update code" cannot be found later.

Fill in the body following [.github/pull_request_template.md](.github/pull_request_template.md).
Four points carry most of the value:

1. **Summary answers "why" first.** The diff shows what changed; it cannot show why,
   or which alternatives were rejected. That information exists only in the author's
   head and is lost for good once the PR is stale.
2. **List every breaking change old → new.** A change is breaking when downstream must
   change code, configuration, data or deployment to upgrade safely: renamed public
   functions/types/fields/packages/commands, changed signatures or config keys, changed
   persistence or serialization behavior, and HTTP route changes where the old path no
   longer exists. All four are required: old → new, who breaks, upgrade steps, rollback.
3. **Add "How to review" for large diffs.** Above roughly 20 files, say which changes are
   mechanical and which need real reading, and include any command that shrinks the diff
   (`git diff --color-moved`).
4. **Tick only the checks you actually ran.** Write "not run" plus how it will be covered
   instead; marking an unverified check as verified is worse than leaving it unchecked.

A cross-repo contract change (renamed backend route or field) must state the client
regeneration steps and ship in the same release window: `contract/bootstrap.dart` on the
Luminous side (see API Contract Changes below) and `pnpm --filter @luminary/lumine contract`
in this repository.

## Before Creating a PR

```bash
pnpm check
```

This runs lint, app typecheck, tools typecheck, build, unit tests, and e2e tests. The tools project inherits the root decorator settings now, so imports from Nest app modules are type-checked under the same decorator-capable baseline instead of a stripped-down tools-only compiler mode. For the same app-level TypeScript coverage used by `pnpm check` including spec/e2e files:

```bash
pnpm typecheck
```

Deployment is three hosts each running a repo compose with plain `docker compose`
(GitHub Actions CD only builds & pushes the publisher's own image,
`REGISTRY_IMAGE` GitHub secret, e.g. `docker.io/<your-user>/lucent`);
see [docs/reference/deployment.md](docs/reference/deployment.md) for the model and
[docs/howto/deploy.md](docs/howto/deploy.md) for the steps.

## What Not To Commit

- IDE configuration files (`.vscode/`, `.idea/`)
- Build artifacts (`dist/`, `coverage/`)
- Local environment files (`.env`, `.env.test`, `.env.production`)
- Generated docs that can be regenerated (`docs/reference/generated/compodoc/` — regenerate with `pnpm docs:compodoc`)
- `node_modules/`

## Code Style

- Follow the module subdirectory whitelist defined in `AGENTS.md`.
- Modules migrated to the DDD four layers ([ADR-0024](docs/reference/adr/0024-ddd-bounded-contexts-and-aggregates.md))
  use `domain/` `application/` `adapters/` `infrastructure/`; legacy `services/` /
  `repositories/` keep `.service.ts` / `.repository.ts` until migrated. Do not create both.
- One barrel per module, at the module root. **No sub-directory barrels** — not for `dto/`, not for
  `services/`. Cross-module imports go through the module root barrel.
- Use `pnpm lint:check` to verify before committing.

## API Contract Changes

When controller or DTO code changes:

1. Run `pnpm export:openapi` to regenerate `docs/reference/generated/openapi.json` and the equivalent `openapi.yaml`, then commit both files.
2. In the Luminous repo, regenerate the Flutter client:
   ```bash
   cd ../Luminous
   dart run scripts/contract/bootstrap.dart
   dart run scripts/contract/verify_openapi.dart
   ```
3. In this repo, regenerate the Lumine client:
   ```bash
   pnpm --filter @luminary/lumine contract
   ```
4. Append a dated entry to `docs/logs/migration-log/YYYY-MM-DD.md`.

路径或字段**改名**时，旧名字不会保留别名，上述两个客户端与后端必须在同一发布窗口内落地；
PR 正文按模板的 Breaking changes 一节列出旧 → 新映射与回滚方式。

## Architecture Changes

When module structure, dependencies, or AI pipeline architecture changes:

1. Run `pnpm docs:compodoc` to regenerate architecture docs.
2. Update `docs/explanation/architecture.md` if the layering or module-discipline narrative
   changed.
3. Consider creating an ADR in `docs/reference/adr/` if the decision is significant.

## Documentation

- See `docs/README.md` for the document boundaries and update map.
- Any backend code change: append to today's `docs/logs/migration-log/YYYY-MM-DD.md`.
- Completed TODO items: delete the line from `docs/TODO.md`.
- Active multi-step plans: `plans/YYYY-MM-DD-short-task-name.md`.

## Community

- Behaviour expectations: [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md).
- Security reports: follow [SECURITY.md](SECURITY.md) rather than opening a public issue.
- Third-party components and their licences: [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
