import { Global, Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import type { ConfigType } from '@nestjs/config';
import { mailConfig } from '../config/services/mail.config.js';
import { LogMailTransport } from './log.transport.js';
import { MailQueueService } from './queue.service.js';
import { MailService } from './mail.service.js';
import { MailTransportPort } from './transport.port.js';
import { MailTransportService } from './transport.service.js';
import { SmtpMailTransport } from './smtp.transport.js';

@Global()
@Module({
  imports: [ConfigModule.forFeature(mailConfig)],
  providers: [
    {
      provide: MailTransportPort,
      useFactory: (config: ConfigType<typeof mailConfig>): MailTransportPort =>
        config.driver === 'smtp'
          ? new SmtpMailTransport(config)
          : new LogMailTransport(),
      inject: [mailConfig.KEY],
    },
    {
      provide: MailTransportService,
      useExisting: MailTransportPort,
    },
    MailQueueService,
    MailService,
  ],
  exports: [MailService, MailTransportPort],
})
export class MailModule {}
