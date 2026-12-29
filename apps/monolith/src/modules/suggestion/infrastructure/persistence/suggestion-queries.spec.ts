import type { DeepMocked } from '../../../../common/types/deep-mocked.js';
import type { PrismaService } from '../../../../prisma/index.js';
import { PrismaSuggestionQueries } from './suggestion-queries.js';
import { ACTIVE_LIFECYCLE_STATE } from '../../application/ports/suggestion-queries.js';

function buildCollection() {
  const collection = {
    where: vi.fn(),
    with: vi.fn(),
    orderBy: vi.fn(),
    limit: vi.fn(),
    all: vi.fn(),
    aggregate: vi.fn(),
  };
  collection.where.mockReturnValue(collection);
  collection.with.mockReturnValue(collection);
  collection.orderBy.mockReturnValue(collection);
  collection.limit.mockReturnValue(collection);
  collection.all.mockResolvedValue([]);
  collection.aggregate.mockResolvedValue({ n: 0 });
  return collection;
}

describe('PrismaSuggestionQueries', () => {
  let queries: PrismaSuggestionQueries;
  let suggestions: ReturnType<typeof buildCollection>;

  beforeEach(() => {
    suggestions = buildCollection();
    const prisma = {
      orm: { UserSuggestion: suggestions },
    } as unknown as DeepMocked<PrismaService>;
    queries = new PrismaSuggestionQueries(prisma);
  });

  describe('findActive', () => {
    it('filters to the active lifecycle state, date and user', async () => {
      await queries.findActive('user-1', '2026-07-09');

      expect(suggestions.where).toHaveBeenCalledWith({
        userId: 'user-1',
        date: '2026-07-09',
        lifecycleState: ACTIVE_LIFECYCLE_STATE,
      });
    });

    it('narrows by sourceVersion when one is supplied', async () => {
      await queries.findActive('user-1', '2026-07-09', 7);

      expect(suggestions.with).toHaveBeenCalled();
    });

    it('omits sourceVersion when it is not supplied', async () => {
      await queries.findActive('user-1', '2026-07-09');

      const apply = suggestions.with.mock.calls[0]?.[0] as
        | ((query: { where: (filter: unknown) => unknown }) => unknown)
        | undefined;
      const nested = { where: vi.fn() };
      expect(apply?.(nested)).toBe(false);
      expect(nested.where).not.toHaveBeenCalled();
    });
  });

  describe('findHistory', () => {
    const baseQuery = {
      userId: 'user-1',
      startDate: '2026-06-09',
      endDate: '2026-07-09',
      locale: 'zh-CN',
      limit: 100,
    } as const;

    it('builds the date range and locale filter', async () => {
      await queries.findHistory({ ...baseQuery });

      expect(suggestions.where).toHaveBeenCalledWith({
        userId: 'user-1',
        locale: 'zh-CN',
      });
      expect(suggestions.limit).toHaveBeenCalledWith(100);
    });

    it('passes lifecycleState and type filters through when present', async () => {
      await queries.findHistory({
        ...baseQuery,
        lifecycleState: 'dismissed',
        type: 'trend',
      });

      expect(suggestions.where).toHaveBeenCalledWith({
        lifecycleState: 'dismissed',
      });
      expect(suggestions.where).toHaveBeenCalledWith({ type: 'trend' });
    });

    it('omits the optional filters when absent', async () => {
      await queries.findHistory({ ...baseQuery });

      expect(suggestions.where).not.toHaveBeenCalledWith(
        expect.objectContaining({ lifecycleState: expect.anything() }),
      );
      expect(suggestions.where).not.toHaveBeenCalledWith(
        expect.objectContaining({ type: expect.anything() }),
      );
    });

    it('returns the total alongside the rows', async () => {
      suggestions.aggregate.mockResolvedValue({ n: 42 });
      const result = await queries.findHistory({ ...baseQuery });

      expect(result.total).toBe(42);
      expect(result.rows).toEqual([]);
    });
  });
});
