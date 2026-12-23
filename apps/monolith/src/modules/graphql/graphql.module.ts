import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';

import { GraphqlGatewayController } from './adapters/http/gateway.controller.js';
import { GraphqlWsGateway } from './adapters/http/ws-gateway.service.js';
import { GraphqlSchemaPort } from './application/ports/schema.js';
import { GraphqlRestFetcher } from './infrastructure/rest-fetcher.js';
import { GraphqlSchemaService } from './infrastructure/schema.service.js';

@Module({
  imports: [JwtModule.register({})],
  controllers: [GraphqlGatewayController],
  providers: [
    GraphqlRestFetcher,
    GraphqlSchemaService,
    { provide: GraphqlSchemaPort, useExisting: GraphqlSchemaService },
    GraphqlWsGateway,
  ],
})
export class GraphqlModule {}
