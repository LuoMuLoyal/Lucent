import { z } from 'zod';
import {
  cooldownMessageSchema,
  tokensSchema,
  userBriefSchema,
  userFullSchema,
} from './auth-response-common.dto.js';

/**
 * Auth endpoint response schemas (register / login / refresh / OAuth /
 * verification-code flows).
 *
 * Each schema replaces the former `@ApiProperty` response class of the same
 * name (minus the `Schema` suffix). Wire shapes mirror the old classes: the
 * register response carries a brief user block, the login/OAuth responses a
 * full user block, and refresh / verification-code endpoints reuse the shared
 * tokens / cooldown+message shapes.
 */

/** Replaces the private `RegisterDataDto` + exported `RegisterResponseDto`. */
export const registerResponseSchema = z.object({
  user: userBriefSchema,
  tokens: tokensSchema,
});

/** Strongly typed register response body. */
export type RegisterResponseDto = z.infer<typeof registerResponseSchema>;

/** Replaces the private `LoginDataDto` + exported `LoginResponseDto`. */
export const loginResponseSchema = z.object({
  user: userFullSchema,
  tokens: tokensSchema,
});

/** Strongly typed login / OAuth-callback response body. */
export type LoginResponseDto = z.infer<typeof loginResponseSchema>;

/** Replaces the private `OAuthAuthorizeDataDto` + exported `OAuthAuthorizeResponseDto`. */
export const oauthAuthorizeResponseSchema = z.object({
  authorizeUrl: z.string().describe('第三方授权地址').meta({
    example:
      'https://auth.example.com/oidc/auth?client_id=lucent&redirect_uri=https%3A%2F%2Fapp.example.com%2Flogin%2Foauth%2Flogto&response_type=code&scope=openid+profile+email&state=xyz',
  }),
  state: z
    .string()
    .describe('本次授权 state')
    .meta({ example: 'st_5f2c9a1b7e4d4f8e9a0b' }),
  expiresIn: z.number().describe('state 过期时间（秒）').meta({ example: 600 }),
  callbackUri: z
    .string()
    .optional()
    .describe('客户端回跳地址。桌面端 loopback 或可信 Web 回调登录时返回。'),
});

/** Strongly typed OAuth authorize response body. */
export type OAuthAuthorizeResponseDto = z.infer<
  typeof oauthAuthorizeResponseSchema
>;

/** Enabled external login providers returned by `GET /auth/providers`. */
export const authProvidersResponseSchema = z.object({
  providers: z
    .array(
      z.object({
        id: z.enum(['logto', 'pocket-id']).describe('OIDC provider id'),
        kind: z
          .enum(['oauth', 'passkey'])
          .describe('Login category: social OAuth aggregate or passkey'),
      }),
    )
    .describe('Configured external login providers in fixed order.'),
});

export type AuthProvidersResponseDto = z.infer<
  typeof authProvidersResponseSchema
>;

/**
 * Response schema of the refresh endpoint — wire-identical to
 * {@link tokensSchema}. Replaces the former response class
 * `RefreshResponseDto` (which extended `TokensDto` without adding fields).
 */
export const refreshResponseSchema = tokensSchema;

/** Strongly typed refresh token response body. */
export type RefreshResponseDto = z.infer<typeof refreshResponseSchema>;

/**
 * Response schema of the send-verification-code endpoint — wire-identical to
 * {@link cooldownMessageSchema}. Replaces the former response class
 * `SendVerificationCodeResponseDto` (which extended `CooldownMessageDto`
 * without adding fields).
 */
export const sendVerificationCodeResponseSchema = cooldownMessageSchema;

/** Strongly typed send-verification-code response body. */
export type SendVerificationCodeResponseDto = z.infer<
  typeof sendVerificationCodeResponseSchema
>;

/** Replaces the private `VerifyEmailDataDto` + exported `VerifyEmailResponseDto`. */
export const verifyEmailResponseSchema = z.object({
  isEmailVerified: z
    .boolean()
    .describe('邮箱是否已验证')
    .meta({ example: true }),
});

/** Strongly typed verify-email response body. */
export type VerifyEmailResponseDto = z.infer<typeof verifyEmailResponseSchema>;

/**
 * Response schema of the forgot-password endpoint — wire-identical to
 * {@link cooldownMessageSchema}. Replaces the former response class
 * `ForgotPasswordResponseDto` (which extended `CooldownMessageDto` without
 * adding fields).
 */
export const forgotPasswordResponseSchema = cooldownMessageSchema;

/** Strongly typed forgot-password response body. */
export type ForgotPasswordResponseDto = z.infer<
  typeof forgotPasswordResponseSchema
>;

/**
 * Response schema of the reset-password endpoint — wire-identical to
 * {@link cooldownMessageSchema}. Returns a confirmation message (the cooldown
 * field is kept for wire consistency with the forgot-password endpoint).
 */
export const resetPasswordResponseSchema = cooldownMessageSchema;

/** Strongly typed reset-password response body. */
export type ResetPasswordResponseDto = z.infer<
  typeof resetPasswordResponseSchema
>;
