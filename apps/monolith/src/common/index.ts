export {
  buildProblemDetails,
  problemTypeForCode,
  titleForStatus,
} from './api/problem-details.js';
export type {
  BuildProblemDetailsInput,
  ProblemDetails,
} from './api/problem-details.js';
export {
  ProblemDetailsDto,
  SseProblemDetailsDto,
} from './api/problem-details.dto.js';
export { ProblemCatalog } from './api/problem-catalog.js';
export type {
  ProblemCatalogOptions,
  ProblemCode,
} from './api/problem-catalog.js';
export { registerResponseSchema } from './api/response-schema.registry.js';
export { resolveHttpsHeaderPolicy } from './api/security-headers.js';
export type { HttpsOnlyHeaderPolicy } from './api/security-headers.js';
export type { ResponseSchemaRegistration } from './api/response-schema.registry.js';
export { SseProblemDetailsMapper } from './api/sse/sse-problem-details.js';
export type { SseProblemDetailsOptions } from './api/sse/sse-problem-details.js';
export type {
  SseErrorStatus,
  SseProblemDetails,
} from './api/problem-details.js';
export {
  parseWaterMetric,
  summarizeWaterMetrics,
  toObservedWaterMetric,
  WATER_TARGET_ML_PER_COUNT,
} from './helpers/metrics/water-metric.js';
export { parseUnit, UnitConverter } from './helpers/metrics/health-units.js';
export type {
  BloodGlucoseUnit,
  DecimalInput,
  EnergyUnit,
  LengthUnit,
  MassUnit,
  SpeedUnit,
  TemperatureUnit,
  Unit,
  VolumeUnit,
} from './helpers/metrics/health-units.js';
export type {
  ParsedWaterMetric,
  WaterMetricInput,
  WaterMetricState,
  WaterMetricSummary,
} from './helpers/metrics/water-metric.js';
export type {
  ObservedMetric,
  ObservedMetricCoverage,
  ObservedMetricSource,
  ObservedMetricState,
} from './types/observed-metric.types.js';
export type { PromptCopy } from './helpers/format/localized-copy.js';
export { BaseAsyncQueueService } from './queue/base-async-queue.service.js';
export { ObjectStorageRuntime } from './storage/object-storage.runtime.js';
export type {
  ObjectStorageConfig,
  SignedGetUrlInput,
  SignedPutUrlInput,
  UploadBufferInput,
  SignedUrlAudience,
  StorageProvider,
} from './storage/object-storage.runtime.js';
export { TencentCosStorageRuntime } from './storage/tencent-cos.runtime.js';
export { S3StorageRuntime } from './storage/s3.runtime.js';
export { AliyunOssStorageRuntime } from './storage/aliyun-oss.runtime.js';
export { LlmCommonModule } from './llm/llm-common.module.js';
export { SlowRequestInterceptor } from './interceptors/slow-request.interceptor.js';
export { RuntimeThrottlerGuard } from './throttler/runtime-throttler.guard.js';
export { SseConnectionRegistry } from './api/sse/sse-connection-registry.service.js';
export { SseModule } from './api/sse/sse.module.js';
export { StorageModule } from './storage/storage.module.js';
export {
  createDatePartitionedObjectKey,
  createFlatObjectKey,
  encodeObjectKey,
  buildPublicUrl,
} from './storage/object-key.utils.js';
export { RedisModule } from './redis/redis.module.js';
export { RedisService } from './redis/redis.service.js';
export { buildSearchText } from './helpers/format/search-text.utils.js';
export {
  buildUserPrompt,
  resolveLocale,
} from './helpers/format/localized-copy.js';
export { clampPage, clampPageSize } from './helpers/infra/pagination.utils.js';
export { endSse, openSse, prepareSse, writeSseEvent } from './api/sse/sse.js';
export type { SsePrepareResult } from './api/sse/sse.js';
export { fromPrismaResult } from './helpers/prisma/prisma-result.utils.js';
export {
  extractAuthRequestContext,
  getRequestClientIp,
} from './helpers/infra/client-ip.js';
export { extractErrorInfo } from './helpers/errors/error-info.utils.js';
export { nonDeleted } from './helpers/prisma/prisma.utils.js';
export {
  normalizeNullableNumber,
  roundNumber,
} from './helpers/format/number.utils.js';
export {
  nowIsoString,
  formatDateOnly,
  formatDateOnlyInTimezone,
  DEFAULT_USER_TIMEZONE,
  parseDateOnly,
  now,
  calculateExpiresIn,
  formatDateTime,
  toEmailVerified,
  calculateAge,
} from './helpers/format/date-time.utils.js';
export { safeCompare } from './helpers/infra/crypto.utils.js';
export {
  decodeSecretBoxKey,
  openSecret,
  sealSecret,
  SECRET_BOX_KEY_BYTES,
} from './helpers/infra/secret-box.js';
export type { SealedSecret } from './helpers/infra/secret-box.js';
export { makeShortHash } from './helpers/infra/hash.utils.js';
export { shuffleArray, chunkArray } from './helpers/infra/array.utils.js';
export {
  toNullableInputJsonValue,
  toInputJsonValue,
  safeParseLlmJson,
} from './helpers/format/json.utils.js';
export {
  truncate,
  generatePrefixedId,
  normalizeEmail,
  normalizeNullableText,
  commonCharacterCount,
} from './helpers/format/string.utils.js';
export { enqueueOrFallback } from './helpers/infra/queue-helpers.js';
export {
  parseRedisUrl,
  type RedisConnectionOptions,
} from './helpers/infra/redis-url.js';
export {
  withRetry,
  fetchWithRetry,
  HttpStatusError,
} from './helpers/infra/retry.utils.js';
export { AppInfoHealthIndicator } from './health/app-info.indicator.js';
export { CacheHealthIndicator } from './health/cache.indicator.js';
export { DatabaseHealthIndicator } from './health/database.indicator.js';
export { DomainEventsModule } from './events/domain-events.module.js';
// `DomainEventOutboxService` is deliberately **not** re-exported: `publish()`
// on `DomainEventPublisher` is the only way to produce an event (ADR-0025), and
// exporting the outbox let a producer append without going through it. The
// module still injects the outbox internally — only the public barrel hides it.
export {
  AggregateDeliveryError,
  DeliveryFailureError,
  DomainEventFanOutService,
  EventConsumerRegistry,
} from './events/domain-events-fanout.service.js';
export type {
  DomainEventJobData,
  FanOutOutcome,
  InlineEventConsumer,
} from './events/domain-events-fanout.service.js';
export {
  EVENT_SUBSCRIPTIONS,
  subscriptionsFor,
} from './events/subscriptions.js';
export type { EventSubscription } from './events/subscriptions.js';
export { DomainEventPublisher } from './events/domain-event-publisher.service.js';
export { GraphqlEvents } from './events/graphql.service.js';
export type {
  NotificationCreatedEvent,
  ReminderDeliveryUpdatedEvent,
} from './events/graphql.service.js';
export { PrismaTransactionRunner } from './events/prisma-transaction.runner.js';
export { EVENT_ORIGINS, eventOriginFor } from './events/event-origins.js';
export type { EventOrigin } from './events/event-origins.js';
export {
  EVENT_JOB_NAMES,
  MEDICINE_RISK_REFRESH_JOB,
  REPORT_CACHE_INVALIDATION_JOB,
  SUGGESTION_EVENT_TRIGGER_JOB,
  TODAY_ANALYSIS_EVENT_JOB,
} from './events/jobs.js';
