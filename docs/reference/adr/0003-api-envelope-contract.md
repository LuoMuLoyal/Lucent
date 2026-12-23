---
type: architecture-design
title: ADR-0003 API Envelope Contract
description: 决定响应包封（已由 ADR-0012 取代）。
status: deprecated
superseded_by: /reference/adr/0012-error-contract-and-result-boundary.md
generated:
  by: 'team:backend'
  at: '2026-12-23T00:00:00Z'
x-lucent-owner: backend
---

# ADR-0003: API Envelope Contract

- **Status**: superseded by ADR-0012
- **Date**: 2026-05-27
- **Deciders**: LuoMuLoyal

> This ADR records the historical envelope decision. The target HTTP response contract is defined
> by ADR-0012: successful responses return resource representations directly and ordinary HTTP
> failures use RFC 9457 Problem Details.

## Context

The original API used one generic `{ code, message, data }` envelope for successful and failed
responses. That shape made endpoint payloads less direct and allowed HTTP failures to look like
successful responses to generic clients. The target contract removes the generic success wrapper
and gives failures their own standard media type; implementation remains pending.

## Historical Decision

The API originally used this successful-response envelope:

```json
{
  "code": 0,
  "message": "",
  "data": { "id": "record_123" },
  "meta": { "traceId": "..." }
}
```

That decision is superseded. It remains in this ADR only as historical context for the contract
and generated-client changes that follow.

## Target Contract

Successful JSON responses return the endpoint's resource representation directly:

```http
HTTP/1.1 200 OK
Content-Type: application/json

{"id":"record_123","date":"2026-08-21"}
```

- `GET` returns the requested resource or an explicit collection representation.
- `POST` may return `201 Created` with the created resource.
- `PUT`/`PATCH` may return the updated resource or `204 No Content` when no representation is
  needed.
- `DELETE` normally returns `204 No Content`.
- Collection pagination metadata belongs to the collection representation, such as
  `{ "items": [...], "nextCursor": "..." }`; it is not placed inside a generic `data` wrapper.
- OpenAPI success schemas describe the actual resource representation returned on the wire.

Ordinary HTTP 4xx and 5xx responses use RFC 9457 `application/problem+json` as specified by
ADR-0012.

## GraphQL API (revised in place 2026-12-23)

The original draft's rejection of GraphQL is withdrawn. Lucent adopts a **full user-facing
GraphQL API** alongside REST:

- The GraphQL schema is generated from the filtered user-facing OpenAPI contract through
  `openapi-to-graphql` (`pnpm graphql:generate`), with resolvers delegating to the existing
  REST paths via in-process Fastify `inject()`. No handwritten ObjectType/DTO tree is kept in
  parallel with OpenAPI.
- The endpoint is `POST /api/v1/graphql`, and subscriptions use `graphql-ws` over
  `/api/v1/graphql`; the same JWT/cookie authentication, tenant ownership and user-scoped access
  rules apply. Admin, health-probe and channel-internal paths are excluded from the user schema.
- Successful responses use the GraphQL standard `{ data, errors? }` envelope; business failures
  use GraphQL `errors[].extensions` carrying the same stable problem catalog `code`, HTTP
  `status` and optional Problem Details fields defined by ADR-0012. REST keeps its direct-resource
  success representation and RFC 9457 error body.
- `GRAPHQL_ENABLED` is the total switch: enabled means the full filtered user schema, closed means
  the module is not mounted. Introspection is available to authenticated clients in development
  and production; generated clients consume the exported SDL at
  `docs/reference/generated/schema.graphql`.
- The disabled/streaming limits stay honest: binary/SSE REST transports remain HTTP endpoints where
  their transport cannot be represented in a GraphQL operation, while all user-facing CRUD/read
  operations remain present in the schema; subscriptions extend the generated root rather than
  replacing generated types.

## Historical Options Considered

### One envelope for both success and failure

Rejected. It made HTTP failures appear successful to proxies, retries, caches, and generic clients.

### HTTP status codes with endpoint-specific successful bodies

Accepted. HTTP status communicates the transport result, while each endpoint's schema describes its
resource representation directly.

### GraphQL

The original rejection as over-engineered is superseded by the 2026-12-23 adoption of a full
user-facing GraphQL API generated from the filtered OpenAPI contract; see "GraphQL API (revised
in place 2026-12-23)" above. This is an addition alongside REST, not a revival of the generic
envelope.

## Consequences

- Successful endpoint DTOs describe resource representations rather than a generic envelope.
- OpenAPI export and Luminous client generation are required when the success contract changes.
- The old success envelope interceptor and explicit success wrappers must be removed or adapted
  during the contract migration.
- The error filter and error DTOs follow ADR-0012.
