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
        'docs/howto/deploy.md': '---\nstatus: active\n---\n\n# Deploy\n',
        'docs/howto/ok.md': '---\ntitle: 部署\nstatus: active\n---\n',
        'docs/reference/adr/README.md': '---\nstatus: active\n---\n',
      },
    );
    expect(found).toEqual(['docs/howto/deploy.md']);
  });
});

describe('parseFrontMatter', () => {
  it('parses a leading front-matter block', () => {
    const content = `---
status: active
owner: backend
quadrant: reference
updated: 2026-08-02
---

# Title
`;
    expect(parseFrontMatter(content)).toEqual({
      status: 'active',
      owner: 'backend',
      quadrant: 'reference',
      updated: '2026-08-02',
    });
  });
  it('returns empty object when no front-matter', () => {
    expect(parseFrontMatter('# Title\n')).toEqual({});
  });
});

describe('findDocsMissingFrontMatter', () => {
  it('flags required docs without a full front-matter block', () => {
    const contents: Record<string, string> = {
      'docs/reference/a.md': '# A',
      'docs/reference/b.md': `---
status: active
owner: backend
quadrant: reference
updated: 2026-08-02
---

# B`,
      'docs/reference/c.md': `---
status: active
---

# C`,
      'docs/reference/adr/0001-x.md': '# ADR',
      'docs/reference/adr/0002-y.md': `---
status: active
owner: backend
quadrant: reference
updated: 2026-08-02
---

# ADR-0002`,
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
  it('flags active docs whose updated is older than threshold', () => {
    const contents: Record<string, string> = {
      'docs/reference/a.md': `---
status: active
updated: 2026-01-01
---`,
      'docs/reference/b.md': `---
status: active
updated: 2026-07-30
---`,
      'docs/reference/c.md': `---
status: stale
updated: 2026-01-01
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
  it('skips docs without front-matter or updated', () => {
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
  it('flags docs explicitly marked stale but not archived', () => {
    const contents: Record<string, string> = {
      'docs/reference/a.md': `---
status: stale
---`,
      'docs/reference/b.md': `---
status: active
---`,
    };
    expect(
      findStaleStatusDocs(
        ['docs/reference/a.md', 'docs/reference/b.md'],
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
  it('recognizes status: frozen only', () => {
    expect(isFrozenDoc('---\nstatus: frozen\n---\n# F')).toBe(true);
    expect(isFrozenDoc('---\nstatus: active\n---\n# A')).toBe(false);
    expect(isFrozenDoc('---\nstatus: stale\n---\n# S')).toBe(false);
    expect(isFrozenDoc(undefined)).toBe(false);
    expect(isFrozenDoc('# No front-matter')).toBe(false);
  });
});

describe('withoutFrozenDocs', () => {
  it('drops paths marked status: frozen, keeps the rest', () => {
    const contents: Record<string, string> = {
      'docs/reference/f.md': `---
status: frozen
---`,
      'docs/reference/a.md': `---
status: active
---`,
      'docs/reference/s.md': `---
status: stale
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

describe('getStaleByFrontMatter (frozen)', () => {
  it('does not flag status: frozen docs', () => {
    const contents: Record<string, string> = {
      'docs/reference/f.md': `---
status: frozen
updated: 2026-01-01
---`,
      'docs/reference/a.md': `---
status: active
updated: 2026-01-01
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
