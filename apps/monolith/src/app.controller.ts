import { Controller, Get, HttpStatus, Res } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import type { HealthCheckResult } from '@nestjs/terminus';
import type { FastifyReply } from 'fastify';
import { Public } from './modules/auth/index.js';
import { registerResponseSchema } from './common/api/response-schema.registry.js';
import { healthCheckResultSchema } from './app.dto.js';
import { AppService } from './app.service.js';

const HEALTH_COMPONENT = 'HealthResponse';

/**
 * 探针端点必须豁免限流。
 *
 * 健康/就绪/深度探针是**机器驱动的高频流量**，且同一个 IP（编排器、负载均衡、
 * 监控抓取）在默认 `ttl=60s / limit=100` 下极易把桶打满。一旦探针收到 429，
 * 编排器会判定实例不就绪并摘除或重启——即限流把自己的服务判死。
 *
 * 2026-11-28 压测中实测 `429 GET /api/v1/health` 达 27,806 次，而业务接口未受影响，
 * 正是这一遗漏的直接后果。类级 `@SkipThrottle()` 覆盖 `live` / `ready` / `deep` 三个端点。
 */
@ApiTags('Health')
@Public()
@SkipThrottle()
@Controller({
  path: 'health',
  version: '1',
})
export class AppController {
  constructor(private readonly appService: AppService) {}

  @Get('live')
  @ApiOperation({
    operationId: 'getLiveHealth',
    summary: 'Liveness probe for process health',
  })
  @ApiResponse({
    status: 200,
    description: 'Process is alive; downstream dependencies are not checked.',
  })
  getLiveHealth() {
    return this.appService.getLiveHealth();
  }

  @Get('ready')
  @ApiOperation({
    operationId: 'getReadyHealth',
    summary: 'Readiness probe for critical runtime dependencies',
  })
  @ApiResponse({
    status: 200,
    description: 'All critical dependencies (database, cache) are up.',
  })
  @ApiResponse({
    status: 503,
    description: 'At least one critical dependency is unavailable.',
  })
  async getReadyHealth(@Res({ passthrough: true }) reply: FastifyReply) {
    const result = await this.appService.getReadyHealth();
    reply.status(this.replyStatusFor(result));
    return result;
  }

  @Get('deep')
  @ApiOperation({
    operationId: 'getDeepHealth',
    summary: 'Detailed health probe with per-component diagnostics',
  })
  @ApiResponse({
    status: 200,
    description: 'All probed dependencies are up, with detailed diagnostics.',
  })
  @ApiResponse({
    status: 503,
    description: 'At least one probed dependency is unavailable.',
  })
  async getDeepHealth(@Res({ passthrough: true }) reply: FastifyReply) {
    const result = await this.appService.getDeepHealth();
    reply.status(this.replyStatusFor(result));
    return result;
  }

  private replyStatusFor(result: HealthCheckResult): HttpStatus {
    return this.appService.isHealthy(result)
      ? HttpStatus.OK
      : HttpStatus.SERVICE_UNAVAILABLE;
  }
}

registerResponseSchema({
  path: '/api/v1/health/live',
  method: 'get',
  componentName: HEALTH_COMPONENT,
  schema: healthCheckResultSchema,
  description: 'Liveness probe: native terminus health-check result.',
});

registerResponseSchema({
  path: '/api/v1/health/ready',
  method: 'get',
  componentName: HEALTH_COMPONENT,
  schema: healthCheckResultSchema,
  description:
    'Readiness probe for critical dependencies: native terminus health-check result.',
  errorStatuses: [503],
});

registerResponseSchema({
  path: '/api/v1/health/deep',
  method: 'get',
  componentName: HEALTH_COMPONENT,
  schema: healthCheckResultSchema,
  description:
    'Detailed probe with diagnostics: native terminus health-check result.',
  errorStatuses: [503],
});
