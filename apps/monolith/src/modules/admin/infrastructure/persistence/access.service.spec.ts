import { AdminRole } from '../../../../common/contracts/prisma.js';
import type { PrismaService } from '../../../../prisma/index.js';
import { AdminAccessService } from './access.service.js';

function buildAdminUsers() {
  const collection = {
    where: vi.fn(),
    select: vi.fn(),
    include: vi.fn(),
    first: vi.fn(),
  };
  collection.where.mockReturnValue(collection);
  collection.select.mockReturnValue(collection);
  collection.include.mockReturnValue(collection);
  return collection;
}

describe('AdminAccessService', () => {
  let adminUsers: ReturnType<typeof buildAdminUsers>;
  let service: AdminAccessService;

  beforeEach(() => {
    adminUsers = buildAdminUsers();
    service = new AdminAccessService({
      orm: { AdminUser: adminUsers },
    } as unknown as PrismaService);
  });

  it('returns the current admin identity with server-derived permissions', async () => {
    adminUsers.first.mockResolvedValue({
      role: AdminRole.EDITOR,
      user: {
        id: 'user-1',
        email: 'editor@example.com',
        nickname: 'Editor',
        avatar: null,
      },
    });

    await expect(service.getIdentity('user-1')).resolves.toEqual({
      id: 'user-1',
      email: 'editor@example.com',
      nickname: 'Editor',
      avatar: null,
      role: AdminRole.EDITOR,
      permissions: ['content:read', 'content:write'],
    });
    expect(adminUsers.where).toHaveBeenCalledWith({ userId: 'user-1' });
    expect(adminUsers.select).toHaveBeenCalledWith('role');
    expect(adminUsers.include).toHaveBeenCalledWith(
      'user',
      expect.any(Function),
    );
  });

  it('returns null if the admin role was revoked', async () => {
    adminUsers.first.mockResolvedValue(null);

    await expect(service.getIdentity('user-1')).resolves.toBeNull();
  });
});
