import { describe, expect, it } from 'vitest';

import { narrowToolsByLoadedSkills } from './skill-tools.js';

const tools = ['get_user_profile', 'search_cn_knowledge'] as const;

describe('narrowToolsByLoadedSkills', () => {
  it('leaves the list alone when no loaded skill names tools', () => {
    expect(
      narrowToolsByLoadedSkills(
        [...tools],
        ['freeform'],
        [
          {
            slug: 'freeform',
            allowedTools: null,
          },
        ],
      ),
    ).toEqual([...tools]);
  });

  it('intersects every loaded allow-list', () => {
    expect(
      narrowToolsByLoadedSkills(
        [...tools],
        ['a', 'b'],
        [
          {
            slug: 'a',
            allowedTools: ['get_user_profile', 'search_cn_knowledge'],
          },
          {
            slug: 'b',
            allowedTools: ['get_user_profile'],
          },
        ],
      ),
    ).toEqual(['get_user_profile']);
  });

  it('ignores a loaded slug that is not in the skill list', () => {
    expect(narrowToolsByLoadedSkills([...tools], ['gone'], [])).toEqual([
      ...tools,
    ]);
  });
});
