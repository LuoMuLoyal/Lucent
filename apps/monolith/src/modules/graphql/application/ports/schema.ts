import type { GraphQLSchema } from 'graphql';

/**
 * Request-scoped GraphQL execution context shared by HTTP and WebSocket
 * adapters. Headers are forwarded to the delegated REST call; `userId` is only
 * populated for authenticated subscriptions/events.
 */
export interface GraphqlContext {
  headers: Record<string, string>;
  userId: string | null;
}

/** Port exposing the generated executable schema to HTTP/WS adapters. */
export abstract class GraphqlSchemaPort {
  abstract get schema(): GraphQLSchema;
}
