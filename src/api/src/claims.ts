/** The caller, as far as the backend trusts it. `sub` is the tenant identifier. */
export interface Identity {
  sub: string
}

/**
 * Reads the caller from the claims the Cognito authorizer has already verified
 * (signature, issuer, expiry, and the method's scope). AWS does not document a
 * client ID check for access tokens, so it is made here, with the token type.
 * Nothing else in a request, including headers, query, or body, names a user.
 */
export function readIdentity(claims: unknown, clientId: string | undefined): Identity | null {
  if (!clientId || typeof claims !== 'object' || claims === null) return null
  const { token_use: tokenUse, client_id: tokenClient, sub } = claims as Record<string, unknown>
  if (tokenUse !== 'access' || tokenClient !== clientId) return null
  return typeof sub === 'string' && sub !== '' ? { sub } : null
}
