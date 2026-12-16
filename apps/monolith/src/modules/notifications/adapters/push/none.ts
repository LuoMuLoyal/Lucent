import { Injectable } from '@nestjs/common';
import type {
  PushMessage,
  PushProvider,
} from '../../application/ports/push-provider.js';

/** Push disabled: never configured, never sends. */
@Injectable()
export class NonePushProvider implements PushProvider {
  readonly isConfigured = false;

  send(_aliases: string[], _message: PushMessage): Promise<void> {
    return Promise.resolve();
  }
}
