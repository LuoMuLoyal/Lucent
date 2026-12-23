/**
 * GraphQL over WebSocket gateway (`graphql-transport-ws`) on `/api/v1/graphql`.
 *
 * Subscription connections authenticate with the same JWT as REST: the token
 * comes from `connectionParams.authorization` / `headers.authorization` (or a
 * browser session cookie passed in `connectionParams.cookie`). The verified
 * `sub` becomes `context.userId`, and subscriptions filter events by it.
 */
import type { IncomingMessage } from 'node:http';
import type { Duplex } from 'node:stream';

import {
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpAdapterHost } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { WebSocketServer } from 'ws';
import { useServer } from 'graphql-ws/use/ws';

import type { FastifyInstance } from 'fastify';
import {
  GraphqlSchemaPort,
  type GraphqlContext,
} from '../../application/ports/schema.js';

interface JwtConfigShape {
  accessSecret: string;
  issuer: string;
  audience: string;
}

const GRAPHQL_WS_PATH = '/api/v1/graphql';

function headerValue(
  headers: Record<string, unknown>,
  name: string,
): string | undefined {
  const value = headers[name] ?? headers[name.toLowerCase()];
  return typeof value === 'string' ? value : undefined;
}

@Injectable()
export class GraphqlWsGateway
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(GraphqlWsGateway.name);
  private wsServer: WebSocketServer | null = null;
  private dispose: { dispose(): Promise<void> | void } | null = null;
  private upgradeHandler: ((...args: unknown[]) => void) | null = null;

  constructor(
    private readonly adapterHost: HttpAdapterHost,
    private readonly schemaService: GraphqlSchemaPort,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
  ) {}

  onApplicationBootstrap(): void {
    const fastify = this.adapterHost.httpAdapter.getInstance<FastifyInstance>();
    const wsServer = new WebSocketServer({ noServer: true });
    this.wsServer = wsServer;
    this.dispose = useServer(
      {
        schema: () => this.schemaService.schema,
        context: async (ctx) => this.buildContext(ctx.connectionParams),
      },
      wsServer,
    );

    const handler = (
      request: IncomingMessage,
      socket: Duplex,
      head: Buffer,
    ) => {
      const pathName = request.url?.split('?')[0];
      if (pathName !== GRAPHQL_WS_PATH) return;
      wsServer.handleUpgrade(request, socket, head, (websocket) => {
        wsServer.emit('connection', websocket, request);
      });
    };
    this.upgradeHandler = handler as (...args: unknown[]) => void;
    fastify.server.on('upgrade', handler);
  }

  async onModuleDestroy(): Promise<void> {
    const fastify = this.adapterHost.httpAdapter.getInstance<FastifyInstance>();
    if (this.upgradeHandler != null) {
      fastify.server.off(
        'upgrade',
        this.upgradeHandler as unknown as (
          request: IncomingMessage,
          socket: Duplex,
          head: Buffer,
        ) => void,
      );
    }
    if (this.dispose != null) {
      await this.dispose.dispose();
      this.dispose = null;
    }
    this.wsServer?.close();
    this.wsServer = null;
  }

  private async buildContext(rawParams: unknown): Promise<GraphqlContext> {
    const params =
      rawParams != null && typeof rawParams === 'object'
        ? (rawParams as Record<string, unknown>)
        : {};
    const nestedHeaders =
      params['headers'] != null && typeof params['headers'] === 'object'
        ? (params['headers'] as Record<string, unknown>)
        : {};
    const headers: Record<string, string> = {};
    const authorization =
      headerValue(params, 'authorization') ??
      headerValue(nestedHeaders, 'authorization') ??
      (typeof params['token'] === 'string'
        ? `Bearer ${params['token']}`
        : undefined);
    const cookie =
      headerValue(params, 'cookie') ?? headerValue(nestedHeaders, 'cookie');
    if (authorization != null) headers['authorization'] = authorization;
    if (cookie != null) headers['cookie'] = cookie;

    const token = this.extractToken(authorization, cookie);
    if (token == null) return { headers, userId: null };

    try {
      const jwtConfig = this.configService.getOrThrow<JwtConfigShape>('jwt');
      const payload = await this.jwtService.verifyAsync<{
        sub?: unknown;
        status?: unknown;
      }>(token, {
        secret: jwtConfig.accessSecret,
        issuer: jwtConfig.issuer,
        audience: jwtConfig.audience,
        algorithms: ['HS512'],
      });
      if (typeof payload.sub !== 'string' || payload.status !== 'active') {
        return { headers, userId: null };
      }
      return { headers, userId: payload.sub };
    } catch (error) {
      this.logger.warn(
        `GraphQL WebSocket rejected token: ${error instanceof Error ? error.message : String(error)}`,
      );
      return { headers, userId: null };
    }
  }

  private extractToken(
    authorization: string | undefined,
    cookie: string | undefined,
  ): string | null {
    if (authorization?.startsWith('Bearer ')) {
      return authorization.slice('Bearer '.length).trim() || null;
    }
    if (cookie != null) {
      for (const part of cookie.split(';')) {
        const [name, ...rest] = part.trim().split('=');
        if (name === 'lucent_session' && rest.length > 0) {
          return rest.join('=') || null;
        }
      }
    }
    return null;
  }
}
