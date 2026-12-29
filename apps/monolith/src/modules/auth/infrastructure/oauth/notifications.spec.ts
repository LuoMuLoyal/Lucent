import { okAsync } from '../../../../common/result/index.js';
import { makeTestI18n } from '../../../../common/tests/test-i18n.js';
import type { I18nService } from 'nestjs-i18n';
import type { NotificationsService } from '../../../notifications/index.js';
import { AuthNotificationService } from './notifications.js';

const i18n = makeTestI18n() as unknown as I18nService;

describe('AuthNotificationService', () => {
  let service: AuthNotificationService;
  let notificationsService: { create: ReturnType<typeof vi.fn> };
  let prisma: {
    orm: {
      User: {
        where: ReturnType<typeof vi.fn>;
        include: ReturnType<typeof vi.fn>;
        first: ReturnType<typeof vi.fn>;
      };
    };
  };

  function buildUserOrm(first: ReturnType<typeof vi.fn>) {
    const user = {
      where: vi.fn(),
      include: vi.fn(),
      first,
    };
    user.where.mockReturnValue(user);
    user.include.mockReturnValue(user);
    return user;
  }

  function build(locale: string | null = null): AuthNotificationService {
    prisma = {
      orm: {
        User: buildUserOrm(vi.fn().mockResolvedValue({ profile: { locale } })),
      },
    };
    return new AuthNotificationService(
      notificationsService as unknown as NotificationsService,
      i18n,
      prisma as never,
    );
  }

  beforeEach(() => {
    notificationsService = {
      create: vi.fn().mockReturnValue(okAsync({} as never)),
    };
    service = build();
  });

  it('creates a notification with the localized OIDC provider label', async () => {
    await service.notifyOAuthLogin(
      'user-1',
      { provider: 'pocket-id', providerUserId: 'sub-1' },
      'zh-CN',
    );

    expect(notificationsService.create).toHaveBeenCalledWith(
      'user-1',
      expect.objectContaining({
        type: 'oauth_login',
        content: expect.stringContaining('Pocket ID'),
        action: '/account',
      }),
    );
  });

  it('uses an English provider label for an English locale', async () => {
    await service.notifyOAuthLogin(
      'user-1',
      { provider: 'logto', providerUserId: 'sub-1' },
      'en',
    );

    expect(notificationsService.create).toHaveBeenCalledWith(
      'user-1',
      expect.objectContaining({
        type: 'oauth_login',
        content: expect.stringContaining('Logto'),
      }),
    );
  });
});
