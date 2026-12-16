# Lucent reverse proxy (self-host edge)

Selected with `REVERSE_PROXY=none|caddy|traefik|nginx` (capability catalog slot
`reverse_proxy`). Compose profiles share those names. **Do not enable more than
one** proxy profile at a time.

| Choice    | TLS                             | Notes                                                             |
| --------- | ------------------------------- | ----------------------------------------------------------------- |
| `caddy`   | Automatic HTTPS (Let's Encrypt) | Simplest for a public domain                                      |
| `traefik` | ACME HTTP challenge             | **File provider only** — no `docker.sock`                         |
| `nginx`   | Mount certs under `certs/`      | HTTP by default; uncomment HTTPS in `nginx.conf` when certs exist |

## Required env (when not `none`)

```text
REVERSE_PROXY=caddy          # or traefik / nginx
PROXY_DOMAIN=example.com
TRUST_PROXY=true
PUBLIC_BASE_URL=https://example.com
PROXY_ACME_EMAIL=you@example.com   # recommended for caddy/traefik
COMPOSE_PROFILES=…,caddy           # match REVERSE_PROXY
```

App still listens on `3000` inside the compose network; firewall public access
to `80`/`443` only when a proxy profile is on.
