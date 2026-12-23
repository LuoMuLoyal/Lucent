import { readFileSync } from 'node:fs';
import path from 'node:path';

import { parse, subscribe, type ExecutionResult } from 'graphql';
import request from 'supertest';

import { GraphqlEvents } from '../../../src/common/events/graphql.service.js';
import { GraphqlSchemaService } from '../../../src/modules/graphql/infrastructure/schema.service.js';
import {
  cleanupDatabase,
  createAccessToken,
  createTestApp,
  createTestUser,
  bearer,
  type E2eTestContext,
} from '../../helpers/e2e-helpers.js';
import {
  collectFilteredOperationIds,
  filterUserOpenApi,
} from '../../../src/modules/graphql/infrastructure/openapi-filter.js';

const GRAPHQL_PATH = '/api/v1/graphql';

interface GraphqlResponse<T> {
  data?: T;
  errors?: Array<{
    message: string;
    extensions?: Record<string, unknown>;
  }>;
}

async function graphql<T>(
  ctx: E2eTestContext,
  body: {
    query: string;
    variables?: Record<string, unknown>;
    operationName?: string;
  },
  token?: string,
): Promise<GraphqlResponse<T>> {
  const req = request(ctx.app.getHttpServer()).post(GRAPHQL_PATH);
  if (token != null) req.set('Authorization', bearer(token));
  const response = await req.send(body);
  return response.body as GraphqlResponse<T>;
}

describe('GraphQL user API (e2e)', () => {
  let ctx: E2eTestContext;
  let userId: string;
  let token: string;

  beforeAll(async () => {
    ctx = await createTestApp();
    await cleanupDatabase(ctx.prisma);
    const user = await createTestUser(ctx.prisma);
    userId = user.id;
    token = await createAccessToken(
      ctx.jwtService,
      ctx.configService,
      user.id,
      user.email,
    );
  });

  afterAll(async () => {
    await cleanupDatabase(ctx.prisma);
    await ctx.app.close();
  });

  it('exposes introspection and every filtered user-facing OpenAPI operation', async () => {
    const response = await graphql<{
      __schema: {
        queryType: { fields: Array<{ name: string }> } | null;
        mutationType: { fields: Array<{ name: string }> } | null;
        subscriptionType: { fields: Array<{ name: string }> } | null;
      };
    }>(
      ctx,
      {
        query: `{
          __schema {
            queryType { fields { name } }
            mutationType { fields { name } }
            subscriptionType { fields { name } }
          }
        }`,
      },
      token,
    );
    expect(response.errors).toBeUndefined();
    const schema = response.data?.__schema;
    const exposed = new Set([
      ...(schema?.queryType?.fields ?? []).map((field) => field.name),
      ...(schema?.mutationType?.fields ?? []).map((field) => field.name),
    ]);
    const source = JSON.parse(
      readFileSync(
        path.resolve(
          process.cwd(),
          '../../docs/reference/generated/openapi.json',
        ),
        'utf8',
      ),
    ) as Parameters<typeof filterUserOpenApi>[0];
    const expected = collectFilteredOperationIds(filterUserOpenApi(source));
    const missing = expected.filter((id) => !exposed.has(id));
    expect(missing).toEqual([]);
    expect(exposed.has('viewer')).toBe(true);
    expect(exposed.has('getAdminUser')).toBe(false);
    expect(
      (schema?.subscriptionType?.fields ?? []).map((field) => field.name),
    ).toEqual(
      expect.arrayContaining([
        'notificationCreated',
        'reminderDeliveryUpdated',
      ]),
    );
  });

  it('reads and writes a daily record through generated resolvers', async () => {
    const create = await graphql<{
      createDailyRecord: { id: string; kind: string };
    }>(
      ctx,
      {
        query: `mutation($input: CreateDailyRecordRequestInput!) {
          createDailyRecord(createDailyRecordRequestInput: $input) {
            id
            kind
            occurredAt
          }
        }`,
        variables: {
          input: {
            kind: 'WATER',
            occurredAt: '2026-06-04',
            value: '3',
            unit: 'cups',
          },
        },
      },
      token,
    );
    expect(create.errors).toBeUndefined();
    const created = create.data?.createDailyRecord;
    expect(created?.id).toBeTruthy();
    expect(created?.kind).toBe('WATER');

    const list = await graphql<{
      listDailyRecords: { total: number; items: Array<{ id: string }> };
    }>(
      ctx,
      {
        query: `{
          listDailyRecords(date: "2026-06-04") {
            total
            items { id }
          }
        }`,
      },
      token,
    );
    expect(list.errors).toBeUndefined();
    expect(list.data?.listDailyRecords.total).toBeGreaterThanOrEqual(1);
    expect(
      list.data?.listDailyRecords.items.some((item) => item.id === created?.id),
    ).toBe(true);

    const trends = await graphql<{
      getDailyRecordTrends: {
        period: string;
        windowStart: string;
        windowEnd: string;
        aggregates: Array<{
          kind: string;
          recordedDays: number;
          points: Array<{ date: string; recorded: boolean }>;
        }>;
      };
    }>(
      ctx,
      {
        query: `{
          getDailyRecordTrends(date: "2026-06-04", period: WEEK) {
            period
            windowStart
            windowEnd
            aggregates {
              kind
              recordedDays
              points { date recorded }
            }
          }
        }`,
      },
      token,
    );
    expect(trends.errors).toBeUndefined();
    expect(trends.data?.getDailyRecordTrends.period).toBe('WEEK');
    expect(trends.data?.getDailyRecordTrends.windowEnd).toBe('2026-06-04');
    expect(trends.data?.getDailyRecordTrends.aggregates).toHaveLength(8);
    expect(
      trends.data?.getDailyRecordTrends.aggregates.find(
        (item) => item.kind === 'WATER',
      )?.recordedDays,
    ).toBeGreaterThanOrEqual(1);
  });

  it('returns Problem Details codes in GraphQL error extensions and enforces auth', async () => {
    const unauth = await graphql<{ getAccount: unknown }>(ctx, {
      query: `{ getAccount { id } }`,
    });
    expect(unauth.errors?.[0]?.extensions?.['code']).toBe('AUTH_REQUIRED');

    const missing = await graphql<{ getDailyRecord: unknown }>(
      ctx,
      {
        query: `{ getDailyRecord(id: "missing-record") { id } }`,
      },
      token,
    );
    expect(missing.errors?.[0]?.extensions?.['code']).toBe(
      'RESOURCE_NOT_FOUND',
    );
    expect(missing.errors?.[0]?.extensions?.['status']).toBe(404);
  });

  it('streams notificationCreated only to the subscribed user', async () => {
    const events = ctx.app.get(GraphqlEvents);
    const schemaService = ctx.app.get(GraphqlSchemaService);
    const subscribed = await subscribe({
      schema: schemaService.schema,
      document: parse(`
        subscription {
          notificationCreated { id title content type isRead createdAt }
        }
      `),
      contextValue: { headers: {}, userId },
    });
    if (!(Symbol.asyncIterator in subscribed)) {
      throw new Error('Expected subscription to return an async iterator');
    }
    const iterator = (subscribed as AsyncIterable<ExecutionResult>)[
      Symbol.asyncIterator
    ]();
    const pending = iterator.next();

    events.publishNotificationCreated('another-user', {
      id: 'notif-other',
      type: 'system_announcement',
      title: 'Other',
      content: 'Other',
      action: null,
      actionPayload: null,
      isRead: false,
      createdAt: '2026-12-23T00:00:00.000Z',
      readAt: null,
    });
    events.publishNotificationCreated(userId, {
      id: 'notif-1',
      type: 'system_announcement',
      title: 'Hello',
      content: 'Body',
      action: null,
      actionPayload: null,
      isRead: false,
      createdAt: '2026-12-23T00:00:00.000Z',
      readAt: null,
    });

    const received = await pending;
    if (received.done) throw new Error('subscription ended before event');
    const event = received.value;
    expect(event.errors).toBeUndefined();
    expect(
      (event.data as { notificationCreated: { id: string } })
        .notificationCreated.id,
    ).toBe('notif-1');
    await iterator.return?.();
  });

  it('serves viewer from the authenticated REST account resource', async () => {
    const response = await graphql<{ viewer: { id: string } }>(
      ctx,
      { query: `{ viewer { id } }` },
      token,
    );
    expect(response.errors).toBeUndefined();
    expect(response.data?.viewer.id).toBe(userId);
  });
});
