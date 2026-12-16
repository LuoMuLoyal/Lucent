import { Injectable, Logger } from '@nestjs/common';
import { MailTransportPort } from './transport.port.js';

@Injectable()
export class LogMailTransport extends MailTransportPort {
  private readonly logger = new Logger(LogMailTransport.name);

  send(to: string, subject: string, html: string): Promise<void> {
    this.logger.log(`[MAIL] To: ${to} | Subject: ${subject}`);
    this.logger.log(`[MAIL] Body: ${html}`);
    return Promise.resolve();
  }
}
