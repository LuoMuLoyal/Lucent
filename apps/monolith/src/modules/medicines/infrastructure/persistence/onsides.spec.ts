import type { DeepMocked } from '../../../../common/types/deep-mocked.js';

import { PrismaOnsidesReactions } from './onsides.js';
import type { PrismaService } from '../../../../prisma/index.js';

function buildCollection() {
  const collection = {
    where: vi.fn(),
    include: vi.fn(),
    orderBy: vi.fn(),
    select: vi.fn(),
    limit: vi.fn(),
    first: vi.fn(),
    all: vi.fn(),
  };
  collection.where.mockReturnValue(collection);
  collection.include.mockReturnValue(collection);
  collection.orderBy.mockReturnValue(collection);
  collection.select.mockReturnValue(collection);
  collection.limit.mockReturnValue(collection);
  collection.first.mockResolvedValue(null);
  collection.all.mockResolvedValue([]);
  return collection;
}

/**
 * Two things in this adapter are easy to get wrong and are asserted here:
 *
 * 1. `confidenceMax` stays `null` when every hit was unscored — the source uses a
 *    zero for "no score", and a `0` here would read as "scored very low".
 * 2. One drug can bridge to several ingredient CUIs and one CUI to several drugs;
 *    the culprit list is keyed by drug, not by (drug, CUI) pair.
 */
describe('PrismaOnsidesReactions', () => {
  let service: PrismaOnsidesReactions;
  let effects: ReturnType<typeof buildCollection>;
  let reactions: ReturnType<typeof buildCollection>;
  let identifiers: ReturnType<typeof buildCollection>;
  let prisma: DeepMocked<PrismaService>;

  const reaction = {
    id: 'reaction-uuid',
    meddraId: '10037844',
    meddraName: 'Rash',
    meddraTermType: 'LLT',
  };

  beforeEach(() => {
    effects = buildCollection();
    reactions = buildCollection();
    identifiers = buildCollection();
    prisma = {
      orm: {
        OnsidesIngredientAdverseEffect: effects,
        OnsidesAdverseReaction: reactions,
        DrugbankExternalIdentifier: identifiers,
      },
    } as unknown as DeepMocked<PrismaService>;

    service = new PrismaOnsidesReactions(prisma);
  });

  describe('getByIngredient', () => {
    it('returns null when the ingredient has no rows', async () => {
      await expect(service.getByIngredient('5640')).resolves.toBeNull();
    });

    it('orders sections AR-first and keeps an unscored pair null', async () => {
      effects.all.mockResolvedValue([
        {
          reaction,
          labelCount: 7,
          labelSections: ['WP', 'AR', 'ZZ'],
          sources: ['JP', 'US'],
          confidenceMax: null,
          sourceVersion: 'v3.1.1',
        },
      ]);

      const view = await service.getByIngredient('5640');

      expect(view?.reactions[0]).toEqual({
        meddraId: '10037844',
        name: 'Rash',
        termType: 'LLT',
        labelCount: 7,
        labelSections: ['AR', 'WP', 'ZZ'],
        sources: ['JP', 'US'],
        confidenceMax: null,
      });
      expect(view?.sourceVersion).toBe('v3.1.1');
    });
  });

  describe('getByDrugbankId', () => {
    it('returns null when the drug has no RxCUI bridge', async () => {
      await expect(service.getByDrugbankId('DB00001')).resolves.toBeNull();
      expect(effects.all).not.toHaveBeenCalled();
    });

    it('bridges through the RxCUI identifier', async () => {
      identifiers.first.mockResolvedValue({ identifier: '5640' });
      effects.all.mockResolvedValue([
        {
          reaction,
          labelCount: 2,
          labelSections: ['AR'],
          sources: ['US'],
          confidenceMax: 5.74,
          sourceVersion: 'v3.1.1',
        },
      ]);

      const view = await service.getByDrugbankId('DB01050');

      expect(view?.rxnormCui).toBe('5640');
      expect(view?.reactions).toHaveLength(1);
      expect(identifiers.where).toHaveBeenCalledWith({
        drugbankId: 'DB01050',
        resource: 'RxCUI',
      });
    });
  });

  describe('getReactionDrugs', () => {
    it('returns null for an unknown MedDRA term', async () => {
      await expect(service.getReactionDrugs('999', 50)).resolves.toBeNull();
    });

    it('returns an empty list when the term exists but has no pairs', async () => {
      reactions.first.mockResolvedValue(reaction);

      const view = await service.getReactionDrugs('10037844', 50);

      expect(view).toEqual({
        source: 'onsides',
        meddraId: '10037844',
        meddraName: 'Rash',
        drugs: [],
      });
    });

    it('merges the same drug reached through several ingredient CUIs', async () => {
      reactions.first.mockResolvedValue(reaction);
      effects.all.mockResolvedValue([
        { rxnormCui: '5640', labelCount: 3, confidenceMax: 4.2 },
        { rxnormCui: '2000', labelCount: 1, confidenceMax: 5.9 },
      ]);
      identifiers.all.mockResolvedValue([
        {
          identifier: '5640',
          drugbankId: 'DB01050',
          drug: { name: 'Ibuprofen' },
        },
        {
          identifier: '2000',
          drugbankId: 'DB01050',
          drug: { name: 'Ibuprofen' },
        },
      ]);

      const view = await service.getReactionDrugs('10037844', 50);

      expect(view?.drugs).toHaveLength(1);
      expect(view?.drugs[0]).toEqual({
        drugbankId: 'DB01050',
        name: 'Ibuprofen',
        labelCount: 4,
        confidenceMax: 5.9,
      });
    });

    it('keeps an unscored culprit null rather than zero', async () => {
      reactions.first.mockResolvedValue(reaction);
      effects.all.mockResolvedValue([
        { rxnormCui: '5640', labelCount: 2, confidenceMax: null },
      ]);
      identifiers.all.mockResolvedValue([
        {
          identifier: '5640',
          drugbankId: 'DB01050',
          drug: { name: 'Ibuprofen' },
        },
      ]);

      const view = await service.getReactionDrugs('10037844', 50);

      expect(view?.drugs[0]?.confidenceMax).toBeNull();
    });
  });
});
