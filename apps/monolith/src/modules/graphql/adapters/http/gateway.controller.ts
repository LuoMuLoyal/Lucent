import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Logger,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import { ApiExcludeController } from '@nestjs/swagger';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { execute, parse, validate, type GraphQLError } from 'graphql';

import { Public } from '../../../auth/index.js';
import {
  GraphqlSchemaPort,
  type GraphqlContext,
} from '../../application/ports/schema.js';

const BAD_REQUEST_STATUS = 400;

const FORWARDED_HEADER_NAMES = [
  'authorization',
  'cookie',
  'accept-language',
  'x-forwarded-for',
  'x-real-ip',
  'user-agent',
] as const;

interface GraphqlRequestBody {
  query?: unknown;
  variables?: unknown;
  operationName?: unknown;
}

interface GraphqlErrorPayload {
  message: string;
  locations?: GraphQLError['locations'];
  path?: GraphQLError['path'];
  extensions: Record<string, unknown>;
}

function validationError(message: string): { errors: GraphqlErrorPayload[] } {
  return {
    errors: [
      {
        message,
        extensions: { code: 'VALIDATION_FAILED', status: 400 },
      },
    ],
  };
}

function toErrorExtensions(error: GraphQLError): Record<string, unknown> {
  return error.extensions;
}

/**
 * HTTP GraphQL endpoint. Auth is delegated to the existing REST controllers
 * just like every generated resolver, so the same JWT/cookie rules apply.
 */
@ApiExcludeController()
@Public()
@Controller('graphql')
export class GraphqlGatewayController {
  private readonly logger = new Logger(GraphqlGatewayController.name);

  constructor(private readonly schemaService: GraphqlSchemaPort) {}

  @Post()
  @HttpCode(HttpStatus.OK)
  async execute(
    @Req() request: FastifyRequest,
    @Body() rawBody: GraphqlRequestBody | null | undefined,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<unknown> {
    const startedAt = Date.now();
    const body = rawBody ?? {};
    if (typeof body.query !== 'string' || body.query.trim().length === 0) {
      reply.status(BAD_REQUEST_STATUS);
      return validationError(
        'GraphQL request body must include a non-empty query string',
      );
    }

    const operationName =
      typeof body.operationName === 'string' ? body.operationName : undefined;
    const variables =
      body.variables != null &&
      typeof body.variables === 'object' &&
      !Array.isArray(body.variables)
        ? (body.variables as Record<string, unknown>)
        : undefined;

    const schema = this.schemaService.schema;
    let document;
    try {
      document = parse(body.query);
    } catch (error) {
      this.logger.warn(
        `GraphQL parse error: ${error instanceof Error ? error.message : String(error)}`,
      );
      reply.status(BAD_REQUEST_STATUS);
      return validationError(
        error instanceof Error ? error.message : String(error),
      );
    }

    const validationErrors = validate(schema, document);
    if (validationErrors.length > 0) {
      reply.status(BAD_REQUEST_STATUS);
      return {
        errors: validationErrors.map((error) => ({
          message: error.message,
          locations: error.locations,
          path: error.path,
          extensions: { code: 'VALIDATION_FAILED' },
        })),
      };
    }

    const context: GraphqlContext = {
      headers: this.pickHeaders(request),
      userId: null,
    };

    let result;
    try {
      result = await execute({
        schema,
        document,
        variableValues: variables,
        operationName,
        contextValue: context,
      });
    } catch (error) {
      this.logger.error(
        `GraphQL execution threw for ${operationName ?? 'anonymous'}: ${
          error instanceof Error ? error.message : String(error)
        }`,
        error instanceof Error ? error.stack : undefined,
      );
      return {
        errors: [
          {
            message: 'Internal server error',
            extensions: { code: 'INTERNAL_ERROR', status: 500 },
          },
        ],
      };
    }

    const errors = result.errors?.map((error) => ({
      message: error.message,
      locations: error.locations,
      path: error.path,
      extensions: toErrorExtensions(error),
    }));
    const errorCodes = (result.errors ?? [])
      .map((error) => toErrorExtensions(error)['code'])
      .filter((code): code is string => typeof code === 'string');
    this.logger.log(
      `GraphQL ${operationName ?? 'anonymous'} ${String(Date.now() - startedAt)}ms${
        errorCodes.length > 0 ? ` codes=${errorCodes.join(',')}` : ''
      }`,
    );

    return errors != null
      ? { data: result.data ?? null, errors }
      : { data: result.data };
  }

  private pickHeaders(request: FastifyRequest): Record<string, string> {
    const headers: Record<string, string> = {};
    for (const name of FORWARDED_HEADER_NAMES) {
      const value = request.headers[name];
      if (typeof value === 'string' && value.length > 0) {
        headers[name] = value;
      }
    }
    return headers;
  }
}
