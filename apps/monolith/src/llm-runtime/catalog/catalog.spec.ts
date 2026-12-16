import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  findBuiltinCatalogModel,
  getBuiltinCatalog,
  getBuiltinCatalogProvider,
} from './catalog.js';

describe('builtin model catalog', () => {
  it('matches the locked upstream package version and digest', () => {
    const here = dirname(fileURLToPath(import.meta.url));
    const repoRoot = join(here, '../../..');
    const pkg = JSON.parse(
      readFileSync(
        join(repoRoot, 'node_modules/@earendil-works/pi-ai/package.json'),
        'utf8',
      ),
    ) as { version: string };
    const catalog = getBuiltinCatalog();
    expect(catalog.source.package).toBe('@earendil-works/pi-ai');
    expect(catalog.source.version).toBe(pkg.version);
    const digest = createHash('sha256')
      .update(
        JSON.stringify({
          source: catalog.source,
          providers: catalog.providers,
        }),
      )
      .digest('hex');
    expect(catalog.digest).toBe(digest);
  });

  it('covers the chat provider catalog without embedding credentials', () => {
    const catalog = getBuiltinCatalog();
    expect(catalog.providers.length).toBeGreaterThanOrEqual(40);
    const keys = catalog.providers.map((provider) => provider.key);
    expect(keys).toEqual(
      expect.arrayContaining([
        'openai',
        'anthropic',
        'deepseek',
        'google',
        'amazon-bedrock',
        'google-vertex',
        'azure',
        'cloudflare-ai-gateway',
        'openrouter',
        'moonshotai',
      ]),
    );
    const raw = readFileSync(
      join(
        dirname(fileURLToPath(import.meta.url)),
        'generated/model-catalog.json',
      ),
      'utf8',
    );
    expect(raw).not.toMatch(/sk-[a-z0-9]{16,}/iu);
    expect(findBuiltinCatalogModel('openai', 'no-such-model')).toBeNull();
    expect(getBuiltinCatalogProvider('no-such-provider')).toBeNull();
  });
});
