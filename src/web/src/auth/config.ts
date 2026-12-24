/** Public sign-in settings, built into the bundle. None of these is a secret. */
export interface AuthConfig {
  /** Cognito login domain, for example https://<prefix>.auth.<region>.amazoncognito.com */
  loginUrl: string
  clientId: string
  /** Token issuer, checked against the ID token. */
  issuer: string
}

/** Returns null unless all three settings are present, so sign-in fails closed. */
export function readAuthConfig(env: Record<string, unknown>): AuthConfig | null {
  const loginUrl = httpsUrl(env.VITE_COGNITO_LOGIN_URL)
  const issuer = httpsUrl(env.VITE_COGNITO_ISSUER)
  const clientId = typeof env.VITE_COGNITO_CLIENT_ID === 'string' ? env.VITE_COGNITO_CLIENT_ID.trim() : ''
  return loginUrl && issuer && clientId ? { loginUrl, issuer, clientId } : null
}

function httpsUrl(value: unknown): string | null {
  if (typeof value !== 'string') return null
  const url = value.trim().replace(/\/+$/, '')
  return url.startsWith('https://') ? url : null
}
