/**
 * ChannelBinding aggregate: one Lucent user ↔ one platform identity.
 */

export interface ChannelBindingState {
  readonly id: string;
  readonly userId: string;
  readonly channel: string;
  readonly platformUserId: string;
  readonly platformConversationId: string | null;
  readonly conversationId: string | null;
  readonly enabled: boolean;
  readonly updatedAt: Date;
}

export interface ChannelPairingCodeState {
  readonly id: string;
  readonly userId: string;
  readonly channel: string;
  readonly code: string;
  readonly expiresAt: Date;
  readonly usedAt: Date | null;
}

export function pairingCodeUsable(
  row: ChannelPairingCodeState,
  now: Date,
  channel: string,
): boolean {
  if (row.usedAt != null) return false;
  if (row.expiresAt.getTime() <= now.getTime()) return false;
  if (row.channel.length > 0 && row.channel !== channel) return false;
  return true;
}
