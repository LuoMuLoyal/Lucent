import { classifyProviderFailure } from './provider-failure.js';

describe('classifyProviderFailure', () => {
  it('treats a rate limit as a retryable dependency outage', () => {
    const result = classifyProviderFailure({ status: 429 });
    expect(result).toMatchObject({
      code: 'DEPENDENCY_UNAVAILABLE',
      retryable: true,
    });
  });

  it.each([500, 502, 503])(
    'maps HTTP %i to a retryable bad gateway',
    (status) => {
      expect(classifyProviderFailure({ status })).toMatchObject({
        code: 'DEPENDENCY_BAD_GATEWAY',
        retryable: true,
      });
    },
  );

  it('maps a timeout to DEPENDENCY_TIMEOUT', () => {
    expect(classifyProviderFailure({ status: 504 })).toMatchObject({
      code: 'DEPENDENCY_TIMEOUT',
      retryable: true,
    });
  });

  it.each([400, 404, 422])(
    'marks HTTP %i as a non-retryable model rejection',
    (status) => {
      // A retired model id will fail identically on every replay, so the
      // client must not be told to simply try again.
      expect(classifyProviderFailure({ status })).toMatchObject({
        code: 'DEPENDENCY_UNAVAILABLE',
        retryable: false,
      });
    },
  );

  it.each([401, 403])(
    'reports HTTP %i as a credentials/quota problem and stays retryable',
    (status) => {
      expect(classifyProviderFailure({ status })).toMatchObject({
        code: 'DEPENDENCY_UNAVAILABLE',
        retryable: true,
      });
    },
  );

  it('reads the status off the nested response shape clients throw', () => {
    expect(
      classifyProviderFailure({ response: { status: 429 } }),
    ).toMatchObject({
      code: 'DEPENDENCY_UNAVAILABLE',
      retryable: true,
    });
    expect(classifyProviderFailure({ statusCode: 503 })).toMatchObject({
      code: 'DEPENDENCY_BAD_GATEWAY',
    });
  });

  it.each([null, undefined, 'boom', 42, {}, new Error('programmer error')])(
    'returns null for a non-provider error (%s)',
    (error) => {
      // Unrelated exceptions must keep propagating to the generic handler
      // rather than being relabelled as a model outage.
      expect(classifyProviderFailure(error)).toBeNull();
    },
  );
});

describe('classifyProviderFailure (user-configured model)', () => {
  it('maps rejected credentials to MODEL_AUTH_REJECTED, not an operator credential problem', () => {
    const failure = classifyProviderFailure({
      providerSource: 'user',
      upstreamStatus: 401,
      message: 'Unauthorized',
    });
    expect(failure).toMatchObject({
      code: 'MODEL_AUTH_REJECTED',
      kind: 'authorization',
      retryable: false,
    });
  });

  it('distinguishes rate limits, timeouts, context overflow, reasoning and image rejections', () => {
    expect(
      classifyProviderFailure({
        providerSource: 'user',
        upstreamStatus: 429,
        message: 'Too many requests',
      }),
    ).toMatchObject({ code: 'MODEL_RATE_LIMITED', retryable: true });
    expect(
      classifyProviderFailure({
        providerSource: 'user',
        message: 'request timed out',
      }),
    ).toMatchObject({ code: 'MODEL_UPSTREAM_TIMEOUT', retryable: true });
    expect(
      classifyProviderFailure({
        providerSource: 'user',
        upstreamStatus: 400,
        message: 'maximum context length exceeded',
      }),
    ).toMatchObject({ code: 'MODEL_CONTEXT_EXCEEDED', retryable: false });
    expect(
      classifyProviderFailure({
        providerSource: 'user',
        upstreamStatus: 400,
        message: 'unsupported parameter reasoning_effort',
      }),
    ).toMatchObject({ code: 'MODEL_REASONING_UNSUPPORTED', retryable: false });
    expect(
      classifyProviderFailure({
        providerSource: 'user',
        upstreamStatus: 400,
        message: 'image input is not supported by this model',
      }),
    ).toMatchObject({ code: 'MODEL_INPUT_UNSUPPORTED', retryable: false });
    expect(
      classifyProviderFailure({
        providerSource: 'user',
        upstreamStatus: 400,
        message: 'model does not exist',
      }),
    ).toMatchObject({ code: 'MODEL_REQUEST_REJECTED', retryable: false });
  });
});
