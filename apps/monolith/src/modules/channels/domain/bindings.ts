import type {
  ChannelBindingState,
  ChannelPairingCodeState,
} from './binding.js';

/**
 * Persistence port for channel bindings and pairing codes.
 * Domain owns the abstract class; infrastructure implements it.
 */
export abstract class BindingRepository {
  abstract findByPlatform(
    channel: string,
    platformUserId: string,
  ): Promise<ChannelBindingState | null>;

  abstract findByUser(userId: string): Promise<ChannelBindingState[]>;

  abstract findById(
    userId: string,
    bindingId: string,
  ): Promise<ChannelBindingState | null>;

  abstract create(input: {
    userId: string;
    channel: string;
    platformUserId: string;
    platformConversationId: string | null;
  }): Promise<ChannelBindingState>;

  abstract updateConversation(
    bindingId: string,
    conversationId: string,
    platformConversationId: string | null,
  ): Promise<ChannelBindingState>;

  abstract delete(userId: string, bindingId: string): Promise<boolean>;

  abstract createPairingCode(input: {
    userId: string;
    channel: string;
    code: string;
    expiresAt: Date;
  }): Promise<ChannelPairingCodeState>;

  abstract findUsablePairingCode(
    code: string,
  ): Promise<ChannelPairingCodeState | null>;

  abstract markPairingUsed(id: string, usedAt: Date): Promise<void>;
}
