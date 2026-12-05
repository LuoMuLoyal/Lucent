import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  extractPlanReferences,
  findDocsMissingFrontMatter,
  findDocsMissingTitle,
  findModulesMissingReadme,
  findStaleStatusDocs,
  findUncoveredModuleDirs,
  getStaleByFrontMatter,
  getStaleDocs,
  getTodayDate,
  globToRegExp,
  hasMultipleH1,
  isActiveDoc,
  isFrozenDoc,
  isFrontMatterRequired,
  isTitleRequired,
  MODULES_DIR,
  parseFrontMatter,
  withoutFrozenDocs,
} from './coverage.ts';

const tempRoots: string[] = [];

/** A throwaway repository root with an `apps/monolith/src/modules` tree. */
function makeTempRoot(modules: Record<string, string | undefined>): string {
  const root = mkdtempSync(join(tmpdir(), 'lucent-docs-'));
  tempRoots.push(root);
  const modulesDir = join(root, ...MODULES_DIR.split('/'));
  mkdirSync(modulesDir, { recursive: true });
  for (const [name, readme] of Object.entries(modules)) {
    mkdirSync(join(modulesDir, name), { recursive: true });
    if (readme !== undefined) {
      writeFileSync(join(modulesDir, name, 'README.md'), readme, 'utf-8');
    }
  }
  return root;
}

afterEach(() => {
  while (tempRoots.length > 0) {
    rmSync(tempRoots.pop() as string, { recursive: true, force: true });
  }
});

describe('globToRegExp', () => {
  it('matches single-segment * and multi-segment **', () => {
    expect(
      globToRegExp('docs/logs/migration-log/*.md').test(
        'docs/logs/migration-log/2026-08-01.md',
      ),
    ).toBe(true);
    expect(
      globToRegExp('docs/logs/migration-log/*.md').test(
        'docs/logs/migration-log/a/b.md',
      ),
    ).toBe(false);
    expect(
      globToRegExp('src/common/**').test(
        'src/common/logger/trace-context.utils.ts',
      ),
    ).toBe(true);
  });
});

describe('isActiveDoc', () => {
  it('classifies the Diátaxis layout (2026-08-31 governance)', () => {
    expect(isActiveDoc('docs/explanation/architecture.md')).toBe(true);
    expect(isActiveDoc('docs/reference/glossary.md')).toBe(true);
    expect(isActiveDoc('docs/reference/adr/0001-nestjs-prisma-stack.md')).toBe(
      true,
    );
    expect(isActiveDoc('docs/howto/deploy.md')).toBe(true);
    // Generated artifacts and the append-only ledger are never "active".
    expect(isActiveDoc('docs/reference/generated/openapi.json')).toBe(false);
    expect(isActiveDoc('docs/reference/generated/compodoc/index.html')).toBe(
      false,
    );
    expect(isActiveDoc('docs/logs/migration-log/2026-08-31.md')).toBe(false);
    expect(isActiveDoc('docs/archive/old-note.md')).toBe(false);
    expect(isActiveDoc('docs/archive/nested/dir/old-note.md')).toBe(false);
  });
  it('legacy numbered layout is no longer active', () => {
    expect(isActiveDoc('docs/01-reference/architecture.md')).toBe(false);
    expect(isActiveDoc('docs/00-current/TODO.md')).toBe(false);
    expect(isActiveDoc('docs/02-logs/README.md')).toBe(false);
  });
});

describe('getTodayDate / getTodayLogPath', () => {
  it('formats YYYY-MM-DD', () => {
    expect(getTodayDate()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

describe('getStaleDocs', () => {
  it('flags docs older than threshold', () => {
    const stale = getStaleDocs(
      ['docs/reference/a.md', 'docs/reference/b.md'],
      {
        'docs/reference/a.md': '2026-01-01',
        'docs/reference/b.md': '2026-07-30',
      },
      '2026-08-01',
      90,
    );
    expect(stale).toEqual(['docs/reference/a.md']);
  });
  it('skips untracked docs', () => {
    expect(getStaleDocs(['docs/reference/c.md'], {}, '2026-08-01', 90)).toEqual(
      [],
    );
  });
});

describe('extractPlanReferences', () => {
  it('extracts plans/ and .trae/specs/ references', () => {
    const content =
      '按 plans/2026-08-01-otel-tracing.md 实施，经 .trae/specs/enhance-trace-logging/ 流程';
    expect(extractPlanReferences(content)).toEqual([
      'plans/2026-08-01-otel-tracing.md',
      '.trae/specs/enhance-trace-logging/',
    ]);
  });
});

describe('hasMultipleH1', () => {
  it('detects multiple H1', () => {
    expect(hasMultipleH1('# A\n## B\n# C\n')).toBe(true);
    expect(hasMultipleH1('# A\n## B\n### C\n')).toBe(false);
  });
  it('ignores headings inside fenced code blocks', () => {
    expect(hasMultipleH1('# A\n```bash\n# .env\n```\n')).toBe(false);
  });
});

describe('isFrontMatterRequired', () => {
  it('new layout: reference/howto/ADR required, explanation exempt', () => {
    expect(isFrontMatterRequired('docs/reference/glossary.md')).toBe(true);
    expect(isFrontMatterRequired('docs/howto/deploy.md')).toBe(true);
    expect(isFrontMatterRequired('docs/explanation/architecture.md')).toBe(
      false,
    );
    // ADRs are edited documents, not an append-only ledger.
    expect(isFrontMatterRequired('docs/reference/adr/0001-x.md')).toBe(true);
    // The ADR index page carries no dated content of its own.
    expect(isFrontMatterRequired('docs/reference/adr/README.md')).toBe(false);
    expect(isFrontMatterRequired('docs/reference/generated/x.md')).toBe(false);
    expect(isFrontMatterRequired('docs/README.md')).toBe(false);
  });
  it('legacy numbered layout no longer requires front-matter', () => {
    expect(isFrontMatterRequired('docs/01-reference/architecture.md')).toBe(
      false,
    );
    expect(isFrontMatterRequired('docs/00-current/TODO.md')).toBe(false);
  });
});

describe('isTitleRequired', () => {
  it('requires a title on every published page, including module READMEs', () => {
    expect(isTitleRequired('docs/howto/deploy.md')).toBe(true);
    expect(isTitleRequired('docs/reference/adr/0001-x.md')).toBe(true);
    expect(isTitleRequired('docs/specs/goal-and-requirements.md')).toBe(true);
    expect(isTitleRequired('docs/TODO.md')).toBe(true);
    expect(isTitleRequired('plans/2026-09-02-x.md')).toBe(true);
    // Module READMEs are republished as modules/<name>.md, so they name a page.
    expect(isTitleRequired('apps/monolith/src/modules/record/README.md')).toBe(
      true,
    );
  });

  it('leaves unpublished README indexes and archive alone', () => {
    expect(isTitleRequired('docs/reference/adr/README.md')).toBe(false);
    expect(isTitleRequired('docs/specs/README.md')).toBe(false);
    expect(isTitleRequired('plans/README.md')).toBe(false);
    expect(isTitleRequired('docs/archive/2026-09/2026-09-05.md')).toBe(false);
    expect(isTitleRequired('docs/logs/migration-log/2026-12-04.md')).toBe(
      false,
    );
  });
});

describe('findDocsMissingTitle', () => {
  it('flags the published page with no title and leaves the rest alone', () => {
    const found = findDocsMissingTitle(
      [
        'docs/howto/deploy.md',
        'docs/howto/ok.md',
        'docs/reference/adr/README.md',
      ],
      {
        'docs/howto/deploy.md': '---\ntype: how-to\n---\n\n# Deploy\n',
        'docs/howto/ok.md': '---\ntype: how-to\ntitle: 部署\n---\n',
        'docs/reference/adr/README.md': '---\ntype: reference\n---\n',
      },
    );
    expect(found).toEqual(['docs/howto/deploy.md']);
  });
});

describe('parseFrontMatter', () => {
  it('parses a leading front-matter block', () => {
    const content = `---
type: how-to
title: 部署
status: stable
x-lucent-owner: backend
---

# Title
`;
    expect(parseFrontMatter(content)).toMatchObject({
      type: 'how-to',
      title: '部署',
      status: 'stable',
      'x-lucent-owner': 'backend',
    });
  });
  it('flattens the generated family to generated.by / generated.at', () => {
    const content = `---
type: reference
generated:
  by: "team:backend"
  at: "2026-12-01T00:00:00Z"
---
`;
    expect(parseFrontMatter(content)['generated.by']).toBe('"team:backend"');
    expect(parseFrontMatter(content)['generated.at']).toBe(
      '"2026-12-01T00:00:00Z"',
    );
  });
  it('returns empty object when no front-matter', () => {
    expect(parseFrontMatter('# Title\n')).toEqual({});
  });
});

describe('findDocsMissingFrontMatter', () => {
  it('flags required docs without a full OKF front-matter block', () => {
    const full = `---
type: reference
status: stable
generated:
  by: "team:backend"
  at: "2026-08-02T00:00:00Z"
---

# B`;
    const contents: Record<string, string> = {
      'docs/reference/a.md': '# A',
      'docs/reference/b.md': full,
      'docs/reference/c.md': `---
type: reference
status: stable
---

# C`,
      'docs/reference/adr/0001-x.md': '# ADR',
      'docs/reference/adr/0002-y.md': full,
    };
    expect(
      findDocsMissingFrontMatter(
        [
          'docs/reference/a.md',
          'docs/reference/b.md',
          'docs/reference/c.md',
          'docs/reference/adr/0001-x.md',
          'docs/reference/adr/0002-y.md',
        ],
        contents,
      ),
    ).toEqual([
      'docs/reference/a.md',
      'docs/reference/c.md',
      'docs/reference/adr/0001-x.md',
    ]);
  });
});

describe('getStaleByFrontMatter', () => {
  it('flags concepts whose generated.at is older than the threshold', () => {
    const contents: Record<string, string> = {
      'docs/reference/a.md': `---
status: stable
generated:
  at: "2026-01-01T00:00:00Z"
---`,
      'docs/reference/b.md': `---
status: stable
generated:
  at: "2026-07-30T00:00:00Z"
---`,
      'docs/reference/c.md': `---
status: deprecated
generated:
  at: "2026-01-01T00:00:00Z"
---`,
    };
    expect(
      getStaleByFrontMatter(
        ['docs/reference/a.md', 'docs/reference/b.md', 'docs/reference/c.md'],
        contents,
        '2026-08-01',
        90,
      ),
    ).toEqual(['docs/reference/a.md']);
  });
  it('honours an explicit stale_after over the generated.at age', () => {
    const contents: Record<string, string> = {
      'docs/reference/a.md': `---
status: stable
stale_after: "2026-12-31T00:00:00Z"
generated:
  at: "2020-01-01T00:00:00Z"
---`,
      'docs/reference/b.md': `---
status: stable
stale_after: "2026-07-01T00:00:00Z"
generated:
  at: "2026-07-30T00:00:00Z"
---`,
    };
    expect(
      getStaleByFrontMatter(
        ['docs/reference/a.md', 'docs/reference/b.md'],
        contents,
        '2026-08-01',
        90,
      ),
    ).toEqual(['docs/reference/b.md']);
  });
  it('does not age-check a draft', () => {
    expect(
      getStaleByFrontMatter(
        ['docs/reference/d.md'],
        {
          'docs/reference/d.md': `---
status: draft
generated:
  at: "2020-01-01T00:00:00Z"
---`,
        },
        '2026-08-01',
        90,
      ),
    ).toEqual([]);
  });
  it('skips docs without front-matter or generated.at', () => {
    expect(
      getStaleByFrontMatter(
        ['docs/reference/d.md'],
        { 'docs/reference/d.md': '# D' },
        '2026-08-01',
        90,
      ),
    ).toEqual([]);
  });
});

describe('findStaleStatusDocs', () => {
  it('flags deprecated concepts but leaves superseded ADRs in place', () => {
    const contents: Record<string, string> = {
      'docs/reference/a.md': `---
status: deprecated
---`,
      'docs/reference/b.md': `---
status: stable
---`,
      'docs/reference/adr/0003-x.md': `---
status: deprecated
superseded_by: /reference/adr/0012-y.md
---`,
    };
    expect(
      findStaleStatusDocs(
        [
          'docs/reference/a.md',
          'docs/reference/b.md',
          'docs/reference/adr/0003-x.md',
        ],
        contents,
      ),
    ).toEqual(['docs/reference/a.md']);
  });
});

describe('findUncoveredModuleDirs', () => {
  it('flags module dirs without a README', () => {
    expect(
      findUncoveredModuleDirs(
        ['auth', 'audit-log', 'product'],
        (dir) => dir !== 'product',
      ),
    ).toEqual(['product']);
  });
  it('a module with a README counts as covered', () => {
    expect(findUncoveredModuleDirs(['foo'], () => true)).toEqual([]);
  });
  it('respects explicit exemptions', () => {
    expect(
      findUncoveredModuleDirs(['auth', 'audit-log', 'product'], () => false, [
        'product',
        'brand-new-module',
      ]),
    ).toEqual(['auth', 'audit-log']);
  });
});

describe('findModulesMissingReadme', () => {
  it('reads the module tree under apps/monolith, not the repository root', () => {
    // The regression: the gate resolved `resolve(repoRoot, 'src', 'modules')`,
    // which never exists, so it skipped itself instead of reporting.
    const root = makeTempRoot({ alpha: '# alpha', beta: undefined });
    expect(findModulesMissingReadme(root)).toEqual(['beta']);
  });

  it('reports every module as covered when each ships a README', () => {
    const root = makeTempRoot({ alpha: '# alpha', beta: '# beta' });
    expect(findModulesMissingReadme(root)).toEqual([]);
  });

  it('returns undefined when the module tree is absent', () => {
    const root = mkdtempSync(join(tmpdir(), 'lucent-docs-'));
    tempRoots.push(root);
    expect(findModulesMissingReadme(root)).toBeUndefined();
  });
});

describe('isFrozenDoc', () => {
  it('recognizes status: deprecated only', () => {
    expect(isFrozenDoc('---\nstatus: deprecated\n---\n# F')).toBe(true);
    expect(isFrozenDoc('---\nstatus: stable\n---\n# A')).toBe(false);
    expect(isFrozenDoc('---\nstatus: draft\n---\n# D')).toBe(false);
    expect(isFrozenDoc(undefined)).toBe(false);
    expect(isFrozenDoc('# No front-matter')).toBe(false);
  });
});

describe('withoutFrozenDocs', () => {
  it('drops paths marked status: deprecated, keeps the rest', () => {
    const contents: Record<string, string> = {
      'docs/reference/f.md': `---
status: deprecated
---`,
      'docs/reference/a.md': `---
status: stable
---`,
      'docs/reference/s.md': `---
status: draft
---`,
      'docs/reference/n.md': '# No front-matter',
    };
    expect(
      withoutFrozenDocs(
        [
          'docs/reference/f.md',
          'docs/reference/a.md',
          'docs/reference/s.md',
          'docs/reference/n.md',
        ],
        contents,
      ),
    ).toEqual([
      'docs/reference/a.md',
      'docs/reference/s.md',
      'docs/reference/n.md',
    ]);
  });
  it('keeps paths without content', () => {
    expect(withoutFrozenDocs(['docs/reference/x.md'], {})).toEqual([
      'docs/reference/x.md',
    ]);
  });
});

describe('getStaleByFrontMatter (deprecated)', () => {
  it('does not flag status: deprecated docs', () => {
    const contents: Record<string, string> = {
      'docs/reference/f.md': `---
status: deprecated
generated:
  at: "2026-01-01T00:00:00Z"
---`,
      'docs/reference/a.md': `---
status: stable
generated:
  at: "2026-01-01T00:00:00Z"
---`,
    };
    expect(
      getStaleByFrontMatter(
        ['docs/reference/f.md', 'docs/reference/a.md'],
        contents,
        '2026-08-01',
        90,
      ),
    ).toEqual(['docs/reference/a.md']);
  });
});
