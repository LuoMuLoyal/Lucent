import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  collectEnvTemplateProblems,
  diffTemplateKeys,
  extractTemplateKeys,
} from './env-example.ts';

// The templates live at the repository root: reaching it from
// apps/monolith/scripts/docs/ takes four levels (docs → scripts → monolith →
// apps → root). Same deliberate cross-layer read as the runtime-config check:
// the templates document the whole deployment surface, so they stay at the
// root even though the schema that validates them lives inside the app.
const repoRoot = fileURLToPath(new URL('../../../../', import.meta.url));

describe('extractTemplateKeys', () => {
  it('reads KEY=value lines', () => {
    expect([...extractTemplateKeys('A=1\nB=2\n')].sort()).toEqual(['A', 'B']);
  });

  it('treats a commented reference as documented', () => {
    expect([...extractTemplateKeys('# REDIS_URL=redis://x\n')]).toEqual([
      'REDIS_URL',
    ]);
  });

  it('ignores prose and non-key assignments', () => {
    const raw = '# 只是说明\n  // not a key\nlower_key=1\n';
    expect([...extractTemplateKeys(raw)]).toEqual([]);
  });
});

describe('diffTemplateKeys', () => {
  it('accepts a template that covers every key', () => {
    expect(
      diffTemplateKeys('.env.example', 'A=1\n# B=2\n', ['A', 'B']),
    ).toEqual([]);
  });

  it('reports missing keys with the file name', () => {
    const problems = diffTemplateKeys('.env.example', 'A=1\n', ['A', 'B', 'C']);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('.env.example');
    expect(problems[0]).toContain('B, C');
  });
});

describe('collectEnvTemplateProblems', () => {
  it('keeps the checked-in templates aligned with the schema', async () => {
    await expect(collectEnvTemplateProblems(repoRoot)).resolves.toEqual([]);
  });
});
