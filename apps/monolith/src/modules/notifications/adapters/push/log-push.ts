import { Injectable, Logger } from '@nestjs/common';
import type {
  PushMessage,
  PushProvider,
} from '../../application/ports/push-provider.js';

/**
 * Self-host / dev push sink: records delivery intent without calling a vendor.
 * `isConfigured` is true so callers treat the channel as available.
 */
@Injectable()
export class LogPushProvider implements PushProvider {
  private readonly logger = new Logger(LogPushProvider.name);
  readonly isConfigured = true;

  send(aliases: string[], message: PushMessage): Promise<void> {
    if (aliases.length === 0) {
      return Promise.resolve();
    }
    this.logger.log(
      `push(log): aliases=${String(aliases.length)} title=${JSON.stringify(message.title)}`,
    );
    return Promise.resolve();
  }
}
