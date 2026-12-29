import {
  calculateExpiresIn,
  formatDateTime,
  toEmailVerified,
} from '../../../common/index.js';
import type { User } from '../../../common/contracts/prisma.js';
import type { TokenPair } from '../application/services/session-tokens.js';

/**
 * Shared auth resource returned by register, login, OAuth callback, and refresh
 * endpoints. Serializes a user + token pair without a generic envelope.
 */
export interface AuthResponseData {
  user: {
    id: string;
    email: string;
    nickname: string | null;
    avatar: string | null;
    isEmailVerified: boolean;
    emailVerifiedAt: string | null;
    createdAt: string;
    updatedAt: string;
  };
  tokens: {
    accessToken: string;
    refreshToken: string;
    expiresIn: number;
  };
}

/**
 * Builds the auth resource from a user entity and token pair.
 * Used by local (register/login), OAuth callback, and refresh endpoints.
 */
export function buildAuthResponse(
  user: Pick<
    User,
    | 'id'
    | 'email'
    | 'nickname'
    | 'avatar'
    | 'emailVerifiedAt'
    | 'createdAt'
    | 'updatedAt'
  >,
  tokens: TokenPair,
) {
  return {
    user: {
      id: user.id,
      email: user.email,
      nickname: user.nickname,
      avatar: user.avatar,
      isEmailVerified: toEmailVerified(user.emailVerifiedAt),
      emailVerifiedAt: formatDateTime(user.emailVerifiedAt),
      createdAt: user.createdAt.toISOString(),
      updatedAt: user.updatedAt.toISOString(),
    },
    tokens: {
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      expiresIn: calculateExpiresIn(tokens.accessTokenExpiresAt),
    },
  };
}
