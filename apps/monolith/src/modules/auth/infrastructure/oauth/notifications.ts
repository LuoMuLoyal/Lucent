import { Injectable, Logger } from '@nestjs/common';
import { I18nService } from 'nestjs-i18n';
import { resolveLocale } from '../../../../common/index.js';
import { PrismaService } from '../../../../prisma/index.js';

import { INotificationSender } from '../../../notifications/index.js';
import type { OidcProviderProfile } from '../../application/ports/oidc-provider.js';

/** Security notifications for auth events. */
@Injectable()
export class AuthNotificationService {
  private readonly logger = new Logger(AuthNotificationService.name);

  constructor(
    private readonly notificationsService: INotificationSender,
    private readonly i18n: I18nService,
    private readonly prisma: PrismaService,
  ) {}

  async notifyOAuthLogin(
    userId: string,
    profile: OidcProviderProfile,
    locale?: string,
  ): Promise<void> {
    const lang = await this.resolveUserLocale(userId, locale);
    await this.createBestEffort(userId, {
      type: 'oauth_login',
      title: this.i18n.t('notifications.oauth_login_title', { lang }),
      content: this.i18n.t('notifications.oauth_login_content', {
        lang,
        args: { provider: this.providerLabel(profile.provider, lang) },
      }),
      action: '/account',
    });
  }

  private async resolveUserLocale(
    userId: string,
    explicit?: string,
  ): Promise<string> {
    if (explicit != null && explicit.trim().length > 0) {
      return resolveLocale(explicit);
    }

    try {
      const user = await this.prisma.orm.User.where({ id: userId })
        .include('profile', (profile) => profile.select('locale'))
        .first();
      const stored = user?.profile?.locale;
      if (stored != null && stored.trim().length > 0) {
        return resolveLocale(stored);
      }
    } catch (error) {
      this.logger.warn(
        `Failed to read locale for auth notification (user=${userId}); defaulting: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }

    return resolveLocale(undefined);
  }

  private async createBestEffort(
    userId: string,
    dto: Parameters<INotificationSender['create']>[1],
  ): Promise<void> {
    try {
      const result = await this.notificationsService.create(userId, dto);
      if (result.isErr()) {
        this.logger.warn(
          `Failed to create auth notification for user ${userId}: ${result.error.code}`,
        );
      }
    } catch (error) {
      this.logger.warn(
        `Failed to create auth notification for user ${userId}: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
    }
  }

  private providerLabel(provider: string, locale: string): string {
    const key =
      provider === 'pocket-id'
        ? 'notifications.provider_pocket_id'
        : provider === 'logto'
          ? 'notifications.provider_logto'
          : null;
    if (key === null) return provider;
    const translated: string = this.i18n.t(key, { lang: locale });
    return translated === key ? provider : translated;
  }
}
