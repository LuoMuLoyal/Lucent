/**
 * In-process fetch adapter backing generated GraphQL resolvers.
 *
 * The OpenAPI→GraphQL generator emits resolvers that call REST. Instead of
 * opening a loopback TCP connection, the custom `fetch` forwards into the
 * running Fastify instance via `inject()`, keeping the same auth, validation,
 * ownership and Problem Details path as an external REST caller.
 */
import { Injectable, Logger } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';
import { GraphQLError } from 'graphql';
import type {
  FastifyInstance,
  InjectOptions,
  LightMyRequestResponse,
} from 'fastify';

import { problemCodeForStatus } from '../../../common/api/status-fallback.js';
import { PROBLEM_CODE_UNMAPPED } from '../../../common/api/status-fallback.js';

const HTTP_SUCCESS_MIN = 200;
const HTTP_SUCCESS_MAX = 299;

type FetchRequestInit = {
  method?: string;
  headers?: HeadersInit;
  body?: BodyInit | null;
  [key: string]: unknown;
};

function headersToRecord(
  headers: HeadersInit | undefined,
): Record<string, string> {
  if (headers == null) return {};
  const record: Record<string, string> = {};
  if (Array.isArray(headers)) {
    for (const [key, value] of headers) record[key.toLowerCase()] = value;
    return record;
  }
  if (typeof (headers as { forEach?: unknown }).forEach === 'function') {
    (headers as Headers).forEach((value, key) => {
      record[key.toLowerCase()] = value;
    });
    return record;
  }
  for (const [key, value] of Object.entries(
    headers as Record<string, unknown>,
  )) {
    if (typeof value === 'string') record[key.toLowerCase()] = value;
  }
  return record;
}

function parseProblemBody(
  body: string,
  logger: Logger,
  statusCode: number,
): Record<string, unknown> | null {
  if (body.trim().length === 0) return null;
  try {
    const parsed: unknown = JSON.parse(body);
    return parsed != null &&
      typeof parsed === 'object' &&
      !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch (error) {
    logger.warn(
      `REST error response (status=${String(statusCode)}) was not valid Problem Details JSON: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
    return null;
  }
}

@Injectable()
export class GraphqlRestFetcher {
  private readonly logger = new Logger(GraphqlRestFetcher.name);

  constructor(private readonly adapterHost: HttpAdapterHost) {}

  async fetch(input: string, init?: FetchRequestInit): Promise<Response> {
    const fastify = this.adapterHost.httpAdapter.getInstance<FastifyInstance>();
    const url = new URL(input);
    const headers = headersToRecord(init?.headers);
    delete headers['host'];
    delete headers['content-length'];

    const request: InjectOptions = {
      method: (init?.method ?? 'GET').toUpperCase() as NonNullable<
        InjectOptions['method']
      >,
      url: `${url.pathname}${url.search}`,
      headers,
      ...(typeof init?.body === 'string' ? { payload: init.body } : {}),
    };

    const response = await fastify.inject(request);
    if (
      response.statusCode < HTTP_SUCCESS_MIN ||
      response.statusCode > HTTP_SUCCESS_MAX
    ) {
      throw this.toGraphQLError(response);
    }
    return this.toResponse(response);
  }

  private toResponse(response: LightMyRequestResponse): Response {
    const headers = new Headers();
    for (const [key, value] of Object.entries(response.headers)) {
      if (Array.isArray(value)) {
        for (const item of value) headers.append(key, item);
      } else if (value != null) {
        headers.set(key, String(value));
      }
    }
    const body = response.body;
    return new Response(body.length > 0 ? body : null, {
      status: response.statusCode,
      headers,
    });
  }

  private toGraphQLError(response: LightMyRequestResponse): GraphQLError {
    const problem = parseProblemBody(
      response.body,
      this.logger,
      response.statusCode,
    );
    const fallbackCode =
      problemCodeForStatus(response.statusCode) ?? PROBLEM_CODE_UNMAPPED.http;
    const rawCode = problem?.['code'];
    const code =
      typeof rawCode === 'string' && rawCode.length > 0
        ? rawCode
        : fallbackCode;
    const detail =
      typeof problem?.['detail'] === 'string'
        ? problem['detail']
        : typeof problem?.['title'] === 'string'
          ? problem['title']
          : `REST operation failed with status ${String(response.statusCode)}`;

    const extensions: Record<string, unknown> = {
      code,
      status: response.statusCode,
    };
    if (problem != null) {
      for (const key of [
        'type',
        'title',
        'detail',
        'retryable',
        'retryAfter',
        'errors',
        'traceId',
      ] as const) {
        if (problem[key] !== undefined) extensions[key] = problem[key];
      }
    }
    return new GraphQLError(detail, { extensions });
  }
}
