import { Inject, Injectable, Logger } from '@nestjs/common';
import type { ConfigType } from '@nestjs/config';
import * as nodemailer from 'nodemailer';
import type { Transporter } from 'nodemailer';
import { mailConfig } from '../config/services/mail.config.js';
import { MailTransportPort } from './transport.port.js';

const SMTP_IMPLICIT_TLS_PORT = 465;

@Injectable()
export class SmtpMailTransport extends MailTransportPort {
  private readonly logger = new Logger(SmtpMailTransport.name);
  private readonly transporter: Transporter | null;

  constructor(
    @Inject(mailConfig.KEY)
    private readonly config: ConfigType<typeof mailConfig>,
  ) {
    super();
    this.transporter = nodemailer.createTransport({
      host: this.config.host,
      port: this.config.port,
      secure: this.config.port === SMTP_IMPLICIT_TLS_PORT,
      auth: {
        user: this.config.user,
        pass: this.config.pass,
      },
    });
  }

  async send(to: string, subject: string, html: string): Promise<void> {
    if (!this.transporter) {
      throw new Error('Mail transporter not initialized');
    }
    await this.transporter.sendMail({
      from: this.config.from,
      to,
      subject,
      html,
    });
    this.logger.log(`Email sent to ${to} (subject: ${subject})`);
  }
}
