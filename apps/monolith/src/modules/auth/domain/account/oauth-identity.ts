/**
 * OAuth 身份的领域值对象与账号归属规则。
 *
 * 规则刻意保持极简（无历史兼容、无自动关联旧账号）：
 * 1. `(provider, providerUserId)` 已有身份行 → 登录该用户；
 * 2. 该身份披露的邮箱已被其他用户占用 → 返回 `email-in-use`，拒绝静默合并；
 * 3. 否则新建 Lucent 用户与身份行。
 *
 * 领域纯度：只 import 同 `domain/` 树内的 `email.ts`；无框架、无 IO。
 */
import { canonicalizeEmail } from './email.js';

export interface OAuthIdentity {
  /** 提供商标识（`logto` / `pocket-id`）。 */
  provider: string;
  /** 提供商侧的用户 id（OIDC `sub`）。 */
  providerUserId: string;
  email?: string | null;
  emailVerifiedAt?: Date | null;
  nickname?: string | null;
  avatar?: string | null;
}

export type OAuthAccountDecision =
  | { kind: 'link-existing'; userId: string }
  | { kind: 'email-in-use' }
  | { kind: 'create-new' };

export interface OAuthAccountFacts {
  /** 该 `(provider, providerUserId)` 是否已有身份行；有则给出其 userId。 */
  linkedUserId: string | null;
  /** 该身份披露的邮箱是否已被任意用户占用（含软删除行占位）。 */
  emailUserId: string | null;
}

export function decideOAuthAccount(
  identity: OAuthIdentity,
  facts: OAuthAccountFacts,
): OAuthAccountDecision {
  if (facts.linkedUserId !== null) {
    return { kind: 'link-existing', userId: facts.linkedUserId };
  }
  if (
    normalizedIdentityEmail(identity) !== null &&
    facts.emailUserId !== null
  ) {
    return { kind: 'email-in-use' };
  }
  return { kind: 'create-new' };
}

export function normalizedIdentityEmail(
  identity: OAuthIdentity,
): string | null {
  if (identity.email == null || identity.email.length === 0) return null;
  return canonicalizeEmail(identity.email);
}
