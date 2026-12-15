# Lucent Admin

> Vendored from [`satnaing/shadcn-admin`](https://github.com/satnaing/shadcn-admin) at upstream commit `e16c87f`, then wired to Lucent’s admin APIs. Independent pnpm project under `Lucent/admin` (also listed in the root workspace as package `lucent-admin`). Run `pnpm install` / `pnpm build` from this directory, or `pnpm --filter lucent-admin …` from the Lucent root.

Lucent management console: users, content, data browser, connectors/skills ops, and audit.

## Tech Stack

**UI:** [ShadcnUI](https://ui.shadcn.com) (TailwindCSS + RadixUI)

**Build Tool:** [Vite](https://vitejs.dev/)

**Routing:** [TanStack Router](https://tanstack.com/router/latest)

**Type Checking:** [TypeScript](https://www.typescriptlang.org/)

**Linting/Formatting:** [ESLint](https://eslint.org/) & [Prettier](https://prettier.io/)

**Icons:** [Lucide Icons](https://lucide.dev/icons/) (brand mark uses Lucide `Lamp`)

**Auth:** Lucent JWT session with server-side AdminRole permissions

## Development

Run commands from `Lucent/admin`:

```powershell
pnpm install --frozen-lockfile
$env:VITE_API_BASE_URL = 'http://localhost:3000/api/v1'
pnpm dev
```

`VITE_API_BASE_URL` defaults to `/api/v1` (same-origin). For local development, point it at the running Lucent API and allow the Vite origin in backend CORS.

```powershell
pnpm build
pnpm lint
```

The panel authenticates against Lucent `POST /api/v1/auth/login` and `GET /api/v1/admin/me`. Access tokens stay in memory; refresh tokens are scoped to the current tab session. Admin permissions are enforced by Lucent on every API request. The frontend hides unavailable navigation, but it is not an authorization boundary.

## Production Mount Point

The SPA is served by the Lucent backend at `/admin` from the same origin as the API. Two settings must stay aligned with `ADMIN_CONSOLE_ROOT_PATH` in `Lucent/src/admin-console/constants/console.constants.ts`:

- `base: '/admin/'` in `vite.config.ts` — makes Vite emit `/admin/assets/*` URLs.
- `basepath: '/admin'` on the router in `src/main.tsx` — makes client-side links resolve under the mount point.

`Lucent/Dockerfile` builds this project in its own stage and copies `admin/dist` into the image; `ADMIN_CONSOLE_DIR` overrides the directory the backend reads.

## Screens

Screens backed by a Lucent endpoint live under **Overview**, **Accounts** (users, administrators, clinic-summary shares, data browser), **Content**, **Metrics & audit**, and **Operations** (connectors, skills, dependencies, queues). Each entry is hidden when the signed-in administrator lacks the permission its endpoint requires. Write controls are also hidden without the matching write permission; the API still re-checks every mutation.

The Operations sidebar adds a Notifications page: a batch form (title, content, optional action route, push switch) that selects recipients individually or by account filter (max 100), reports per-recipient outcomes, and lists push deliveries with a Retry action for `failed` rows (ops:write).

Users can receive an admin-sent `system_announcement` with optional JPush push and an operations-triggered manual Today-analysis refresh when the administrator holds `ops:write`; both actions are available on the user detail page.

Users, shares, skills, connectors and audit logs use server-side pagination with the shadcn `Pagination` footer (page kept in the URL). The data browser supports `sort`/`order`, offers an export-retry action for failed or unavailable `export-requests` rows when the administrator holds `ops:write`, and exposes the read-only wake-scheduling, DrugBank extension, Onsides, layout, domain-event and medicine-notify-mark resources. Dependencies renders capability declarations, the runtime snapshot values, and LightRAG reindex controls for both the `qa` and `leaflet` workspaces with an optional ingest limit.

The upstream template pages (`apps`, `chats`, `tasks`, `settings/*`, `help-center`, the Clerk demo group, and the template `sign-up` / `otp` / `forgot-password` / `sign-in-2` forms) are **kept** and listed under the **Template** / **Template · Forms** sidebar groups for reference. They render placeholder data and have no Lucent API behind them. They are not an authentication path into the console: the session comes only from Lucent `POST /api/v1/auth/login`.

The template error pages are linked at their real paths (`/401`, `/403`, `/404`, `/500`, `/503`).

## Upstream

UI scaffolding originates from shadcn-admin (MIT). Lucent-specific branding, APIs, and navigation live in this tree; keep upstream template routes rather than deleting unused demos.

## License

Licensed under the [MIT License](https://choosealicense.com/licenses/mit/)
