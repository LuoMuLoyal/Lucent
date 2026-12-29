import { Injectable } from '@nestjs/common';
import { randomBytes } from 'node:crypto';

import {
  createDomainFailure,
  errAsync,
  fromPromise,
  okAsync,
  type DomainFailure,
  type ResultAsync,
} from '../../../../common/result/index.js';
import { pairingCodeUsable } from '../../domain/binding.js';
import { BindingRepository } from '../../domain/bindings.js';
import { isKnownChannel } from '../../domain/directory.js';

const PAIRING_TTL_MS = 600_000;
const PAIRING_CODE_BYTES = 4;

export type ResolveOutcome =
  | {
      bound: true;
      bindingId: string;
      userId: string;
      conversationId: string | null;
      channel: string;
      platformUserId: string;
    }
  | {
      bound: false;
      reason: 'unbound' | 'disabled' | 'unknown_channel' | 'invalid_pairing';
    };

function settled<T>(promise: Promise<T>): ResultAsync<T, DomainFailure> {
  return fromPromise(promise, (error: unknown): never => {
    throw error;
  });
}

function validation(detail: string): DomainFailure {
  return createDomainFailure({
    kind: 'validation',
    code: 'VALIDATION_FAILED',
    detail,
  });
}

@Injectable()
export class ChannelBindings {
  constructor(private readonly store: BindingRepository) {}

  listForUser(userId: string) {
    return settled(this.store.findByUser(userId));
  }

  deleteForUser(
    userId: string,
    bindingId: string,
  ): ResultAsync<{ deleted: true }, DomainFailure> {
    return settled(this.store.delete(userId, bindingId)).andThen((ok) => {
      if (!ok) {
        return errAsync(
          createDomainFailure({
            kind: 'not_found',
            code: 'RESOURCE_NOT_FOUND',
          }),
        );
      }
      return okAsync({ deleted: true as const });
    });
  }

  createPairingCode(
    userId: string,
    channel: string,
  ): ResultAsync<
    { code: string; expiresAt: string; channel: string },
    DomainFailure
  > {
    const normalized = channel.trim();
    if (normalized.length > 0 && !isKnownChannel(normalized)) {
      return errAsync(validation(`Unknown channel: ${normalized}`));
    }
    const code = randomBytes(PAIRING_CODE_BYTES).toString('hex');
    const expiresAt = new Date(Date.now() + PAIRING_TTL_MS);
    return settled(
      this.store.createPairingCode({
        userId,
        channel: normalized,
        code,
        expiresAt,
      }),
    ).map(() => ({
      code,
      expiresAt: expiresAt.toISOString(),
      channel: normalized,
    }));
  }

  resolve(input: {
    channel: string;
    platformUserId: string;
    platformConversationId?: string | null;
    pairingCode?: string | null;
  }): ResultAsync<ResolveOutcome, DomainFailure> {
    const channel = input.channel.trim();
    const platformUserId = input.platformUserId.trim();
    if (!isKnownChannel(channel)) {
      return okAsync({ bound: false, reason: 'unknown_channel' });
    }
    if (platformUserId.length === 0) {
      return errAsync(validation('platformUserId is required'));
    }

    return settled(this.store.findByPlatform(channel, platformUserId)).andThen(
      (existing) => {
        if (existing != null) {
          if (!existing.enabled) {
            return okAsync({
              bound: false as const,
              reason: 'disabled' as const,
            });
          }
          return okAsync({
            bound: true as const,
            bindingId: existing.id,
            userId: existing.userId,
            conversationId: existing.conversationId,
            channel: existing.channel,
            platformUserId: existing.platformUserId,
          });
        }

        const code = input.pairingCode?.trim() ?? '';
        if (code.length === 0) {
          return okAsync({ bound: false as const, reason: 'unbound' as const });
        }

        return settled(this.store.findUsablePairingCode(code)).andThen(
          (pairing) => {
            if (
              pairing == null ||
              !pairingCodeUsable(pairing, new Date(), channel)
            ) {
              return okAsync({
                bound: false as const,
                reason: 'invalid_pairing' as const,
              });
            }

            const platformConversationId =
              input.platformConversationId?.trim() || null;

            return settled(
              this.store.markPairingUsed(pairing.id, new Date()),
            ).andThen(() =>
              settled(
                this.store.create({
                  userId: pairing.userId,
                  channel,
                  platformUserId,
                  platformConversationId,
                }),
              ).map((binding) => ({
                bound: true as const,
                bindingId: binding.id,
                userId: binding.userId,
                conversationId: binding.conversationId,
                channel: binding.channel,
                platformUserId: binding.platformUserId,
              })),
            );
          },
        );
      },
    );
  }

  rememberConversation(input: {
    bindingId: string;
    conversationId: string;
    platformConversationId?: string | null;
  }): ResultAsync<void, DomainFailure> {
    return settled(
      this.store.updateConversation(
        input.bindingId,
        input.conversationId,
        input.platformConversationId ?? null,
      ),
    ).map(() => undefined);
  }
}
