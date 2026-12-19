import { EnvKey } from './env-keys.enum.js';
import {
  NodeEnvironment,
  validateEnvironment,
} from './environment.validation.js';

describe('validateEnvironment', () => {
  const localDatabaseUrl =
    'postgresql://postgres:postgres@127.0.0.1:15432/lucent?schema=public';
  const prodDatabaseUrl =
    'postgresql://lucent:lucent_dev@postgres:5432/lucent?schema=public';
  const redisUrl = 'redis://redis:6379';
  const localJwtAccessSecret = 'local-access-secret-min-32-characters-long';
  const localJwtRefreshSecret = 'local-refresh-secret-min-32-characters-long';
  const prodJwtAccessSecret = 'prod-access-secret-min-32-characters-long';

  const baseValidEnv = {
    [EnvKey.NODE_ENV]: NodeEnvironment.Development,
    [EnvKey.JWT_ACCESS_SECRET]: localJwtAccessSecret,
    [EnvKey.JWT_REFRESH_SECRET]: localJwtRefreshSecret,
  };

  it('keeps explicit local config values outside production', () => {
    const config = validateEnvironment({
      ...baseValidEnv,
      [EnvKey.DATABASE_URL]: localDatabaseUrl,
    });

    expect(config[EnvKey.DATABASE_URL]).toBe(localDatabaseUrl);
    expect(config[EnvKey.JWT_ACCESS_SECRET]).toBe(localJwtAccessSecret);
  });

  it('requires infrastructure secrets in production', () => {
    expect(() =>
      validateEnvironment({
        [EnvKey.NODE_ENV]: NodeEnvironment.Production,
        [EnvKey.DATABASE_URL]: prodDatabaseUrl,
        [EnvKey.REDIS_URL]: redisUrl,
        [EnvKey.JWT_ACCESS_SECRET]: prodJwtAccessSecret,
      }),
    ).toThrow('JWT_REFRESH_SECRET');
  });

  it('defaults the admin console mount to enabled', () => {
    const config = validateEnvironment({
      ...baseValidEnv,
      [EnvKey.DATABASE_URL]: localDatabaseUrl,
    });

    expect(config[EnvKey.ADMIN_CONSOLE_ENABLED]).toBe('true');
  });

  it('accepts complete AI role configurations', () => {
    const config = validateEnvironment({
      ...baseValidEnv,
      [EnvKey.AI_PROVIDER]: 'openai-compatible',
      [EnvKey.AI_ANALYSIS_API_KEY]: 'analysis-key',
      [EnvKey.AI_ANALYSIS_BASE_URL]: 'https://analysis.example.com/v1',
      [EnvKey.AI_ANALYSIS_MODEL]: 'analysis-model',
      [EnvKey.AI_VISION_API_KEY]: 'vision-key',
      [EnvKey.AI_VISION_BASE_URL]: 'https://vision.example.com/v1',
      [EnvKey.AI_VISION_MODEL]: 'vision-model',
      [EnvKey.AI_LANGUAGE_API_KEY]: 'language-key',
      [EnvKey.AI_LANGUAGE_BASE_URL]: 'https://language.example.com/v1',
      [EnvKey.AI_LANGUAGE_MODEL]: 'language-model',
      [EnvKey.AI_CHAT_API_KEY]: 'chat-key',
      [EnvKey.AI_CHAT_BASE_URL]: 'https://chat.example.com/v1',
      [EnvKey.AI_CHAT_MODEL]: 'chat-model',
      [EnvKey.AI_CHAT_COMPRESSION_API_KEY]: 'compression-key',
      [EnvKey.AI_CHAT_COMPRESSION_BASE_URL]:
        'https://compression.example.com/v1',
      [EnvKey.AI_CHAT_COMPRESSION_MODEL]: 'compression-model',
      [EnvKey.AI_EMBEDDING_API_KEY]: 'embedding-key',
      [EnvKey.AI_EMBEDDING_BASE_URL]: 'https://embedding.example.com/v1',
      [EnvKey.AI_EMBEDDING_MODEL]: 'embedding-model',
    });

    expect(config[EnvKey.AI_PROVIDER]).toBe('openai-compatible');
    expect(config[EnvKey.AI_ANALYSIS_MODEL]).toBe('analysis-model');
    expect(config[EnvKey.AI_EMBEDDING_MODEL]).toBe('embedding-model');
  });

  it('rejects incomplete AI role configurations', () => {
    expect(() =>
      validateEnvironment({
        ...baseValidEnv,
        [EnvKey.AI_PROVIDER]: 'openai-compatible',
        [EnvKey.AI_CHAT_API_KEY]: 'chat-key',
        [EnvKey.AI_CHAT_MODEL]: 'chat-model',
      }),
    ).toThrow('Incomplete AI chat configuration');
  });

  it('requires AI_PROVIDER when any AI role is configured', () => {
    expect(() =>
      validateEnvironment({
        ...baseValidEnv,
        [EnvKey.AI_ANALYSIS_API_KEY]: 'analysis-key',
        [EnvKey.AI_ANALYSIS_BASE_URL]: 'https://analysis.example.com/v1',
        [EnvKey.AI_ANALYSIS_MODEL]: 'analysis-model',
      }),
    ).toThrow('AI_PROVIDER is required');
  });

  it('allows COS region alone without treating COS as configured', () => {
    // TENCENT_COS_REGION has been migrated to YAML; it is no longer in
    // the env schema, so passing it should be silently ignored.
    expect(() =>
      validateEnvironment({
        ...baseValidEnv,
      }),
    ).not.toThrow();
  });

  it('ignores leftover COS keys unless STORAGE_PROVIDER=tencent-cos', () => {
    expect(() =>
      validateEnvironment({
        ...baseValidEnv,
        [EnvKey.STORAGE_PROVIDER]: 's3',
        [EnvKey.TENCENT_COS_BUCKET]: 'lucent-dev',
      }),
    ).not.toThrow();

    expect(() =>
      validateEnvironment({
        ...baseValidEnv,
        [EnvKey.STORAGE_PROVIDER]: 'tencent-cos',
        [EnvKey.TENCENT_COS_BUCKET]: 'lucent-dev',
      }),
    ).toThrow('STORAGE_PROVIDER=tencent-cos but missing');
  });

  it('allows JPush to remain disabled when both credentials are absent', () => {
    expect(() =>
      validateEnvironment({
        ...baseValidEnv,
      }),
    ).not.toThrow();
  });

  it('rejects incomplete JPush credentials when PUSH_PROVIDER is jpush', () => {
    expect(() =>
      validateEnvironment({
        ...baseValidEnv,
        [EnvKey.PUSH_PROVIDER]: 'jpush',
        [EnvKey.JPUSH_APP_KEY]: 'appkey-1',
      }),
    ).toThrow(`PUSH_PROVIDER=jpush (or legacy JPUSH_ENABLED) but missing`);

    expect(() =>
      validateEnvironment({
        ...baseValidEnv,
        [EnvKey.PUSH_PROVIDER]: 'jpush',
        [EnvKey.JPUSH_MASTER_SECRET]: 'secret-1',
      }),
    ).toThrow(`PUSH_PROVIDER=jpush (or legacy JPUSH_ENABLED) but missing`);
  });

  it('still rejects incomplete credentials for legacy JPUSH_ENABLED', () => {
    expect(() =>
      validateEnvironment({
        ...baseValidEnv,
        [EnvKey.JPUSH_ENABLED]: 'true',
        [EnvKey.JPUSH_APP_KEY]: 'appkey-1',
      }),
    ).toThrow(`PUSH_PROVIDER=jpush (or legacy JPUSH_ENABLED) but missing`);
  });

  it('defaults LightRAG to disabled with its sidecar address pre-wired', () => {
    const config = validateEnvironment({ ...baseValidEnv });

    expect(config[EnvKey.LIGHTRAG_ENABLED]).toBe('false');
    expect(config[EnvKey.LIGHTRAG_BASE_URL]).toBe('http://lightrag:9621');
    expect(config[EnvKey.LIGHTRAG_TIMEOUT_MS]).toBe(8000);
    expect(config[EnvKey.LIGHTRAG_WORKSPACE_LEAFLET]).toBe('leaflet');
    expect(config[EnvKey.LIGHTRAG_WORKSPACE_QA]).toBe('qa');
  });

  it('requires a LightRAG API key only when the sidecar is enabled', () => {
    expect(() =>
      validateEnvironment({
        ...baseValidEnv,
        [EnvKey.LIGHTRAG_ENABLED]: 'true',
      }),
    ).toThrow(`LIGHTRAG_ENABLED is true but ${EnvKey.LIGHTRAG_API_KEY}`);

    expect(() =>
      validateEnvironment({
        ...baseValidEnv,
        [EnvKey.LIGHTRAG_ENABLED]: 'true',
        [EnvKey.LIGHTRAG_API_KEY]: 'sidecar-handshake-key',
      }),
    ).not.toThrow();
  });

  it('defaults Amap live weather to disabled with a bounded timeout', () => {
    const config = validateEnvironment({ ...baseValidEnv });

    expect(config[EnvKey.AMAP_WEATHER_ENABLED]).toBe('false');
    expect(config[EnvKey.AMAP_WEATHER_TIMEOUT_MS]).toBe(4000);
  });

  it('requires an Amap weather key only when live weather is enabled', () => {
    expect(() =>
      validateEnvironment({
        ...baseValidEnv,
        [EnvKey.AMAP_WEATHER_ENABLED]: 'true',
      }),
    ).toThrow(`AMAP_WEATHER_ENABLED is true but ${EnvKey.AMAP_WEATHER_KEY}`);

    expect(() =>
      validateEnvironment({
        ...baseValidEnv,
        [EnvKey.AMAP_WEATHER_ENABLED]: 'true',
        [EnvKey.AMAP_WEATHER_KEY]: 'amap-web-key',
      }),
    ).not.toThrow();
  });

  it('tolerates leftover Amap weather keys while live weather stays disabled', () => {
    expect(() =>
      validateEnvironment({
        ...baseValidEnv,
        [EnvKey.AMAP_WEATHER_ENABLED]: 'false',
        [EnvKey.AMAP_WEATHER_KEY]: '',
      }),
    ).not.toThrow();
  });

  it('tolerates leftover LightRAG values while the sidecar stays disabled', () => {
    expect(() =>
      validateEnvironment({
        ...baseValidEnv,
        [EnvKey.LIGHTRAG_ENABLED]: 'false',
        [EnvKey.LIGHTRAG_BASE_URL]: 'http://127.0.0.1:9621',
        [EnvKey.LIGHTRAG_API_KEY]: '',
      }),
    ).not.toThrow();
  });

  it('defaults Semantica to disabled with its sidecar address pre-wired', () => {
    const config = validateEnvironment({ ...baseValidEnv });

    expect(config[EnvKey.SEMANTICA_ENABLED]).toBe('false');
    expect(config[EnvKey.SEMANTICA_BASE_URL]).toBe('http://semantica:8099');
    expect(config[EnvKey.SEMANTICA_TIMEOUT_MS]).toBe(20000);
  });

  it('requires a Semantica API key only when the sidecar is enabled', () => {
    // 没有这条校验，漏配的后果在第一次推理调用时才出现，而上层把 401 归一成
    // unauthorized 之后呈现的是"推理服务不可用"——配置错误被伪装成基础设施故障。
    expect(() =>
      validateEnvironment({
        ...baseValidEnv,
        [EnvKey.SEMANTICA_ENABLED]: 'true',
      }),
    ).toThrow(`SEMANTICA_ENABLED is true but ${EnvKey.SEMANTICA_API_KEY}`);

    expect(() =>
      validateEnvironment({
        ...baseValidEnv,
        [EnvKey.SEMANTICA_ENABLED]: 'true',
        [EnvKey.SEMANTICA_API_KEY]: 'sidecar-handshake-key',
      }),
    ).not.toThrow();
  });

  it('rejects a blank Semantica key rather than treating it as configured', () => {
    // 空串与"没设置"在这里必须是同一件事，否则 `.env` 里那句 `SEMANTICA_API_KEY=`
    // 会通过校验，然后每次调用都带着一个必然被拒的 `Bearer `。
    expect(() =>
      validateEnvironment({
        ...baseValidEnv,
        [EnvKey.SEMANTICA_ENABLED]: 'true',
        [EnvKey.SEMANTICA_API_KEY]: '   ',
      }),
    ).toThrow(`SEMANTICA_ENABLED is true but ${EnvKey.SEMANTICA_API_KEY}`);
  });

  it('tolerates leftover Semantica values while the sidecar stays disabled', () => {
    expect(() =>
      validateEnvironment({
        ...baseValidEnv,
        [EnvKey.SEMANTICA_ENABLED]: 'false',
        [EnvKey.SEMANTICA_BASE_URL]: 'http://127.0.0.1:8099',
        [EnvKey.SEMANTICA_API_KEY]: '',
      }),
    ).not.toThrow();
  });

  it('coerces the LightRAG timeout from its env string', () => {
    const config = validateEnvironment({
      ...baseValidEnv,
      [EnvKey.LIGHTRAG_TIMEOUT_MS]: '12000',
    });

    expect(config[EnvKey.LIGHTRAG_TIMEOUT_MS]).toBe(12000);
  });

  it('rejects a non-positive LightRAG timeout', () => {
    expect(() =>
      validateEnvironment({
        ...baseValidEnv,
        [EnvKey.LIGHTRAG_TIMEOUT_MS]: '0',
      }),
    ).toThrow(EnvKey.LIGHTRAG_TIMEOUT_MS);
  });

  it('defaults ADMIN_API_ENABLED, PUSH_PROVIDER, VECTOR_PROVIDER, and JPUSH_ENABLED', () => {
    const config = validateEnvironment({
      ...baseValidEnv,
      [EnvKey.DATABASE_URL]: localDatabaseUrl,
    });
    expect(config[EnvKey.ADMIN_API_ENABLED]).toBe('true');
    expect(config[EnvKey.PUSH_PROVIDER]).toBe('none');
    expect(config[EnvKey.VECTOR_PROVIDER]).toBe('pgvector');
    expect(config[EnvKey.JPUSH_ENABLED]).toBe('false');
    expect(config[EnvKey.OTEL_EXPORTER_MODE]).toBe('bundled');
  });

  it('requires external vector URLs when VECTOR_PROVIDER is milvus|qdrant|chroma', () => {
    expect(() =>
      validateEnvironment({
        ...baseValidEnv,
        [EnvKey.VECTOR_PROVIDER]: 'qdrant',
      }),
    ).toThrow('VECTOR_PROVIDER=qdrant requires');

    expect(() =>
      validateEnvironment({
        ...baseValidEnv,
        [EnvKey.VECTOR_PROVIDER]: 'qdrant',
        [EnvKey.QDRANT_URL]: 'http://127.0.0.1:6333',
      }),
    ).not.toThrow();

    expect(() =>
      validateEnvironment({
        ...baseValidEnv,
        [EnvKey.VECTOR_PROVIDER]: 'milvus',
      }),
    ).toThrow('VECTOR_PROVIDER=milvus requires');

    expect(() =>
      validateEnvironment({
        ...baseValidEnv,
        [EnvKey.VECTOR_PROVIDER]: 'chroma',
        [EnvKey.CHROMA_URL]: 'http://127.0.0.1:8000',
      }),
    ).not.toThrow();
  });

  it('requires JPush credentials only when jpush is selected', () => {
    expect(() =>
      validateEnvironment({
        ...baseValidEnv,
        [EnvKey.PUSH_PROVIDER]: 'none',
        [EnvKey.JPUSH_APP_KEY]: 'only-one',
      }),
    ).not.toThrow();

    expect(() =>
      validateEnvironment({
        ...baseValidEnv,
        [EnvKey.PUSH_PROVIDER]: 'jpush',
        [EnvKey.JPUSH_APP_KEY]: 'only-one',
      }),
    ).toThrow('PUSH_PROVIDER=jpush (or legacy JPUSH_ENABLED) but missing');
  });

  it('requires STORAGE_LOCAL_PUBLIC_BASE_URL when STORAGE_PROVIDER=local', () => {
    expect(() =>
      validateEnvironment({
        ...baseValidEnv,
        [EnvKey.STORAGE_PROVIDER]: 'local',
        [EnvKey.STORAGE_LOCAL_PUBLIC_BASE_URL]: '',
      }),
    ).toThrow(EnvKey.STORAGE_LOCAL_PUBLIC_BASE_URL);

    expect(() =>
      validateEnvironment({
        ...baseValidEnv,
        [EnvKey.STORAGE_PROVIDER]: 'local',
        [EnvKey.STORAGE_LOCAL_PUBLIC_BASE_URL]:
          'http://127.0.0.1:3000/local-objects',
      }),
    ).not.toThrow();
  });
});
