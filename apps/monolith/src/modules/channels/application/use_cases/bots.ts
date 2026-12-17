import { Injectable } from '@nestjs/common';

import {
  createDomainFailure,
  errAsync,
  fromPromise,
  okAsync,
  type DomainFailure,
  type ResultAsync,
} from '../../../../common/result/index.js';
import type { ChannelBotState } from '../../domain/bot.js';
import { BotCredentialRepository } from '../../domain/bots.js';
import { isKnownChannel } from '../../domain/directory.js';
import { ChannelSecrets } from '../ports/secrets.js';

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

function dependency(detail: string): DomainFailure {
  return createDomainFailure({
    kind: 'dependency',
    code: 'DEPENDENCY_UNAVAILABLE',
    detail,
  });
}

@Injectable()
export class ChannelBots {
  constructor(
    private readonly store: BotCredentialRepository,
    private readonly secrets: ChannelSecrets,
  ) {}

  listForUser(userId: string) {
    return settled(this.store.findByUser(userId));
  }

  getForUser(userId: string, channel: string) {
    if (!isKnownChannel(channel)) {
      return errAsync(validation(`Unknown channel: ${channel}`));
    }
    return settled(this.store.findOne(userId, channel));
  }

  save(input: {
    userId: string;
    channel: string;
    enabled: boolean;
    secrets?: Record<string, string> | null;
    clearSecrets?: boolean;
    config?: Record<string, unknown> | null;
  }): ResultAsync<ChannelBotState, DomainFailure> {
    const channel = input.channel.trim();
    if (!isKnownChannel(channel)) {
      return errAsync(validation(`Unknown channel: ${channel}`));
    }

    const clearSecrets = input.clearSecrets === true;
    let sealed: { cipher: Buffer; iv: Buffer; tag: Buffer } | null | undefined;

    if (clearSecrets) {
      sealed = null;
    } else if (input.secrets != null) {
      if (!this.secrets.configured()) {
        return errAsync(dependency('Channel encryption key is not configured'));
      }
      const plaintext = JSON.stringify(input.secrets);
      sealed = this.secrets.seal(plaintext);
    }

    return settled(
      this.store.upsert({
        userId: input.userId,
        channel,
        enabled: input.enabled,
        secrets: sealed,
        clearSecrets,
        config: input.config,
      }),
    );
  }

  deleteForUser(
    userId: string,
    channel: string,
  ): ResultAsync<{ deleted: true }, DomainFailure> {
    if (!isKnownChannel(channel)) {
      return errAsync(validation(`Unknown channel: ${channel}`));
    }
    return settled(this.store.delete(userId, channel)).andThen((ok) => {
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

  /**
   * Sidecar pull: enabled bots with decrypted secrets.
   * When multiple users enable the same channel, keep the newest.
   */
  sidecarConfig(): ResultAsync<
    Array<{
      userId: string;
      channel: string;
      config: Record<string, unknown> | null;
      secrets: Record<string, string>;
    }>,
    DomainFailure
  > {
    if (!this.secrets.configured()) {
      return errAsync(dependency('Channel encryption key is not configured'));
    }

    return settled(this.store.findEnabledWithSecrets()).map((rows) => {
      const byChannel = new Map<
        string,
        {
          userId: string;
          channel: string;
          config: Record<string, unknown> | null;
          secrets: Record<string, string>;
          updatedAt: Date;
        }
      >();

      for (const row of rows) {
        const existing = byChannel.get(row.channel);
        if (
          existing != null &&
          existing.updatedAt.getTime() >= row.updatedAt.getTime()
        ) {
          continue;
        }
        if (row.secrets == null) {
          continue;
        }
        let parsed: Record<string, string>;
        try {
          const raw = this.secrets.open(row.secrets);
          const value: unknown = JSON.parse(raw);
          if (
            value == null ||
            typeof value !== 'object' ||
            Array.isArray(value)
          ) {
            continue;
          }
          parsed = {};
          for (const [key, entry] of Object.entries(value)) {
            if (typeof entry === 'string') {
              parsed[key] = entry;
            }
          }
          // eslint-disable-next-line error-handling/no-silent-catch -- parse failure skips this row
        } catch {
          continue;
        }
        byChannel.set(row.channel, {
          userId: row.userId,
          channel: row.channel,
          config: row.config,
          secrets: parsed,
          updatedAt: row.updatedAt,
        });
      }

      return [...byChannel.values()].map((item) => ({
        userId: item.userId,
        channel: item.channel,
        config: item.config,
        secrets: item.secrets,
      }));
    });
  }
}
