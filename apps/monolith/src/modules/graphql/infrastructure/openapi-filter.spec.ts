import {
  collectFilteredOperationIds,
  filterUserOpenApi,
  GRAPHQL_BEARER_SCHEME,
  isGraphqlUserPath,
} from './openapi-filter.js';

describe('openapi-filter', () => {
  it('excludes admin, health and channel-internal paths', () => {
    expect(isGraphqlUserPath('/api/v1/admin/users')).toBe(false);
    expect(isGraphqlUserPath('/api/v1/health/live')).toBe(false);
    expect(isGraphqlUserPath('/api/v1/channels/internal/resolve')).toBe(false);
    expect(isGraphqlUserPath('/api/v1/user/record')).toBe(true);
    expect(isGraphqlUserPath('/api/v1/adminical')).toBe(true);
  });

  it('filters paths, adds the bearer scheme and keeps nullable fields optional', () => {
    const source = {
      paths: {
        '/api/v1/user/record': {
          get: { operationId: 'listDailyRecords' },
        },
        '/api/v1/admin/users': {
          get: { operationId: 'listAdminUsers' },
        },
      },
      components: {
        schemas: {
          Item: {
            type: 'object',
            additionalProperties: false,
            properties: {
              required: { type: 'string' },
              nullable: { type: 'string', nullable: true },
            },
            required: ['required', 'nullable'],
          },
        },
      },
    };

    const filtered = filterUserOpenApi(source);
    const components = filtered.components as {
      securitySchemes?: Record<string, unknown>;
      schemas?: Record<string, Record<string, unknown>>;
    };
    expect(Object.keys(filtered.paths)).toEqual(['/api/v1/user/record']);
    expect(collectFilteredOperationIds(filtered)).toEqual(['listDailyRecords']);
    expect(components.securitySchemes?.[GRAPHQL_BEARER_SCHEME]).toEqual({
      type: 'http',
      scheme: 'bearer',
      bearerFormat: 'JWT',
    });
    expect(components.schemas?.['Item']?.['properties']).toBeDefined();
    expect(components.schemas?.['Item']?.['required']).toEqual(['required']);
  });

  it('removes an empty required array after relaxing nullable properties', () => {
    const filtered = filterUserOpenApi({
      paths: {},
      components: {
        schemas: {
          NullableOnly: {
            type: 'object',
            additionalProperties: false,
            properties: { note: { type: 'string', nullable: true } },
            required: ['note'],
          },
        },
      },
    });
    const schema = (
      filtered.components as unknown as {
        schemas: Record<string, { required?: string[] }>;
      }
    ).schemas['NullableOnly'];
    expect(schema?.required).toBeUndefined();
  });
});
