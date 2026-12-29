import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { EnvKey } from '../../../../config/env/env-keys.enum.js';
import {
  createDomainFailure,
  errAsync,
  fromPromise,
  okAsync,
  type DomainFailure,
  type ResultAsync,
} from '../../../../common/result/index.js';
import { BindingRepository } from '../../domain/bindings.js';

const ERROR_BODY_PREVIEW_LENGTH = 200;

function settled<T>(promise: Promise<T>): ResultAsync<T, DomainFailure> {
  return fromPromise(promise, (error: unknown): never => {
    throw error;
  });
}

/**
 * Active outbound: Lucent → apps/channel `/internal/send` → ChannelManager.
 */
@Injectable()
export class ChannelSend {
  constructor(
    private readonly store: BindingRepository,
    private readonly config: ConfigService,
  ) {}

  send(input: {
    userId: string;
    channel: string;
    bindingId: string;
    text: string;
  }): ResultAsync<{ ok: true }, DomainFailure> {
    const baseUrl = (
      this.config.get<string>(EnvKey.CHANNEL_SIDECAR_BASE_URL) ?? ''
    ).trim();
    const secret = (
      this.config.get<string>(EnvKey.CHANNEL_SIDECAR_SECRET) ?? ''
    ).trim();
    if (!baseUrl || !secret) {
      return errAsync(
        createDomainFailure({
          kind: 'dependency',
          code: 'DEPENDENCY_UNAVAILABLE',
          detail:
            'CHANNEL_SIDECAR_BASE_URL and CHANNEL_SIDECAR_SECRET are required for outbound send',
        }),
      );
    }

    return settled(this.store.findById(input.userId, input.bindingId)).andThen(
      (binding) => {
        if (binding == null) {
          return errAsync(
            createDomainFailure({
              kind: 'not_found',
              code: 'RESOURCE_NOT_FOUND',
              detail: 'binding not found',
            }),
          );
        }
        if (binding.channel !== input.channel) {
          return errAsync(
            createDomainFailure({
              kind: 'validation',
              code: 'VALIDATION_FAILED',
              detail: 'binding channel mismatch',
            }),
          );
        }
        if (!binding.enabled) {
          return errAsync(
            createDomainFailure({
              kind: 'validation',
              code: 'VALIDATION_FAILED',
              detail: 'binding disabled',
            }),
          );
        }

        const sessionId =
          binding.platformConversationId?.trim() || binding.platformUserId;

        return fromPromise(
          (async (): Promise<{ ok: true } | { ok: false; detail: string }> => {
            const response = await fetch(
              `${baseUrl.replace(/\/$/, '')}/internal/send`,
              {
                method: 'POST',
                headers: {
                  'content-type': 'application/json',
                  accept: 'application/json',
                  'x-channel-sidecar-secret': secret,
                },
                body: JSON.stringify({
                  channel: binding.channel,
                  userId: binding.platformUserId,
                  sessionId,
                  text: input.text,
                }),
              },
            );
            if (!response.ok) {
              const body = await response.text().catch(() => '');
              return {
                ok: false,
                detail: `sidecar send failed (${String(response.status)}): ${body.slice(0, ERROR_BODY_PREVIEW_LENGTH)}`,
              };
            }
            return { ok: true };
          })(),
          (error: unknown): DomainFailure =>
            createDomainFailure({
              kind: 'dependency',
              code: 'DEPENDENCY_UNAVAILABLE',
              detail:
                error instanceof Error ? error.message : 'sidecar send failed',
            }),
        ).andThen((result) => {
          if (!result.ok) {
            return errAsync(
              createDomainFailure({
                kind: 'dependency',
                code: 'DEPENDENCY_UNAVAILABLE',
                detail: result.detail,
              }),
            );
          }
          return okAsync({ ok: true as const });
        });
      },
    );
  }
}
