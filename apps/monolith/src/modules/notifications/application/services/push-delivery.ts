import { Injectable, Logger } from '@nestjs/common';
import type { PushMessage, PushProvider } from '../ports/push-provider.js';

/** Push notification payload. */
export type PushPayload = PushMessage;

export type PushFailureCode = 'push_not_configured' | 'push_failed';

/**
 * Push 发送结果（永不 reject）。
 *
 * - `sent: true`：provider 发送成功；
 * - `sent: false`：未配置或发送失败。`errorCode` 区分机器语义；
 *   `errorMessage` 为人话（审计行与运维面展示）。
 */
export interface PushSendResult {
  sent: boolean;
  errorCode?: PushFailureCode;
  errorMessage?: string;
}

/**
 * Sends push notifications to a user's JPush alias.
 *
 * Delivery is best-effort: provider failures are logged and do not block the
 * in-app notification flow. When the push provider is not configured,
 * `sendToUser` resolves with `errorCode: 'push_not_configured'` and a clear
 * human `errorMessage`.
 */
@Injectable()
export class PushDeliveryService {
  private readonly logger = new Logger(PushDeliveryService.name);

  constructor(private readonly provider: PushProvider) {}

  /**
   * Sends a push notification to the given user's JPush alias.
   *
   * Returns the send outcome instead of throwing — callers persist the result
   * as a delivery audit row (see ADR-0013).
   */
  async sendToUser(
    userId: string,
    payload: PushPayload,
  ): Promise<PushSendResult> {
    if (!this.provider.isConfigured) {
      const errorMessage =
        'Push notifications are not configured on this deployment (PUSH_PROVIDER=none or credentials missing).';
      this.logger.debug(
        `Push delivery skipped: ${errorMessage} userId=${userId}`,
      );
      return {
        sent: false,
        errorCode: 'push_not_configured',
        errorMessage,
      };
    }

    try {
      await this.provider.send([userId], payload);
      return { sent: true };
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Push delivery failed for user ${userId}: ${message}`);
      return {
        sent: false,
        errorCode: 'push_failed',
        errorMessage: message,
      };
    }
  }
}
