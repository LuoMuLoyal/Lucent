/**
 * Outbound mail delivery. Bound by `MAIL_DRIVER` in `MailModule`
 * (`log` | `smtp`). Extra drivers (SES / Resend) plug in here.
 */
export abstract class MailTransportPort {
  abstract send(to: string, subject: string, html: string): Promise<void>;
}
