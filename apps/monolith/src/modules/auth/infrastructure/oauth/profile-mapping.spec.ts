import { toOAuthIdentity } from './profile-mapping.js';

describe('toOAuthIdentity', () => {
  it('maps the normalized OIDC profile without provider-specific fields', () => {
    expect(
      toOAuthIdentity({
        provider: 'logto',
        providerUserId: 'sub-1',
        email: 'user@example.com',
        emailVerifiedAt: new Date('2026-01-01T00:00:00Z'),
        nickname: 'User',
        avatar: 'https://example.com/a.png',
      }),
    ).toEqual({
      provider: 'logto',
      providerUserId: 'sub-1',
      email: 'user@example.com',
      emailVerifiedAt: new Date('2026-01-01T00:00:00Z'),
      nickname: 'User',
      avatar: 'https://example.com/a.png',
    });
  });

  it('omits absent optional fields', () => {
    expect(
      toOAuthIdentity({ provider: 'pocket-id', providerUserId: 'sub-2' }),
    ).toEqual({ provider: 'pocket-id', providerUserId: 'sub-2' });
  });
});
