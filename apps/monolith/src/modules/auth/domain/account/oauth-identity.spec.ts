import {
  decideOAuthAccount,
  normalizedIdentityEmail,
} from './oauth-identity.js';

describe('decideOAuthAccount', () => {
  it('links an existing identity row to its user', () => {
    expect(
      decideOAuthAccount(
        { provider: 'logto', providerUserId: 'sub-1' },
        { linkedUserId: 'user-1', emailUserId: 'user-2' },
      ),
    ).toEqual({ kind: 'link-existing', userId: 'user-1' });
  });

  it('reports email conflict instead of merging accounts', () => {
    expect(
      decideOAuthAccount(
        {
          provider: 'pocket-id',
          providerUserId: 'sub-1',
          email: 'a@example.com',
          emailVerifiedAt: new Date(),
        },
        { linkedUserId: null, emailUserId: 'user-2' },
      ),
    ).toEqual({ kind: 'email-in-use' });
  });

  it('creates a new user when neither identity nor email is taken', () => {
    expect(
      decideOAuthAccount(
        {
          provider: 'logto',
          providerUserId: 'sub-1',
          email: 'a@example.com',
        },
        { linkedUserId: null, emailUserId: null },
      ),
    ).toEqual({ kind: 'create-new' });
  });

  it('creates a new user when no email is disclosed', () => {
    expect(
      decideOAuthAccount(
        { provider: 'logto', providerUserId: 'sub-1', email: null },
        { linkedUserId: null, emailUserId: 'user-2' },
      ),
    ).toEqual({ kind: 'create-new' });
  });
});

describe('normalizedIdentityEmail', () => {
  it('canonicalizes email and returns null when absent', () => {
    expect(
      normalizedIdentityEmail({
        provider: 'logto',
        providerUserId: 'sub-1',
        email: ' User@Example.COM ',
      }),
    ).toBe('user@example.com');
    expect(
      normalizedIdentityEmail({
        provider: 'logto',
        providerUserId: 'sub-1',
        email: null,
      }),
    ).toBeNull();
  });
});
