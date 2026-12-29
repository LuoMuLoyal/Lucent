import { z } from 'zod';

/** Standard Schema for `POST /auth/oauth/:provider/authorize` body. */
export const oauthAuthorizeSchema = z
  .object({
    callbackUri: z
      .string()
      .max(2048, 'validation.field.too_long')
      .describe(
        '授权完成后的客户端回跳地址。支持 loopback、可信 CORS origin 下的 /login/oauth/{provider} 与 OAUTH_CALLBACK_SCHEMES 自定义 scheme。',
      )
      .optional(),
  })
  .strict()
  .optional();

export type OAuthAuthorizeDto = z.infer<typeof oauthAuthorizeSchema>;

/** Shared Standard Schema for code + state OIDC callbacks. */
export const oauthCallbackSchema = z
  .object({
    code: z
      .string()
      .max(4096, 'validation.field.too_long')
      .describe('OIDC 授权码'),
    state: z
      .string()
      .max(512, 'validation.field.too_long')
      .describe('授权时生成的 state'),
  })
  .strict();

export type OAuthCallbackDto = z.infer<typeof oauthCallbackSchema>;
