/**
 * Builds the executable GraphQL schema from the generated user OpenAPI view.
 *
 * Types and CRUD resolvers come from `openapi-to-graphql` (no handwritten
 * ObjectType tree). Only the subscription root and the `viewer` alias are a
 * small handwritten extension, attached to the generated schema.
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import {
  GraphQLError,
  GraphQLObjectType,
  GraphQLSchema,
  type GraphQLField,
  extendSchema,
  parse,
} from 'graphql';

import { GraphqlEvents } from '../../../common/events/graphql.service.js';
import { createDomainFailure } from '../../../common/result/index.js';
import { DomainFailureException } from '../../../common/result/unwrap-result.js';
import {
  GraphqlSchemaPort,
  type GraphqlContext,
} from '../application/ports/schema.js';
import { GraphqlRestFetcher } from './rest-fetcher.js';
import { GRAPHQL_BASE_URL } from './openapi-filter.js';

const require = createRequire(import.meta.url);
const { createGraphQLSchema } = require('openapi-to-graphql') as {
  createGraphQLSchema: (
    oas: unknown,
    options?: Record<string, unknown>,
  ) => Promise<{ schema: GraphQLSchema }>;
};

export type { GraphqlContext };

type ResolverParams = {
  args?: Record<string, unknown>;
  context?: GraphqlContext;
};

const EXTENSION_SDL = `
extend type Query {
  viewer: AccountResponse
}

type Subscription {
  notificationCreated: NotificationDetailResponse!
  reminderDeliveryUpdated: ReminderDeliveryReceiptResponseItem!
}
`;

function authRequired(): GraphQLError {
  return new GraphQLError('Authentication required', {
    extensions: { code: 'AUTH_REQUIRED', status: 401 },
  });
}

/**
 * RxJS 7 Observables are not AsyncIterable in this runtime; GraphQL `subscribe`
 * requires an async iterator. This adapter keeps one pending consumer queue.
 */
function toAsyncIterable<T>(
  subscribe: (emit: (value: T) => void) => () => void,
): AsyncIterable<T> {
  return {
    [Symbol.asyncIterator]() {
      const queue: T[] = [];
      const waiters: Array<(result: IteratorResult<T>) => void> = [];
      let done = false;
      const unsubscribe = subscribe((value) => {
        const waiter = waiters.shift();
        if (waiter) waiter({ value, done: false });
        else queue.push(value);
      });
      return {
        next(): Promise<IteratorResult<T>> {
          const queued = queue.shift();
          if (queued !== undefined) {
            return Promise.resolve({ value: queued, done: false });
          }
          if (done)
            return Promise.resolve({ value: undefined as T, done: true });
          return new Promise((resolve) => {
            waiters.push(resolve);
          });
        },
        return(): Promise<IteratorResult<T>> {
          done = true;
          unsubscribe();
          for (const waiter of waiters.splice(0)) {
            waiter({ value: undefined as T, done: true });
          }
          return Promise.resolve({ value: undefined as T, done: true });
        },
      };
    },
  };
}

@Injectable()
export class GraphqlSchemaService
  extends GraphqlSchemaPort
  implements OnModuleInit
{
  private readonly logger = new Logger(GraphqlSchemaService.name);
  private built: GraphQLSchema | null = null;

  constructor(
    private readonly restFetcher: GraphqlRestFetcher,
    private readonly events: GraphqlEvents,
  ) {
    super();
  }

  get schema(): GraphQLSchema {
    if (this.built == null) {
      throw new DomainFailureException(
        createDomainFailure({
          kind: 'internal',
          code: 'INTERNAL_ERROR',
          cause: 'GraphQL schema requested before module init completed',
        }),
      );
    }
    return this.built;
  }

  async onModuleInit(): Promise<void> {
    const here = dirname(fileURLToPath(import.meta.url));
    const openApi = JSON.parse(
      readFileSync(join(here, 'generated', 'openapi-user.json'), 'utf8'),
    ) as unknown;

    const { schema } = await createGraphQLSchema(openApi, {
      baseUrl: GRAPHQL_BASE_URL,
      operationIdFieldNames: true,
      viewer: false,
      fillEmptyResponses: true,
      equivalentToMessages: false,
      headers: (
        _method: string,
        _path: string,
        _title: string,
        resolverParams?: ResolverParams,
      ) => {
        const context = resolverParams?.context;
        if (context == null) return undefined;
        const headers: Record<string, string> = { ...context.headers };
        if (resolverParams?.args?.['acceptLanguage'] != null) {
          delete headers['accept-language'];
        }
        return headers;
      },
      fetch: (url: string, init?: Parameters<GraphqlRestFetcher['fetch']>[1]) =>
        this.restFetcher.fetch(url, init),
    });

    this.built = this.extend(schema);
    this.logger.log('GraphQL schema initialized');
  }

  private extend(schema: GraphQLSchema): GraphQLSchema {
    let extended = extendSchema(schema, parse(EXTENSION_SDL));
    // `extendSchema` adds the `Subscription` object type but only wires the
    // schema's root operation types from the existing config; attach it as the
    // subscription root explicitly.
    const subscriptionType = extended.getType('Subscription');
    if (
      extended.getSubscriptionType() == null &&
      subscriptionType instanceof GraphQLObjectType
    ) {
      extended = new GraphQLSchema({
        ...extended.toConfig(),
        subscription: subscriptionType,
      });
    }

    const viewer = extended.getQueryType()?.getFields()['viewer'];
    if (viewer != null) {
      viewer.resolve = async (
        _source: unknown,
        _args: unknown,
        context: GraphqlContext,
      ): Promise<unknown> => {
        const response = await this.restFetcher.fetch(
          `${GRAPHQL_BASE_URL}/api/v1/account`,
          { method: 'GET', headers: context.headers },
        );
        return response.json();
      };
    }

    const subscriptions = extended.getSubscriptionType()?.getFields();
    this.attachSubscription(subscriptions?.['notificationCreated'], (userId) =>
      toAsyncIterable((emit) => {
        const subscription = this.events
          .watchNotificationCreated(userId)
          .subscribe(emit);
        return () => {
          subscription.unsubscribe();
        };
      }),
    );
    this.attachSubscription(
      subscriptions?.['reminderDeliveryUpdated'],
      (userId) =>
        toAsyncIterable((emit) => {
          const subscription = this.events
            .watchReminderDeliveryUpdated(userId)
            .subscribe(emit);
          return () => {
            subscription.unsubscribe();
          };
        }),
    );

    return extended;
  }

  private attachSubscription(
    field: GraphQLField<unknown, GraphqlContext> | undefined,
    stream: (userId: string) => AsyncIterable<unknown>,
  ): void {
    if (field == null) return;
    field.subscribe = (_source, _args, context) => {
      if (context.userId == null) throw authRequired();
      return stream(context.userId);
    };
    field.resolve = (payload) => payload;
  }
}
