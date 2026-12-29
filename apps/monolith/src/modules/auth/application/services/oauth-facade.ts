import { Inject, Injectable, Logger } from '@nestjs/common';

import type { User } from '../../../../common/contracts/prisma.js';
import {
  createDomainFailure,
  err,
  errAsync,
  ok,
  type DomainFailure,
  type Result,
  type ResultAsync,
} from '../../../../common/result/index.js';
import type {
  OAuthAuthorizeDto,
  OAuthCallbackDto,
} from '../../dto/shared/oauth.dto.js';
import type { OAuthAuthorizeResult } from '../../types/oauth.types.js';
import type { RequestOrigin } from '../ports/request-origin.js';
import {
  OAUTH_IDENTITIES_PORT,
  OAUTH_NOTIFICATIONS_PORT,
  OAUTH_STATE_PORT,
  type OAuthIdentitiesPort,
  type OAuthNotificationsPort,
  type OAuthStatePort,
} from '../ports/oauth-services.js';
import {
  OidcProviderRegistry,
  type OidcProvider,
  type OidcProviderDescriptor,
  type OidcProviderId,
  type OidcProviderProfile,
} from '../ports/oidc-provider.js';
import { SessionTokens, type TokenPair } from './session-tokens.js';
import { toSessionSubject } from './session-subject.js';

const PROVIDER_IDS: readonly OidcProviderId[] = ['logto', 'pocket-id'];

@Injectable()
export class AuthOAuthFacadeService {
  private readonly logger = new Logger(AuthOAuthFacadeService.name);

  constructor(
    private readonly providers: OidcProviderRegistry,
    @Inject(OAUTH_STATE_PORT)
    private readonly state: OAuthStatePort,
    @Inject(OAUTH_IDENTITIES_PORT)
    private readonly identities: OAuthIdentitiesPort,
    @Inject(OAUTH_NOTIFICATIONS_PORT)
    private readonly notifications: OAuthNotificationsPort,
    private readonly sessionTokens: SessionTokens,
  ) {}

  listProviders(): OidcProviderDescriptor[] {
    return this.providers.list();
  }

  createAuthorizeUrl(
    providerId: string,
    dto?: OAuthAuthorizeDto,
  ): ResultAsync<OAuthAuthorizeResult, DomainFailure> {
    const provider = this.resolveProvider(providerId);
    if (provider.isErr()) return errAsync(provider.error);
    const resolved = provider.value;

    return this.state
      .createState(resolved.id, dto?.callbackUri)
      .andThen((stateEntry) =>
        resolved
          .authorizeUrl({
            state: stateEntry.state,
            nonce: stateEntry.nonce,
            codeChallenge: stateEntry.codeChallenge,
            ...(stateEntry.callbackUri !== undefined && {
              callbackUri: stateEntry.callbackUri,
            }),
          })
          .map((authorizeUrl) => ({
            authorizeUrl,
            state: stateEntry.state,
            expiresIn: stateEntry.ttlSec,
            ...(stateEntry.callbackUri !== undefined && {
              callbackUri: stateEntry.callbackUri,
            }),
          })),
      );
  }

  loginWithOAuth(
    providerId: string,
    dto: OAuthCallbackDto,
    context?: RequestOrigin,
  ): ResultAsync<{ user: User } & TokenPair, DomainFailure> {
    const provider = this.resolveProvider(providerId);
    if (provider.isErr()) return errAsync(provider.error);
    const resolved = provider.value;

    return this.state.consume(resolved.id, dto.state).andThen((entry) =>
      resolved
        .exchangeCode({
          code: dto.code,
          codeVerifier: entry.codeVerifier,
          nonce: entry.nonce,
          ...(entry.callbackUri !== undefined && {
            callbackUri: entry.callbackUri,
          }),
        })
        .andThen((profile) => this.loginWithOAuthProfile(profile, context)),
    );
  }

  private resolveProvider(
    providerId: string,
  ): Result<OidcProvider, DomainFailure> {
    if (!(PROVIDER_IDS as readonly string[]).includes(providerId)) {
      return err(
        createDomainFailure({ kind: 'validation', code: 'VALIDATION_FAILED' }),
      );
    }
    const provider = this.providers.get(providerId as OidcProviderId);
    if (provider === null) {
      return err(
        createDomainFailure({
          kind: 'dependency',
          code: 'AUTH_METHOD_DISABLED',
        }),
      );
    }
    return ok(provider);
  }

  private loginWithOAuthProfile(
    profile: OidcProviderProfile,
    context?: RequestOrigin,
  ): ResultAsync<{ user: User } & TokenPair, DomainFailure> {
    return this.identities
      .findOrCreateOAuthUser(profile)
      .andThen((user) => this.identities.updateOAuthLoginUser(user, profile))
      .andThen((updatedUser) =>
        this.sessionTokens
          .issue(toSessionSubject(updatedUser), context)
          .map((tokens) => {
            this.notifications
              .notifyOAuthLogin(updatedUser.id, profile)
              .catch((error: unknown) => {
                this.logger.error(
                  `Failed to send oauth-login notification for user ${updatedUser.id}: ${error instanceof Error ? error.message : String(error)}`,
                  error instanceof Error ? error.stack : undefined,
                );
              });
            return { user: updatedUser, ...tokens };
          }),
      );
  }
}
