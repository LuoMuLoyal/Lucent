import {
  EventStatus,
  ProductEventLogName,
  ProductEventLogResult,
  ProductEventLogSurface,
  UserDevicePlatform,
} from '../../../../common/contracts/prisma.js';
import type { ProductEventLog } from '../ports/product-event.js';
// The drift guard reads the rule ids through suggestion's **barrel**
// (`buildSuggestionRules`) rather than deep-importing each rule class.
//
// It used to deep-import `suggestion/services/rules/*`. Once the rules
// moved into `domain/policies/` that became a cross-module import of another
// context's DDD internals, which the dependency rules forbid — and rightly so:
// reaching into another context's domain tree couples this module to its
// internal layout. The catalogue is the module's own statement of "which rules
// exist", so it is the correct public surface for this check.
//
// `event_check_in_trend` is intentionally absent from the allowlist (see the
// allowlist constants), hence the filter below.
import { buildSuggestionRules } from '../../../suggestion/index.js';
import { SUGGESTION_RULE_CODE_ALLOWLIST } from '../../constants/rule-code-allowlist.constants.js';
import type { ProductEventCommand as CreateProductEventDto } from '../commands/product-event.js';
import type { MetricsService } from '../../../../common/metrics/metrics.service.js';
import type {
  ResultAsync,
  DomainFailure,
} from '../../../../common/result/index.js';
import {
  ProductEventLogService,
  type ServerProductEventInput,
} from './events.js';

const USER_ID = 'user-1';

/** Folds a ResultAsync into a plain outcome so specs can assert code/value. */
async function collectResult<T>(
  result: ResultAsync<T, DomainFailure>,
): Promise<{ ok: true; value: T } | { ok: false; error: DomainFailure }> {
  return result.match(
    (value) => ({ ok: true as const, value }),
    (error) => ({ ok: false as const, error }),
  );
}

/** Unwraps a ResultAsync, failing the test when it is an Err. */
async function unwrapOk<T>(result: ResultAsync<T, DomainFailure>): Promise<T> {
  const outcome = await collectResult(result);
  if (!outcome.ok) {
    throw new Error(`Expected ok result, got ${outcome.error.code}`);
  }
  return outcome.value;
}

function event(
  overrides: Partial<CreateProductEventDto> = {},
): CreateProductEventDto {
  return {
    name: ProductEventLogName.review_opened,
    surface: ProductEventLogSurface.review,
    result: ProductEventLogResult.success,
    appVersion: '1.2.0',
    platform: UserDevicePlatform.ios,
    occurredAt: '2026-08-14T02:00:00.000Z',
    clientEventId: 'client-1',
    ...overrides,
  };
}

function serverEvent(
  overrides: Partial<ServerProductEventInput> = {},
): ServerProductEventInput {
  return {
    name: ProductEventLogName.health_event_started,
    surface: ProductEventLogSurface.review,
    result: ProductEventLogResult.success,
    ...overrides,
  };
}

function buildEvents() {
  return {
    insertBatch: vi
      .fn()
      .mockImplementation((rows: unknown[]) => Promise.resolve(rows.length)),
    aggregateByDay: vi.fn(),
    describeFailure: (failure: unknown): string => {
      if (
        typeof failure === 'object' &&
        failure !== null &&
        'sqlState' in failure &&
        typeof failure.sqlState === 'string'
      ) {
        return `prisma ${failure.sqlState}`;
      }
      if (
        typeof failure === 'object' &&
        failure !== null &&
        'code' in failure &&
        typeof failure.code === 'string'
      ) {
        return `prisma ${failure.code}`;
      }
      if (failure instanceof Error) return failure.constructor.name;
      return 'unknown error';
    },
  };
}

function buildMetrics() {
  return {
    recordProductEventEmissionFailure: vi.fn(),
  } as unknown as MetricsService;
}

describe('ProductEventLogService', () => {
  let events: ReturnType<typeof buildEvents>;
  let metrics: MetricsService;
  let service: ProductEventLogService;

  beforeEach(() => {
    events = buildEvents();
    metrics = buildMetrics();
    service = new ProductEventLogService(
      events as unknown as ProductEventLog,
      metrics,
    );
  });

  it('records a batch and returns received/recorded counts', async () => {
    events.insertBatch.mockResolvedValue(2);

    const result = await unwrapOk(
      service.recordBatch(USER_ID, [
        event(),
        event({ clientEventId: 'client-2' }),
      ]),
    );

    expect(result).toEqual({ received: 2, recorded: 2 });
  });

  it('writes only whitelisted attributes with the userId from the session', async () => {
    await unwrapOk(
      service.recordBatch(USER_ID, [
        event({
          name: ProductEventLogName.suggestion_actioned,
          surface: ProductEventLogSurface.today,
          eventStatus: EventStatus.active,
          suggestionRuleCode: 'water_behind_target',
          platform: UserDevicePlatform.android,
        }),
      ]),
    );

    expect(events.insertBatch).toHaveBeenCalledWith([
      {
        userId: USER_ID,
        clientEventId: 'client-1',
        name: ProductEventLogName.suggestion_actioned,
        surface: ProductEventLogSurface.today,
        result: ProductEventLogResult.success,
        eventStatus: EventStatus.active,
        suggestionRuleCode: 'water_behind_target',
        appVersion: '1.2.0',
        platform: UserDevicePlatform.android,
        occurredAt: new Date('2026-08-14T02:00:00.000Z'),
      },
    ]);
  });

  it('stores null for omitted optional attributes', async () => {
    await unwrapOk(service.recordBatch(USER_ID, [event()]));

    expect(events.insertBatch).toHaveBeenCalledWith([
      expect.objectContaining({
        eventStatus: null,
        suggestionRuleCode: null,
      }),
    ]);
  });

  it('is idempotent on clientEventId: retried events are skipped, not duplicated', async () => {
    events.insertBatch.mockResolvedValueOnce(1);
    events.insertBatch.mockResolvedValueOnce(0);

    const first = await unwrapOk(service.recordBatch(USER_ID, [event()]));
    const retry = await unwrapOk(service.recordBatch(USER_ID, [event()]));

    expect(first.recorded).toBe(1);
    expect(retry).toEqual({ received: 1, recorded: 0 });
    expect(events.insertBatch).toHaveBeenCalledTimes(2);
  });

  it('rejects an unknown suggestion rule code with VALIDATION_FAILED', async () => {
    const outcome = await collectResult(
      service.recordBatch(USER_ID, [
        event({ suggestionRuleCode: 'free-form-code' }),
      ]),
    );

    expect(outcome.ok).toBe(false);
    if (outcome.ok) return;
    expect(outcome.error.code).toBe('VALIDATION_FAILED');
    expect(outcome.error.kind).toBe('validation');
    expect(events.insertBatch).not.toHaveBeenCalled();
  });

  it('rejects unknown codes in any position of the batch before writing', async () => {
    const outcome = await collectResult(
      service.recordBatch(USER_ID, [
        event({ clientEventId: 'ok-1' }),
        event({
          clientEventId: 'ok-2',
          suggestionRuleCode: 'water_behind_target',
        }),
        event({ clientEventId: 'bad-3', suggestionRuleCode: 'nope' }),
      ]),
    );

    expect(outcome.ok).toBe(false);
    if (outcome.ok) return;
    expect(outcome.error.code).toBe('VALIDATION_FAILED');
    expect(events.insertBatch).not.toHaveBeenCalled();
  });

  it('rejects an occurredAt more than 24h in the future (retention evasion)', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-14T00:00:00.000Z'));
    try {
      const outcome = await collectResult(
        service.recordBatch(USER_ID, [
          event({ occurredAt: '2026-08-15T00:00:01.000Z' }),
        ]),
      );

      expect(outcome.ok).toBe(false);
      if (outcome.ok) return;
      expect(outcome.error.code).toBe('VALIDATION_FAILED');
      expect(events.insertBatch).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('accepts an occurredAt within the 24h future-skew window', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-08-14T00:00:00.000Z'));
    try {
      const result = await unwrapOk(
        service.recordBatch(USER_ID, [
          event({ occurredAt: '2026-08-14T23:59:59.000Z' }),
        ]),
      );

      expect(result.recorded).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('accepts every rule code registered in the suggestion rule set', async () => {
    const result = await unwrapOk(
      service.recordBatch(
        USER_ID,
        [...SUGGESTION_RULE_CODE_ALLOWLIST].map((ruleCode, index) =>
          event({
            clientEventId: `rule-${String(index)}`,
            suggestionRuleCode: ruleCode,
          }),
        ),
      ),
    );

    expect(result.recorded).toBe(SUGGESTION_RULE_CODE_ALLOWLIST.size);
    expect(events.insertBatch).toHaveBeenCalledTimes(1);
  });

  it('keeps the rule-code allowlist in sync with the actual rule registry', () => {
    const registeredRuleIds = buildSuggestionRules()
      .map((rule) => rule.ruleId)
      .filter((ruleId) => ruleId !== 'event_check_in_trend');

    expect([...SUGGESTION_RULE_CODE_ALLOWLIST].sort()).toEqual(
      [...registeredRuleIds].sort(),
    );
  });

  it('rethrows unknown database errors instead of mapping them', async () => {
    events.insertBatch.mockRejectedValue(new Error('connection lost'));

    await expect(
      collectResult(service.recordBatch(USER_ID, [event()])),
    ).rejects.toThrow('connection lost');
  });

  describe('recordServerEvents', () => {
    it('supplies server markers and a unique clientEventId per event', async () => {
      await unwrapOk(service.recordServerEvents(USER_ID, [serverEvent()]));

      expect(events.insertBatch).toHaveBeenCalledWith([
        expect.objectContaining({
          userId: USER_ID,
          name: ProductEventLogName.health_event_started,
          appVersion: 'server',
          platform: UserDevicePlatform.web,
          clientEventId: expect.stringMatching(/^server-[0-9a-f-]{36}$/),
          occurredAt: expect.any(Date),
        }),
      ]);
    });

    it('defaults occurredAt to now when the caller omits it', async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-08-14T06:00:00.000Z'));
      try {
        await unwrapOk(service.recordServerEvents(USER_ID, [serverEvent()]));

        const rows = events.insertBatch.mock.calls[0]![0] as {
          occurredAt: Date;
        }[];
        expect(rows[0]!.occurredAt).toEqual(
          new Date('2026-08-14T06:00:00.000Z'),
        );
      } finally {
        vi.useRealTimers();
      }
    });

    it('honors an explicit occurredAt and passes optional attributes through', async () => {
      await unwrapOk(
        service.recordServerEvents(USER_ID, [
          serverEvent({
            name: ProductEventLogName.health_event_ended,
            result: ProductEventLogResult.improved,
            eventStatus: EventStatus.ended,
            suggestionRuleCode: 'water_behind_target',
            occurredAt: new Date('2026-08-14T08:30:00.000Z'),
          }),
        ]),
      );

      const data = events.insertBatch.mock.calls[0]![0] as Record<
        string,
        unknown
      >[];
      expect(data[0]).toMatchObject({
        result: ProductEventLogResult.improved,
        eventStatus: EventStatus.ended,
        suggestionRuleCode: 'water_behind_target',
      });
      expect(data[0]!['occurredAt']).toEqual(
        new Date('2026-08-14T08:30:00.000Z'),
      );
    });

    it('rejects a non-allowlisted suggestion rule code before writing', async () => {
      const outcome = await collectResult(
        service.recordServerEvents(USER_ID, [
          serverEvent({ suggestionRuleCode: 'free-form-code' }),
        ]),
      );

      expect(outcome.ok).toBe(false);
      if (outcome.ok) return;
      expect(outcome.error.code).toBe('VALIDATION_FAILED');
      expect(events.insertBatch).not.toHaveBeenCalled();
    });

    it('honors an explicit deterministic clientEventId for retryable emitters', async () => {
      await unwrapOk(
        service.recordServerEvents(USER_ID, [
          serverEvent({
            name: ProductEventLogName.health_event_started,
            clientEventId: 'server-health-started-evt-1',
          }),
          serverEvent({ name: ProductEventLogName.health_event_ended }),
        ]),
      );

      const data = events.insertBatch.mock.calls[0]![0] as {
        clientEventId: string;
      }[];
      expect(data[0]!.clientEventId).toBe('server-health-started-evt-1');
      // Omitted ids keep the fresh per-emission uuid default.
      expect(data[1]!.clientEventId).toMatch(/^server-[0-9a-f-]{36}$/);
    });

    it('defaults to a fresh per-emission uuid so per-occurrence events never collide', async () => {
      await unwrapOk(service.recordServerEvents(USER_ID, [serverEvent()]));
      await unwrapOk(service.recordServerEvents(USER_ID, [serverEvent()]));

      const calls = events.insertBatch.mock.calls as unknown as [
        { clientEventId: string }[],
      ][];
      const first = calls[0]![0]![0]!.clientEventId;
      const second = calls[1]![0]![0]!.clientEventId;
      expect(first).not.toBe(second);
    });
  });

  describe('emitServerEvent', () => {
    it('records the event after a successful write', async () => {
      await service.emitServerEvent(USER_ID, serverEvent());

      expect(events.insertBatch).toHaveBeenCalledTimes(1);
      expect(metrics.recordProductEventEmissionFailure).not.toHaveBeenCalled();
    });

    it('never throws on a failed write, logs only a fixed identifier and bumps the metric', async () => {
      const loggerSpy = vi
        .spyOn(service['logger'], 'error')
        .mockImplementation(() => undefined);
      events.insertBatch.mockRejectedValue(new Error('db down'));

      await expect(
        service.emitServerEvent(USER_ID, serverEvent()),
      ).resolves.toBeUndefined();

      // Raw driver message is whitelisted out — the log carries the fixed
      // event name + error class only, never message internals.
      expect(loggerSpy).toHaveBeenCalledWith(
        'Product event emission failed (health_event_started): Error',
      );
      expect(loggerSpy).not.toHaveBeenCalledWith(
        expect.stringContaining('db down'),
      );
      expect(loggerSpy).toHaveBeenCalledWith(
        expect.not.stringContaining(USER_ID),
      );
      expect(metrics.recordProductEventEmissionFailure).toHaveBeenCalledWith(
        ProductEventLogName.health_event_started,
      );
      loggerSpy.mockRestore();
    });

    it('logs the stable SQLSTATE for known database errors', async () => {
      const loggerSpy = vi
        .spyOn(service['logger'], 'error')
        .mockImplementation(() => undefined);
      const dbError = Object.assign(new Error('unique'), {
        sqlState: '23505',
      });
      events.insertBatch.mockRejectedValue(dbError);

      await expect(
        service.emitServerEvent(USER_ID, serverEvent()),
      ).resolves.toBeUndefined();

      expect(loggerSpy).toHaveBeenCalledWith(
        'Product event emission failed (health_event_started): prisma 23505',
      );
      loggerSpy.mockRestore();
    });

    it('does not fail the caller when the emission write is rejected', async () => {
      events.insertBatch.mockRejectedValue(new Error('db down'));

      await expect(
        service.emitServerEvent(USER_ID, serverEvent()),
      ).resolves.toBeUndefined();
    });
  });
});
