import { Inject, Injectable } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import { mailConfig } from '../config/services/mail.config.js';
import { LogMailTransport } from './log.transport.js';
import { SmtpMailTransport } from './smtp.transport.js';
import { MailTransportPort } from './transport.port.js';

/**
 * Facade for tests and legacy injectors. Runtime wiring prefers
 * {@link MailTransportPort} from `MailModule`.
 */
@Injectable()
export class MailTransportService extends MailTransportPort {
  private readonly delegate: MailTransportPort;

  constructor(
    @Inject(mailConfig.KEY)
    config: ConfigType<typeof mailConfig>,
  ) {
    super();
    this.delegate =
      config.driver === 'smtp'
        ? new SmtpMailTransport(config)
        : new LogMailTransport();
  }

  send(to: string, subject: string, html: string): Promise<void> {
    return this.delegate.send(to, subject, html);
  }
}
