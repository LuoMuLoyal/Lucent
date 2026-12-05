import { describe, expect, it } from 'vitest';

import {
  codeOwnersPath,
  describeDocsRequired,
  evaluateDocsRequired,
  findAdrIndexProblems,
  findCodeOwnersProblems,
  findStaleDependents,
  parseCodeOwners,
  parseDependsOn,
} from './governance.ts';

const REPO = '/repo';

describe('parseCodeOwners', () => {
  it('skips comments and blank lines, keeps pattern and owners', () => {
    const rules = parseCodeOwners(
      ['# header', '', '* @me', '/docs/ @me @docs', 'SECURITY.md @me'].join(
        '\n',
      ),
    );
    expect(rules).toEqual([
      { pattern: '*', owners: '@me' },
      { pattern: '/docs/', owners: '@me @docs' },
      { pattern: 'SECURITY.md', owners: '@me' },
    ]);
  });
});

describe('codeOwnersPath', () => {
  it('strips the leading and trailing separator', () => {
    expect(codeOwnersPath('/src/modules/auth/')).toBe('src/modules/auth');
    expect(codeOwnersPath('/docs/reference/adr/')).toBe('docs/reference/adr');
    expect(codeOwnersPath('SECURITY.md')).toBe('SECURITY.md');
  });
});

describe('findCodeOwnersProblems', () => {
  /** Only these paths "exist" for the checker. */
  const existing = new Set([
    '/repo/apps/monolith/src',
    '/repo/docs',
    '/repo/SECURITY.md',
  ]);
  const pathExists = (p: string) =>
    existing.has(p.replace(/\\/g, '/').replace(/^[A-Za-z]:/, ''));
  const check = (content: string, requireDocsOwnership = false) =>
    findCodeOwnersProblems(REPO, content, {
      requireDocsOwnership,
      pathExists,
    });

  it('reports a rule whose path does not exist (the post-move dead-rule mode)', () => {
    const problems = check(
      ['/src/modules/auth/ @me', '/apps/monolith/src/ @me'].join('\n'),
    );
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('/src/modules/auth/');
    expect(problems[0]).toContain('silently dead');
  });

  it('ignores globs so a `paths/**` pattern is never judged by existence', () => {
    expect(check('apps/**/src/ @me')).toEqual([]);
  });

  it('flags a CODEOWNERS file with no docs ownership when required', () => {
    const problems = check('apps/ @me', true);
    expect(problems.some((p) => p.includes('no rule covers docs/'))).toBe(true);
  });

  it('accepts a docs rule as documented ownership', () => {
    expect(check('/docs/ @me', true)).toEqual([]);
  });
});

describe('findAdrIndexProblems', () => {
  const files = [
    'docs/reference/adr/0001-first.md',
    'docs/reference/adr/0002-second.md',
  ];

  it('flags an ADR file with no index entry', () => {
    const problems = findAdrIndexProblems(files, '- [0001](0001-first.md)\n');
    expect(problems).toEqual([
      'docs/reference/adr/README.md: ADR-0002 has a file but no index entry',
    ]);
  });

  it('flags an index entry whose file is gone', () => {
    const problems = findAdrIndexProblems(
      [files[0]],
      '- [0001](0001-first.md)\n- [0002](0002-second.md)\n',
    );
    expect(problems).toEqual([
      'docs/reference/adr/README.md: index lists ADR-0002 but the file is gone',
    ]);
  });

  it('passes when both directions agree', () => {
    expect(
      findAdrIndexProblems(
        files,
        '- [0001](0001-first.md)\n- [0002](0002-second.md)\n',
      ),
    ).toEqual([]);
  });
});

describe('parseDependsOn', () => {
  it('reads a comma list out of front-matter', () => {
    const content = `---
status: stable
owner: backend
x-lucent-depends-on: docs/a.md, docs/b.md
generated:
  at: "2026-01-01T00:00:00Z"
---
`;
    expect(parseDependsOn(content)).toEqual(['docs/a.md', 'docs/b.md']);
  });

  it('returns nothing when the key is absent', () => {
    expect(
      parseDependsOn(
        '---\nstatus: stable\ngenerated:\n  at: "2026-01-01T00:00:00Z"\n---\n',
      ),
    ).toEqual([]);
  });
});

describe('findStaleDependents', () => {
  it('reports a doc whose dependency is newer than itself', () => {
    const advisories = findStaleDependents({
      'docs/a.md': `---
status: stable
x-lucent-depends-on: docs/b.md
generated:
  at: "2026-01-01T00:00:00Z"
---
`,
      'docs/b.md': `---
status: stable
generated:
  at: "2026-03-01T00:00:00Z"
---
`,
    });
    expect(advisories).toHaveLength(1);
    expect(advisories[0]).toContain('docs/a.md: re-read');
    expect(advisories[0]).toContain('2026-03-01');
  });

  it('stays quiet when the dependent is newer', () => {
    expect(
      findStaleDependents({
        'docs/a.md': `---\nstatus: stable\nx-lucent-depends-on: docs/b.md\ngenerated:
  at: "2026-05-01T00:00:00Z"\n---\n`,
        'docs/b.md': `---\nstatus: stable\ngenerated:
  at: "2026-03-01T00:00:00Z"\n---\n`,
      }),
    ).toEqual([]);
  });

  it('reports a depends-on target that does not exist', () => {
    const advisories = findStaleDependents({
      'docs/a.md': `---\nstatus: stable\nx-lucent-depends-on: docs/gone.md\ngenerated:
  at: "2026-01-01T00:00:00Z"\n---\n`,
    });
    expect(advisories[0]).toContain('depends-on target not found');
  });

  it('resolves a dependency written as a spec id', () => {
    const advisories = findStaleDependents({
      'docs/a.md': `---\nx-lucent-id: spec-a\nstatus: stable\nx-lucent-depends-on: spec-b\ngenerated:
  at: "2026-01-01T00:00:00Z"\n---\n`,
      'docs/b.md': `---\nx-lucent-id: spec-b\nstatus: stable\ngenerated:
  at: "2026-03-01T00:00:00Z"\n---\n`,
    });
    expect(advisories).toHaveLength(1);
    expect(advisories[0]).toContain('docs/a.md: re-read');
    expect(advisories[0]).toContain('spec-b');
  });

  it('reads an inline list of spec ids', () => {
    const advisories = findStaleDependents({
      'docs/a.md': `---\nx-lucent-id: spec-a\nstatus: stable\nx-lucent-depends-on: [spec-b, spec-c]\ngenerated:
  at: "2026-01-01T00:00:00Z"\n---\n`,
      'docs/b.md': `---\nx-lucent-id: spec-b\nstatus: stable\ngenerated:
  at: "2026-03-01T00:00:00Z"\n---\n`,
      'docs/c.md': `---\nx-lucent-id: spec-c\nstatus: stable\ngenerated:
  at: "2026-02-01T00:00:00Z"\n---\n`,
    });
    expect(advisories).toHaveLength(2);
    expect(advisories.join('\n')).not.toContain('not found');
  });
});

describe('evaluateDocsRequired', () => {
  it('passes when nothing behaviour-carrying changed', () => {
    const result = evaluateDocsRequired({ changedFiles: ['README.md'] });
    expect(result.ok).toBe(true);
    expect(result.reason).toBe('no-watched-change');
  });

  it('passes when code and docs changed together', () => {
    const result = evaluateDocsRequired({
      changedFiles: [
        'apps/monolith/src/modules/suggestion/rules/water.ts',
        'docs/explanation/architecture.md',
      ],
    });
    expect(result.ok).toBe(true);
    expect(result.reason).toBe('docs-updated');
  });

  it('accepts a module README as the docs change', () => {
    const result = evaluateDocsRequired({
      changedFiles: [
        'apps/monolith/src/modules/suggestion/rules/water.ts',
        'apps/monolith/src/modules/suggestion/README.md',
      ],
    });
    expect(result.ok).toBe(true);
  });

  it('fails when behaviour changed with no docs change', () => {
    const result = evaluateDocsRequired({
      changedFiles: ['apps/monolith/src/modules/suggestion/rules/water.ts'],
    });
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('docs-required');
    expect(result.watched).toEqual([
      'apps/monolith/src/modules/suggestion/rules/water.ts',
    ]);
    expect(describeDocsRequired(result)).toContain('docs-required:');
  });

  it('ignores spec files: they do not carry behaviour on their own', () => {
    const result = evaluateDocsRequired({
      changedFiles: ['apps/monolith/src/modules/suggestion/water.spec.ts'],
    });
    expect(result.reason).toBe('no-watched-change');
  });

  it('honours the exempt marker and the env bypass', () => {
    expect(
      evaluateDocsRequired({
        changedFiles: ['apps/monolith/src/a.ts'],
        diffText: '// docs-exempt: dependency bump',
      }).reason,
    ).toBe('exempt-marker');
    expect(
      evaluateDocsRequired({
        changedFiles: ['apps/monolith/src/a.ts'],
        exemptEnv: true,
      }).reason,
    ).toBe('exempt-env');
  });
});
