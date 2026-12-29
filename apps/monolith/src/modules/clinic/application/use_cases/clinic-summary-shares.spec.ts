import { createHash } from 'node:crypto';
import { DomainFailureException } from '../../../../common/result/domain-failure.exception.js';
import {
  ProductEventLogName,
  ProductEventLogResult,
  ProductEventLogSurface,
} from '../../../../common/contracts/prisma.js';
import type { ClinicSummaryShares } from '../ports/clinic-summary.js';
import type { ProductEventLogService } from '../../../product/index.js';
import { ShareService } from './clinic-summary-shares.js';

/**
 * Persisted-share store fake. Mirrors the generated `userClinicSummaryShare`
 * delegate's guarded semantics so tests exercise real filter behavior:
 * - `findFirst` honors tokenHash + revokedAt: null + expiresAt > now;
 * - `updateMany` honors id + revokedAt: null + expiresAt > now and reports
 *   `count: 0` when the row is missing / revoked / expired (no P2025).
 */
interface ShareRow {
  id: string;
  userId: string;
  tokenHash: string;
  eventId: string | null;
  dateFrom: Date | null;
  dateTo: Date | null;
  selectedFields: string[];
  expiresAt: Date;
  revokedAt: Date | null;
  firstAccessedAt: Date | null;
  lastAccessedAt: Date | null;
  accessCount: number;
  createdAt: Date;
}

type ShareStore = {
  /** The backing rows, exposed so the port adapter can resolve by id. */
  rows: ShareRow[];
  findFirst: vi.Mock;
  findMany: vi.Mock;
  create: vi.Mock;
  updateMany: vi.Mock;
};

function makeShareStore(rows: ShareRow[]): ShareStore {
  return {
    rows,
    findFirst: vi.fn(
      (args: {
        where: { tokenHash: string; revokedAt: null; expiresAt: { gt: Date } };
      }) => {
        const row = rows.find((r) => r.tokenHash === args.where.tokenHash);
        if (!row) return Promise.resolve(null);
        if (row.revokedAt !== null) return Promise.resolve(null);
        if (row.expiresAt.getTime() <= args.where.expiresAt.gt.getTime()) {
          return Promise.resolve(null);
        }
        return Promise.resolve(row);
      },
    ),
    findMany: vi.fn(
      (args: { where: { userId: string }; orderBy: { createdAt: 'desc' } }) => {
        const owned = rows
          .filter((r) => r.userId === args.where.userId)
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
        return Promise.resolve(owned);
      },
    ),
    create: vi.fn(),
    updateMany: vi.fn(
      (args: {
        where: {
          id: string;
          revokedAt?: null;
          expiresAt?: { gt: Date };
          userId?: string;
        };
      }) => {
        const row = rows.find((r) => r.id === args.where.id);
        if (!row) return Promise.resolve({ count: 0 });
        if (row.revokedAt !== null) return Promise.resolve({ count: 0 });
        const gt = args.where.expiresAt?.gt;
        if (gt && row.expiresAt.getTime() <= gt.getTime()) {
          return Promise.resolve({ count: 0 });
        }
        return Promise.resolve({ count: 1 });
      },
    ),
  };
}

/** Resolves the `create` delegate with a row built from the persisted data. */
function mockCreatedShare(shareStore: ShareStore): void {
  shareStore.create.mockImplementation(
    ({ data }: { data: Record<string, unknown> }) =>
      Promise.resolve({
        id: 'share-1',
        userId: 'user-1',
        createdAt: new Date(),
        revokedAt: null,
        firstAccessedAt: null,
        lastAccessedAt: null,
        accessCount: 0,
        ...data,
      }),
  );
}

/**
 * Exposes the in-memory store through the ClinicSummaryShares port.
 *
 * The store still backs the same rows, so the existing assertions on
 * store.findFirst / store.updateMany keep describing real behaviour: they
 * assert what the port implementation was asked to do, not a query shape the
 * use case invented.
 */
function toSharesPort(store: ShareStore): ClinicSummaryShares {
  return {
    create: (data) => store.create({ data }) as Promise<never>,
    findAccessibleByTokenHash: (tokenHash, at) =>
      store.findFirst({
        where: { tokenHash, revokedAt: null, expiresAt: { gt: at } },
      }) as never,
    findByTokenHash: (tokenHash) =>
      store.findFirst({ where: { tokenHash } }) as never,
    recordAccess: async (shareId, at) => {
      // One guarded write, then hand back the pre-increment snapshot; the use
      // case adds one to `accessCount` itself, exactly as it always did.
      const before = store.rows.find((row) => row.id === shareId) ?? null;
      const result = await store.updateMany({
        where: { id: shareId, revokedAt: null, expiresAt: { gt: at } },
        data: {
          accessCount: { increment: 1 },
          lastAccessedAt: at,
          ...(before?.firstAccessedAt == null ? { firstAccessedAt: at } : {}),
        },
      });
      if ((result as { count: number }).count === 0) return null;
      return before === null ? null : ({ ...before } as never);
    },
    listByUser: (userId) =>
      store.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
      }) as never,
    revoke: async (userId, shareId, at) => {
      const result = await store.updateMany({
        where: { id: shareId, userId },
        data: { revokedAt: at },
      });
      return (result as { count: number }).count > 0;
    },
  };
}

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

const validShareInput = {
  eventId: 'evt-1',
  selectedFields: ['event_overview', 'sleep', 'notes'],
};

describe('ShareService', () => {
  let service: ShareService;
  let shareStore: ShareStore;
  let emitServerEvent: vi.Mock;

  beforeEach(() => {
    shareStore = makeShareStore([]);
    emitServerEvent = vi.fn().mockResolvedValue(undefined);
    service = new ShareService(toSharesPort(shareStore), {
      emitServerEvent,
    } as unknown as ProductEventLogService);
  });

  describe('createShare', () => {
    it('returns the plaintext token exactly once and stores only its sha256 hash', async () => {
      mockCreatedShare(shareStore);

      const result = await service.createShare('user-1', validShareInput);

      expect(result.token).toBeDefined();
      expect(result.token).toHaveLength(43); // base64url of 32 random bytes
      expect(shareStore.create).toHaveBeenCalledTimes(1);
      const stored = (
        shareStore.create.mock.calls[0]![0] as {
          data: { tokenHash: string };
        }
      ).data;
      expect(stored.tokenHash).toBe(sha256(result.token));
      expect(stored.tokenHash).not.toBe(result.token);
    });

    it('returns a shaped result without tokenHash, userId or the token hash', async () => {
      mockCreatedShare(shareStore);

      const result = await service.createShare('user-1', validShareInput);

      expect(result.shareId).toBe('share-1');
      expect(result.expiresAt).toBeInstanceOf(Date);
      expect(result.scope).toEqual({
        eventId: 'evt-1',
        dateFrom: null,
        dateTo: null,
      });
      expect(result.selectedFields).toEqual([
        'event_overview',
        'sleep',
        'notes',
      ]);
      expect(result).not.toHaveProperty('tokenHash');
      expect(result).not.toHaveProperty('userId');
    });

    it('sets expiresAt from the default TTL and persists the scope', async () => {
      const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
      mockCreatedShare(shareStore);

      await service.createShare('user-1', validShareInput);

      const stored = (
        shareStore.create.mock.calls[0]![0] as {
          data: {
            expiresAt: Date;
            eventId: string | null;
            dateFrom: Date | null;
            dateTo: Date | null;
          };
        }
      ).data;
      expect(
        Math.abs(stored.expiresAt.getTime() - expiresAt.getTime()),
      ).toBeLessThan(5000);
      expect(stored.eventId).toBe('evt-1');
      expect(stored.dateFrom).toBeNull();
      expect(stored.dateTo).toBeNull();
    });

    it('persists a date range scope when no eventId is given', async () => {
      mockCreatedShare(shareStore);

      await service.createShare('user-1', {
        dateFrom: '2026-08-01',
        dateTo: '2026-08-07',
        selectedFields: ['water'],
      });

      const stored = (
        shareStore.create.mock.calls[0]![0] as {
          data: { eventId: string | null; dateFrom: Date; dateTo: Date };
        }
      ).data;
      expect(stored.eventId).toBeNull();
      expect(stored.dateFrom).toBeInstanceOf(Date);
      expect(stored.dateTo).toBeInstanceOf(Date);
    });

    it('dedupes duplicate selectedFields before persisting', async () => {
      mockCreatedShare(shareStore);

      await service.createShare('user-1', {
        eventId: 'evt-1',
        selectedFields: ['water', 'water', 'sleep', 'water'],
      });

      const stored = (
        shareStore.create.mock.calls[0]![0] as {
          data: { selectedFields: string[] };
        }
      ).data;
      expect(stored.selectedFields).toEqual(['water', 'sleep']);
    });

    it('rejects an empty selectedFields selection', async () => {
      await expect(
        service.createShare('user-1', {
          ...validShareInput,
          selectedFields: [],
        }),
      ).rejects.toBeInstanceOf(DomainFailureException);
      expect(shareStore.create).not.toHaveBeenCalled();
    });

    it('rejects an unknown selectedFields value', async () => {
      await expect(
        service.createShare('user-1', {
          ...validShareInput,
          selectedFields: ['event_overview', 'doctor_notes'],
        }),
      ).rejects.toBeInstanceOf(DomainFailureException);
      expect(shareStore.create).not.toHaveBeenCalled();
    });

    it('rejects a scope with both eventId and a date range', async () => {
      await expect(
        service.createShare('user-1', {
          eventId: 'evt-1',
          dateFrom: '2026-08-01',
          dateTo: '2026-08-07',
          selectedFields: ['water'],
        }),
      ).rejects.toBeInstanceOf(DomainFailureException);
    });

    it('rejects a scope with neither eventId nor a full date range', async () => {
      await expect(
        service.createShare('user-1', {
          selectedFields: ['water'],
        }),
      ).rejects.toBeInstanceOf(DomainFailureException);
      await expect(
        service.createShare('user-1', {
          dateFrom: '2026-08-01',
          selectedFields: ['water'],
        }),
      ).rejects.toBeInstanceOf(DomainFailureException);
      await expect(
        service.createShare('user-1', {
          dateTo: '2026-08-07',
          selectedFields: ['water'],
        }),
      ).rejects.toBeInstanceOf(DomainFailureException);
    });

    it('rejects an invalid date string', async () => {
      await expect(
        service.createShare('user-1', {
          dateFrom: 'not-a-date',
          dateTo: '2026-08-07',
          selectedFields: ['water'],
        }),
      ).rejects.toBeInstanceOf(DomainFailureException);
      expect(shareStore.create).not.toHaveBeenCalled();
    });

    it('rejects a date range where dateFrom is after dateTo', async () => {
      await expect(
        service.createShare('user-1', {
          dateFrom: '2026-08-07',
          dateTo: '2026-08-01',
          selectedFields: ['water'],
        }),
      ).rejects.toBeInstanceOf(DomainFailureException);
      expect(shareStore.create).not.toHaveBeenCalled();
    });
  });

  describe('getSharedSummaryByToken', () => {
    const makeValidRow = (overrides: Partial<ShareRow> = {}): ShareRow => ({
      id: 'share-1',
      userId: 'user-1',
      tokenHash: sha256('valid-token'),
      eventId: 'evt-1',
      dateFrom: null,
      dateTo: null,
      selectedFields: ['event_overview'],
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      revokedAt: null,
      firstAccessedAt: null,
      lastAccessedAt: null,
      accessCount: 0,
      createdAt: new Date(),
      ...overrides,
    });

    const makeService = (store: ShareStore): ShareService => {
      return new ShareService(toSharesPort(store), {
        emitServerEvent,
      } as unknown as ProductEventLogService);
    };

    it('looks up by the sha256 token hash', async () => {
      const store = makeShareStore([makeValidRow()]);
      service = makeService(store);

      await service.getSharedSummaryByToken('valid-token');

      expect(store.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            tokenHash: sha256('valid-token'),
            revokedAt: null,
            expiresAt: { gt: expect.any(Date) },
          }),
        }),
      );
    });

    it('returns null for an unknown token', async () => {
      const result = await service.getSharedSummaryByToken('missing-token');
      expect(result).toBeNull();
      expect(shareStore.updateMany).not.toHaveBeenCalled();
    });

    it('returns null for an expired share', async () => {
      const store = makeShareStore([
        makeValidRow({
          tokenHash: sha256('expired-token'),
          expiresAt: new Date(Date.now() - 1000),
        }),
      ]);
      service = makeService(store);

      const result = await service.getSharedSummaryByToken('expired-token');
      expect(result).toBeNull();
    });

    it('returns null for a revoked share even when another non-revoked copy exists', async () => {
      const store = makeShareStore([
        makeValidRow({
          tokenHash: sha256('revoked-token'),
          revokedAt: new Date('2026-08-12T00:00:00.000Z'),
        }),
        makeValidRow({
          id: 'share-dup',
          tokenHash: sha256('revoked-token'),
        }),
      ]);
      service = makeService(store);

      const result = await service.getSharedSummaryByToken('revoked-token');
      expect(result).toBeNull();
    });

    it('returns null and records no access when the share is revoked mid-flight', async () => {
      const store = makeShareStore([makeValidRow()]);
      // findFirst still resolves the row, but the guarded updateMany reports
      // count 0 — as if the share was revoked between read and write.
      store.updateMany.mockResolvedValue({ count: 0 });
      service = makeService(store);

      const result = await service.getSharedSummaryByToken('valid-token');

      expect(result).toBeNull();
      expect(store.updateMany).toHaveBeenCalledTimes(1);
    });

    it('atomically records the first access in one guarded updateMany call', async () => {
      const store = makeShareStore([makeValidRow()]);
      service = makeService(store);

      const result = await service.getSharedSummaryByToken('valid-token');

      expect(result).not.toBeNull();
      expect(store.updateMany).toHaveBeenCalledTimes(1);
      expect(store.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({
            id: 'share-1',
            revokedAt: null,
            expiresAt: { gt: expect.any(Date) },
          }),
          data: expect.objectContaining({
            accessCount: { increment: 1 },
            firstAccessedAt: expect.any(Date),
            lastAccessedAt: expect.any(Date),
          }),
        }),
      );
    });

    it('only refreshes lastAccessedAt on subsequent opens', async () => {
      const already = new Date('2026-08-13T10:00:00.000Z');
      const store = makeShareStore([
        makeValidRow({ firstAccessedAt: already, accessCount: 3 }),
      ]);
      service = makeService(store);

      await service.getSharedSummaryByToken('valid-token');

      expect(store.updateMany).toHaveBeenCalledTimes(1);
      const data = (
        store.updateMany.mock.calls[0]![0] as { data: Record<string, unknown> }
      ).data;
      expect(data['accessCount']).toEqual({ increment: 1 });
      expect(data['firstAccessedAt']).toBeUndefined();
      expect(data['lastAccessedAt']).toEqual(expect.any(Date));
    });

    it('returns a shaped read model without tokenHash or userId', async () => {
      const store = makeShareStore([makeValidRow()]);
      service = makeService(store);

      const result = await service.getSharedSummaryByToken('valid-token');

      expect(result).not.toBeNull();
      expect(result).toMatchObject({
        shareId: 'share-1',
        scope: { eventId: 'evt-1', dateFrom: null, dateTo: null },
        selectedFields: ['event_overview'],
        revokedAt: null,
        firstAccessedAt: null,
        lastAccessedAt: null,
        accessCount: 1, // pre-update 0 + the recorded increment
      });
      expect(result!.expiresAt).toBeInstanceOf(Date);
      expect(result).not.toHaveProperty('tokenHash');
      expect(result).not.toHaveProperty('userId');
    });
  });

  describe('listSharesForUser', () => {
    const makeRow = (overrides: Partial<ShareRow> = {}): ShareRow => ({
      id: 'share-1',
      userId: 'user-1',
      tokenHash: sha256('token-1'),
      eventId: 'evt-1',
      dateFrom: null,
      dateTo: null,
      selectedFields: ['event_overview'],
      expiresAt: new Date('2026-08-21T00:00:00.000Z'),
      revokedAt: null,
      firstAccessedAt: null,
      lastAccessedAt: null,
      accessCount: 0,
      createdAt: new Date('2026-08-14T08:00:00.000Z'),
      ...overrides,
    });

    const makeService = (store: ShareStore): ShareService => {
      return new ShareService(toSharesPort(store), {
        emitServerEvent,
      } as unknown as ProductEventLogService);
    };

    it('queries with the userId scope and createdAt desc ordering', async () => {
      const store = makeShareStore([]);
      service = makeService(store);

      await service.listSharesForUser('user-1');

      expect(store.findMany).toHaveBeenCalledWith({
        where: { userId: 'user-1' },
        orderBy: { createdAt: 'desc' },
      });
    });

    it('returns only the caller shares, newest first, revoked shares included', async () => {
      const store = makeShareStore([
        makeRow({
          id: 'share-old',
          createdAt: new Date('2026-08-01T00:00:00.000Z'),
        }),
        makeRow({
          id: 'share-revoked',
          createdAt: new Date('2026-08-10T00:00:00.000Z'),
          revokedAt: new Date('2026-08-12T00:00:00.000Z'),
        }),
        makeRow({
          id: 'share-new',
          createdAt: new Date('2026-08-14T08:00:00.000Z'),
        }),
        // Foreign share — must never appear in the caller's list.
        makeRow({
          id: 'share-foreign',
          userId: 'user-2',
          createdAt: new Date('2026-08-14T09:00:00.000Z'),
        }),
      ]);
      service = makeService(store);

      const result = await service.listSharesForUser('user-1');

      expect(result.map((s) => s.id)).toEqual([
        'share-new',
        'share-revoked',
        'share-old',
      ]);
      expect(result[1]?.revokedAt).toEqual(
        new Date('2026-08-12T00:00:00.000Z'),
      );
    });

    it('returns an empty list for a user with no shares', async () => {
      const store = makeShareStore([makeRow({ userId: 'user-2' })]);
      service = makeService(store);

      const result = await service.listSharesForUser('user-1');

      expect(result).toEqual([]);
    });

    it('returns a shaped list item without tokenHash, token or userId', async () => {
      const store = makeShareStore([
        makeRow({
          accessCount: 3,
          firstAccessedAt: new Date('2026-08-15T00:00:00.000Z'),
          lastAccessedAt: new Date('2026-08-16T12:00:00.000Z'),
        }),
      ]);
      service = makeService(store);

      const [item] = await service.listSharesForUser('user-1');

      expect(item).toMatchObject({
        id: 'share-1',
        createdAt: new Date('2026-08-14T08:00:00.000Z'),
        expiresAt: new Date('2026-08-21T00:00:00.000Z'),
        revokedAt: null,
        accessCount: 3,
        firstAccessedAt: new Date('2026-08-15T00:00:00.000Z'),
        lastAccessedAt: new Date('2026-08-16T12:00:00.000Z'),
        scope: { eventId: 'evt-1', dateFrom: null, dateTo: null },
        selectedFields: ['event_overview'],
      });
      expect(item).not.toHaveProperty('tokenHash');
      expect(item).not.toHaveProperty('token');
      expect(item).not.toHaveProperty('userId');
    });
  });

  describe('revokeShare', () => {
    it('revokes when the caller owns the share', async () => {
      shareStore.updateMany.mockResolvedValue({ count: 1 });

      const result = await service.revokeShare('user-1', 'share-1');

      expect(result).toBe(true);
      expect(shareStore.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'share-1', userId: 'user-1' },
          data: { revokedAt: expect.any(Date) },
        }),
      );
    });

    it('does not revoke a share owned by another user', async () => {
      shareStore.updateMany.mockResolvedValue({ count: 0 });

      const result = await service.revokeShare('other-user', 'share-1');

      expect(result).toBe(false);
      const where = (
        shareStore.updateMany.mock.calls[0]![0] as {
          where: { id: string; userId: string };
        }
      ).where;
      expect(where).toEqual({ id: 'share-1', userId: 'other-user' });
    });

    it('returns false for an unknown shareId', async () => {
      shareStore.updateMany.mockResolvedValue({ count: 0 });

      const result = await service.revokeShare('user-1', 'no-such-share');

      expect(result).toBe(false);
    });
  });

  describe('product event emission', () => {
    it('emits visit_summary_share_created after a successful createShare', async () => {
      mockCreatedShare(shareStore);

      await service.createShare('user-1', validShareInput);

      expect(emitServerEvent).toHaveBeenCalledTimes(1);
      expect(emitServerEvent).toHaveBeenCalledWith('user-1', {
        name: ProductEventLogName.visit_summary_share_created,
        surface: ProductEventLogSurface.review,
        result: ProductEventLogResult.success,
        clientEventId: 'server-share-created-share-1',
      });
    });

    it('emits no product event when the share insert fails', async () => {
      shareStore.create.mockRejectedValue(new Error('write failed'));

      await expect(
        service.createShare('user-1', validShareInput),
      ).rejects.toThrow('write failed');
      expect(emitServerEvent).not.toHaveBeenCalled();
    });

    it('emits visit_summary_share_revoked only when a real revocation happened', async () => {
      shareStore.updateMany.mockResolvedValue({ count: 1 });

      const revoked = await service.revokeShare('user-1', 'share-1');

      expect(revoked).toBe(true);
      expect(emitServerEvent).toHaveBeenCalledTimes(1);
      expect(emitServerEvent).toHaveBeenCalledWith('user-1', {
        name: ProductEventLogName.visit_summary_share_revoked,
        surface: ProductEventLogSurface.review,
        result: ProductEventLogResult.success,
        clientEventId: 'server-share-revoked-share-1',
      });
    });

    it('emits no product event when revoke matches nothing', async () => {
      shareStore.updateMany.mockResolvedValue({ count: 0 });

      const revoked = await service.revokeShare('other-user', 'share-1');

      expect(revoked).toBe(false);
      expect(emitServerEvent).not.toHaveBeenCalled();
    });

    it('does not emit the open event here — single emission lives in ClinicSummaryService.getSharedSummary', async () => {
      const store = makeShareStore([
        {
          id: 'share-1',
          userId: 'user-1',
          tokenHash: sha256('valid-token'),
          eventId: 'evt-1',
          dateFrom: null,
          dateTo: null,
          selectedFields: ['event_overview'],
          expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
          revokedAt: null,
          firstAccessedAt: null,
          lastAccessedAt: null,
          accessCount: 0,
          createdAt: new Date(),
        },
      ]);
      const openService = new ShareService(toSharesPort(store), {
        emitServerEvent,
      } as unknown as ProductEventLogService);

      const result = await openService.getSharedSummaryByToken('valid-token');

      expect(result).not.toBeNull();
      expect(emitServerEvent).not.toHaveBeenCalled();
    });
  });
});
