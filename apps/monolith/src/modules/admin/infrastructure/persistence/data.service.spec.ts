import { okAsync } from '../../../../common/result/index.js';
import type { PrismaService } from '../../../../prisma/index.js';
import type { AuditLogService } from '../../../audit-log/index.js';
import { getAdminResource } from '../../constants/resource-registry.js';
import { AdminDataService } from './data.service.js';

function buildCollection() {
  const collection = {
    where: vi.fn(),
    orderBy: vi.fn(),
    offset: vi.fn(),
    limit: vi.fn(),
    first: vi.fn(),
    all: vi.fn(),
    create: vi.fn(),
    updateFirst: vi.fn(),
    deleteAndCount: vi.fn(),
    aggregate: vi.fn(),
  };
  collection.where.mockReturnValue(collection);
  collection.orderBy.mockReturnValue(collection);
  collection.offset.mockReturnValue(collection);
  collection.limit.mockReturnValue(collection);
  return collection;
}

// Writes are exercised against a writable resource; `users` is read-only in
// the registry now (writes go through the owner-backed lifecycle endpoints).
const writable = {
  ...getAdminResource('users')!,
  key: 'users',
  readOnly: false,
  writableFields: ['email', 'nickname'],
};
const users = getAdminResource('users')!;
const userSessions = getAdminResource('user-sessions')!;
const userSettings = getAdminResource('settings')!;
const auditLogs = getAdminResource('audit-logs')!;

describe('AdminDataService', () => {
  function buildService() {
    const user = buildCollection();
    const userSession = buildCollection();
    const userSetting = buildCollection();
    const prisma = {
      orm: { User: user, UserSession: userSession, UserSetting: userSetting },
    } as unknown as PrismaService;
    const audit = { log: vi.fn().mockReturnValue(okAsync(undefined)) };
    const service = new AdminDataService(
      prisma,
      audit as unknown as AuditLogService,
    );
    return { service, user, userSession, userSetting, audit };
  }

  describe('list', () => {
    it('injects the soft-delete filter and paginates', async () => {
      const { service, user } = buildService();
      user.all.mockResolvedValue([{ id: 'u1' }]);
      user.aggregate.mockResolvedValue({ n: 1 });

      const page = await service.list(users, { page: 2, limit: 10, order: 'desc' });

      expect(user.where).toHaveBeenCalledWith({ deletedAt: null });
      expect(user.orderBy).toHaveBeenCalledWith(expect.any(Function));
      expect(user.offset).toHaveBeenCalledWith(10);
      expect(user.limit).toHaveBeenCalledWith(10);
      expect(user.aggregate).toHaveBeenCalled();
      expect(page).toEqual({
        items: [{ id: 'u1' }],
        total: 1,
        page: 2,
        limit: 10,
      });
    });

    it('adds a case-insensitive search across search fields', async () => {
      const { service, user } = buildService();
      user.all.mockResolvedValue([]);
      user.aggregate.mockResolvedValue({ n: 0 });

      await service.list(users, { page: 1, limit: 25, order: 'desc', q: 'ada' });

      const filter = user.where.mock.calls.find(
        (call) => typeof call[0] === 'function',
      )?.[0] as ((row: unknown) => unknown) | undefined;
      expect(filter).toBeDefined();
      const emailIlike = vi.fn(() => ({ toWhereExpr: () => ({}) }));
      const nicknameIlike = vi.fn(() => ({ toWhereExpr: () => ({}) }));
      filter?.({
        email: { ilike: emailIlike },
        nickname: { ilike: nicknameIlike },
      });
      expect(emailIlike).toHaveBeenCalledWith('%ada%');
      expect(nicknameIlike).toHaveBeenCalledWith('%ada%');
    });

    it('filters by userId only when the resource exposes it', async () => {
      const { service, user, userSession } = buildService();
      userSession.all.mockResolvedValue([]);
      userSession.aggregate.mockResolvedValue({ n: 0 });
      user.all.mockResolvedValue([]);
      user.aggregate.mockResolvedValue({ n: 0 });

      await service.list(userSessions, {
        page: 1,
        limit: 25,
        order: 'desc',
        userId: '00000000-0000-0000-0000-000000000000',
      });
      expect(userSession.where).toHaveBeenCalledWith({
        userId: '00000000-0000-0000-0000-000000000000',
      });

      await service.list(users, {
        page: 1,
        limit: 25,
        order: 'desc',
        userId: '00000000-0000-0000-0000-000000000000',
      });
      expect(user.where).not.toHaveBeenCalledWith({
        userId: '00000000-0000-0000-0000-000000000000',
      });
    });

    it('omits sensitive columns from rows', async () => {
      const { service, userSession } = buildService();
      userSession.all.mockResolvedValue([
        { id: 's1', refreshTokenHash: 'secret', deviceName: 'phone' },
      ]);
      userSession.aggregate.mockResolvedValue({ n: 1 });

      const page = await service.list(userSessions, {
        page: 1,
        limit: 25,
        order: 'desc',
      });

      expect(page.items).toEqual([{ id: 's1', deviceName: 'phone' }]);
      expect(page.items[0]).not.toHaveProperty('refreshTokenHash');
    });

    it('rejects an unsortable field', async () => {
      const { service } = buildService();
      await expect(
        service.list(users, {
          page: 1,
          limit: 25,
          order: 'desc',
          sort: 'password',
        }),
      ).rejects.toMatchObject({ status: 400 });
    });
  });

  describe('getOne', () => {
    it('returns null when nothing matches', async () => {
      const { service, user } = buildService();
      user.first.mockResolvedValue(null);
      await expect(service.getOne(users, 'missing')).resolves.toBeNull();
      expect(user.where).toHaveBeenCalledWith({ id: 'missing' });
      expect(user.where).toHaveBeenCalledWith({ deletedAt: null });
    });

    it('sanitizes the row it returns', async () => {
      const { service, userSession } = buildService();
      userSession.first.mockResolvedValue({
        id: 's1',
        refreshTokenHash: 'x',
      });
      await expect(service.getOne(userSessions, 's1')).resolves.toEqual({
        id: 's1',
      });
    });
  });

  describe('create', () => {
    it('filters to the writable allowlist and audits field names', async () => {
      const { service, user, audit } = buildService();
      user.create.mockResolvedValue({ id: 'u1', nickname: 'ada' });

      await expect(
        service.create('actor-1', writable, { nickname: 'ada' }),
      ).resolves.toEqual({ id: 'u1', nickname: 'ada' });
      expect(user.create).toHaveBeenCalledWith({ nickname: 'ada' });
      expect(audit.log).toHaveBeenCalledWith(
        expect.objectContaining({
          userId: 'actor-1',
          action: 'admin.data.create',
          resourceType: 'users',
          resourceId: 'u1',
          metadata: { fields: ['id', 'nickname'] },
        }),
      );
    });

    it('rejects an undeclared column', async () => {
      const { service, user } = buildService();
      await expect(
        service.create('actor-1', writable, { height: 180 }),
      ).rejects.toMatchObject({ status: 400 });
      expect(user.create).not.toHaveBeenCalled();
    });

    it('rejects an omitted sensitive column', async () => {
      const { service } = buildService();
      // A writable resource with a sensitive column: writes must still refuse
      // the omitted field before it reaches the delegate.
      const writableWithSecret = {
        ...writable,
        key: 'user-sessions',
        omitFields: ['refreshTokenHash'],
      };
      await expect(
        service.create('actor-1', writableWithSecret, {
          refreshTokenHash: 'x',
        }),
      ).rejects.toMatchObject({ status: 400 });
    });

    it('rejects an empty body', async () => {
      const { service } = buildService();
      await expect(service.create('actor-1', writable, {})).rejects.toMatchObject({
        status: 400,
      });
    });

    it('refuses read-only resources', async () => {
      const { service } = buildService();
      await expect(
        service.create('actor-1', auditLogs, { action: 'x' }),
      ).rejects.toMatchObject({ status: 403 });
    });

    it('translates a unique-constraint violation into a conflict', async () => {
      const { service, user } = buildService();
      user.create.mockRejectedValue({ sqlState: '23505' });
      await expect(
        service.create('actor-1', writable, { email: 'ada@example.com' }),
      ).rejects.toMatchObject({ status: 409 });
    });
  });

  describe('update', () => {
    it('returns null when the row is missing', async () => {
      const { service, user, audit } = buildService();
      user.first.mockResolvedValue(null);
      await expect(
        service.update('actor-1', writable, 'missing', { nickname: 'x' }),
      ).resolves.toBeNull();
      expect(user.updateFirst).not.toHaveBeenCalled();
      expect(audit.log).not.toHaveBeenCalled();
    });

    it('updates by the resource id field', async () => {
      const { service, user } = buildService();
      user.first.mockResolvedValue({ id: 'u1' });
      user.updateFirst.mockResolvedValue({ id: 'u1', nickname: 'new' });

      await expect(
        service.update('actor-1', writable, 'u1', { nickname: 'new' }),
      ).resolves.toEqual({ id: 'u1', nickname: 'new' });
      expect(user.where).toHaveBeenCalledWith({ id: 'u1' });
      expect(user.updateFirst).toHaveBeenCalledWith({ nickname: 'new' });
    });
  });

  describe('remove', () => {
    it('soft-deletes a soft-delete table', async () => {
      const { service, user } = buildService();
      user.first.mockResolvedValue({ id: 'u1' });
      user.updateFirst.mockResolvedValue({ id: 'u1' });

      await expect(service.remove('actor-1', writable, 'u1')).resolves.toBe(true);
      expect(user.deleteAndCount).not.toHaveBeenCalled();
      expect(user.where).toHaveBeenCalledWith({ id: 'u1' });
      expect(user.updateFirst).toHaveBeenCalledWith({
        deletedAt: expect.any(Date),
      });
    });

    it('hard-deletes other tables', async () => {
      const { service, userSetting } = buildService();
      userSetting.first.mockResolvedValue({ id: 's1' });
      userSetting.deleteAndCount.mockResolvedValue(1);

      await expect(
        service.remove('actor-1', userSettings, 's1'),
      ).resolves.toBe(true);
      expect(userSetting.where).toHaveBeenCalledWith({ id: 's1' });
      expect(userSetting.deleteAndCount).toHaveBeenCalled();
    });

    it('returns false when the row is missing', async () => {
      const { service, user } = buildService();
      user.first.mockResolvedValue(null);
      await expect(service.remove('actor-1', writable, 'missing')).resolves.toBe(
        false,
      );
    });

    it('refuses read-only resources', async () => {
      const { service } = buildService();
      await expect(
        service.remove('actor-1', auditLogs, 'a1'),
      ).rejects.toMatchObject({ status: 403 });
    });
  });

  describe('unknown model', () => {
    it('rejects a registry entry Prisma does not expose', async () => {
      const { service } = buildService();
      const rogue = { ...users, model: 'ghost' };
      await expect(
        service.list(rogue, { page: 1, limit: 25, order: 'desc' }),
      ).rejects.toMatchObject({ status: 400 });
    });
  });
});
