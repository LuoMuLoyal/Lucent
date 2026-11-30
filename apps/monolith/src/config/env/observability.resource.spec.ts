import { describe, expect, it } from 'vitest';
import {
  collectResourceAttributes,
  DEFAULT_SERVICE_NAME,
  DEPLOYMENT_ENVIRONMENT_ATTRIBUTE,
  deploymentEnvironmentFromEnv,
  parseResourceAttributes,
  serviceNameFromEnv,
} from './observability.resource.js';

/** Builds a `ProcessEnv`-shaped object without touching the real `process.env`. */
function env(values: Record<string, string | undefined>): NodeJS.ProcessEnv {
  return values as NodeJS.ProcessEnv;
}

describe('serviceNameFromEnv', () => {
  it('falls back to the default when unset', () => {
    expect(serviceNameFromEnv(env({}))).toBe(DEFAULT_SERVICE_NAME);
  });

  it('uses OTEL_SERVICE_NAME when set', () => {
    expect(serviceNameFromEnv(env({ OTEL_SERVICE_NAME: 'custom' }))).toBe(
      'custom',
    );
  });

  it('treats a blank value as unset instead of producing an empty service name', () => {
    // `OTEL_SERVICE_NAME=` is a very common shell/compose accident; an empty
    // service name is worse than the default because nothing in the platform
    // can group it and there is no error.
    expect(serviceNameFromEnv(env({ OTEL_SERVICE_NAME: '   ' }))).toBe(
      DEFAULT_SERVICE_NAME,
    );
  });
});

describe('parseResourceAttributes', () => {
  it('parses the standard k=v,k=v form', () => {
    const parsed = parseResourceAttributes('a=1,b=two');
    expect(parsed.get('a')).toBe('1');
    expect(parsed.get('b')).toBe('two');
  });

  it('ignores empty segments and segments without a separator', () => {
    const parsed = parseResourceAttributes('a=1,,noequals,=,b=2');
    expect([...parsed.keys()]).toStrictEqual(['a', 'b']);
  });

  it('keeps everything after the first separator in the value', () => {
    // URLs and base64 values contain `=`, which must not be treated as a second
    // separator.
    expect(parseResourceAttributes('u=http://x:1/a?b=c').get('u')).toBe(
      'http://x:1/a?b=c',
    );
  });

  it('returns an empty map for missing or blank input', () => {
    expect(parseResourceAttributes(undefined).size).toBe(0);
    expect(parseResourceAttributes('   ').size).toBe(0);
  });
});

describe('deploymentEnvironmentFromEnv', () => {
  it('prefers the attribute over NODE_ENV', () => {
    expect(
      deploymentEnvironmentFromEnv(
        env({
          OTEL_RESOURCE_ATTRIBUTES: `${DEPLOYMENT_ENVIRONMENT_ATTRIBUTE}=staging`,
          NODE_ENV: 'production',
        }),
      ),
    ).toBe('staging');
  });

  it('falls back to NODE_ENV', () => {
    expect(deploymentEnvironmentFromEnv(env({ NODE_ENV: 'production' }))).toBe(
      'production',
    );
  });

  it('falls back to development when neither is set', () => {
    expect(deploymentEnvironmentFromEnv(env({}))).toBe('development');
  });
});

describe('collectResourceAttributes', () => {
  it('always carries the semantic-convention keys', () => {
    const attributes = collectResourceAttributes(env({}));
    expect(attributes['service.name']).toBe(DEFAULT_SERVICE_NAME);
    expect(attributes[DEPLOYMENT_ENVIRONMENT_ATTRIBUTE]).toBe('development');
  });

  it('keeps operator-supplied attributes and lets the resolved keys win', () => {
    const attributes = collectResourceAttributes(
      env({
        OTEL_RESOURCE_ATTRIBUTES: `service.version=abc123,${DEPLOYMENT_ENVIRONMENT_ATTRIBUTE}=production`,
        OTEL_SERVICE_NAME: 'lucent-monolith',
      }),
    );
    expect(attributes['service.version']).toBe('abc123');
    expect(attributes[DEPLOYMENT_ENVIRONMENT_ATTRIBUTE]).toBe('production');
    expect(attributes['service.name']).toBe('lucent-monolith');
  });
});
