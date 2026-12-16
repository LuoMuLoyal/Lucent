import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ConfigKey } from '../../config/env/config-keys.enum.js';
import { EnvKey } from '../../config/env/env-keys.enum.js';
import type { JpushConfig } from '../../config/services/jpush.config.js';
import { resolvePushProviderId } from '../../config/services/push-selection.js';
import { PrismaModule } from '../../prisma/index.js';
import { NotificationsService } from './application/services/notifications.js';
import { JpushPushProvider } from './adapters/push/jpush.js';
import { LogPushProvider } from './adapters/push/log-push.js';
import { NonePushProvider } from './adapters/push/none-push.js';
import { PushDeliveryService } from './application/services/push-delivery.js';
import { NotificationsController } from './adapters/http/notifications.controller.js';
import { INotificationSender } from './application/ports/notification-sender.js';
import type { PushProvider } from './application/ports/push-provider.js';
import { Notifications } from './application/ports/notifications.js';
import { PrismaNotifications } from './infrastructure/persistence/notifications.js';

@Module({
  imports: [PrismaModule],
  controllers: [NotificationsController],
  providers: [
    PrismaNotifications,
    { provide: Notifications, useExisting: PrismaNotifications },
    NotificationsService,
    { provide: INotificationSender, useExisting: NotificationsService },
    {
      provide: PushDeliveryService,
      useFactory: (configService: ConfigService) => {
        const selected = resolvePushProviderId({
          [EnvKey.PUSH_PROVIDER]: configService.get<string>(
            EnvKey.PUSH_PROVIDER,
          ),
          [EnvKey.JPUSH_ENABLED]: configService.get<string>(
            EnvKey.JPUSH_ENABLED,
          ),
        });
        let provider: PushProvider;
        if (selected === 'jpush') {
          provider = new JpushPushProvider(
            configService.getOrThrow<JpushConfig>(ConfigKey.Jpush),
            configService.get<string>('NODE_ENV') ?? 'development',
          );
        } else if (selected === 'log') {
          provider = new LogPushProvider();
        } else {
          provider = new NonePushProvider();
        }
        return new PushDeliveryService(provider);
      },
      inject: [ConfigService],
    },
  ],
  exports: [NotificationsService, PushDeliveryService, INotificationSender],
})
export class NotificationsModule {}
