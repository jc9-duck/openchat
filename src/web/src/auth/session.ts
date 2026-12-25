// Browser sign-in against Cognito: authorization code flow with PKCE (S256),
// state and nonce. Protocol checks are done by oauth4webapi. Token storage and
// its trade-offs are described in src/web/README.md.
//
// Access and ID tokens stay in memory. Only the refresh token and the one-time
// values for a sign-in in progress go into sessionStorage. Nothing is logged.
import * as oauth from 'oauth4webapi'
import type { AuthConfig } from './config'

export const CALLBACK_PATH = '/auth/callback'
export const REFRESH_TOKEN_KEY = 'openchat.auth.refresh-token'
export const TRANSACTION_KEY = 'openchat.auth.transaction'
const CHANNEL_NAME = 'openchat.auth'

/** Refresh this long before the access token expires. */
const REFRESH_EARLY_MS = 60_000
const RETRY_MS = 30_000
const REQUEST_TIMEOUT_MS = 10_000

/** Why the sign-in page is showing. Server error text is never carried here. */
export type Notice = 'not-allowed' | 'failed' | 'expired' | 'unavailable'

export type AuthState =
  | { status: 'loading' }
  | { status: 'signed-out'; notice?: Notice }
  | { status: 'signed-in'; user: { label: string } }

interface Transaction {
  state: string
  nonce: string
  verifier: string
}

export type AuthSession = ReturnType<typeof createAuthSession>

export function createAuthSession(
  config: AuthConfig,
  { navigate = (url: string) => window.location.assign(url) } = {},
) {
  const server: oauth.AuthorizationServer = {
    issuer: config.issuer,
    authorization_endpoint: `${config.loginUrl}/oauth2/authorize`,
    token_endpoint: `${config.loginUrl}/oauth2/token`,
    revocation_endpoint: `${config.loginUrl}/oauth2/revoke`,
  }
  const client: oauth.Client = { client_id: config.clientId }
  const clientAuth = oauth.None() // Public client: no secret.
  const requestOptions = () => ({ signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) })
  const redirectUri = () => `${window.location.origin}${CALLBACK_PATH}`

  let state: AuthState = { status: 'loading' }
  const listeners = new Set<() => void>()
  let started: Promise<void> | undefined
  let refreshing: Promise<void> | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let refreshAt = 0
  let expiresAt = 0
  let label = 'Signed in'
  let accessToken: string | undefined
  let signingOut = false

  const setState = (next: AuthState) => {
    state = next
    listeners.forEach((listener) => listener())
  }

  const stopTimer = () => {
    clearTimeout(timer)
    timer = undefined
    refreshAt = 0
  }

  const schedule = (delay: number) => {
    stopTimer()
    refreshAt = Date.now() + delay
    timer = setTimeout(() => void refresh(), delay)
  }

  const signedOut = (notice?: Notice) => {
    stopTimer()
    accessToken = undefined
    // Every signed-out view lives at "/", so no URL can smuggle in a destination.
    if (window.location.pathname !== '/') window.history.replaceState(null, '', '/')
    setState({ status: 'signed-out', notice })
  }

  const accept = (tokens: oauth.TokenEndpointResponse) => {
    // Rotation returns a new refresh token every time; the old one stops working.
    if (tokens.refresh_token) sessionStorage.setItem(REFRESH_TOKEN_KEY, tokens.refresh_token)
    if (signingOut) return

    const claims = oauth.getValidatedIdTokenClaims(tokens)
    const name = claims?.email ?? claims?.name
    if (typeof name === 'string') label = name

    const lifetime = (tokens.expires_in ?? 900) * 1000
    expiresAt = Date.now() + lifetime
    accessToken = tokens.access_token
    schedule(Math.max(lifetime - REFRESH_EARLY_MS, RETRY_MS))
    setState({ status: 'signed-in', user: { label } })
  }

  const runRefresh = async () => {
    const refreshToken = sessionStorage.getItem(REFRESH_TOKEN_KEY)
    if (!refreshToken) return signedOut(state.status === 'signed-in' ? 'expired' : undefined)

    try {
      const response = await oauth.refreshTokenGrantRequest(
        server,
        client,
        clientAuth,
        refreshToken,
        requestOptions(),
      )
      accept(await oauth.processRefreshTokenResponse(server, client, response))
    } catch (error) {
      if (signingOut) return
      if (isRejectedGrant(error)) {
        sessionStorage.removeItem(REFRESH_TOKEN_KEY)
        return signedOut('expired')
      }
      // Network or server trouble: keep the token and try again. A session
      // whose access token is still valid stays open meanwhile.
      if (state.status === 'signed-in' && Date.now() < expiresAt) return schedule(RETRY_MS)
      signedOut('unavailable')
    }
  }

  // One refresh at a time: with rotation, a second use of a token fails.
  const refresh = () => {
    refreshing ??= runRefresh().finally(() => {
      refreshing = undefined
    })
    return refreshing
  }

  const completeSignIn = async (url: URL, transaction: Transaction) => {
    const parameters = url.searchParams
    // Throws on a state mismatch, or when the provider returned an error.
    const validated = oauth.validateAuthResponse(server, client, parameters, transaction.state)
    const response = await oauth.authorizationCodeGrantRequest(
      server,
      client,
      clientAuth,
      validated,
      redirectUri(),
      transaction.verifier,
      requestOptions(),
    )
    accept(
      await oauth.processAuthorizationCodeResponse(server, client, response, {
        expectedNonce: transaction.nonce,
        requireIdToken: true,
      }),
    )
  }

  const restore = async () => {
    if (sessionStorage.getItem(REFRESH_TOKEN_KEY)) await refresh()
    else signedOut()
    if (state.status === 'signed-in' && window.location.pathname === CALLBACK_PATH) {
      window.history.replaceState(null, '', '/')
    }
  }

  const handleCallback = async () => {
    const url = new URL(window.location.href)
    const transaction = takeTransaction()
    // Remove the code from the address bar and history before anything else.
    window.history.replaceState(null, '', '/')

    // A callback this tab did not start, such as a reload or a forged link.
    // It must neither sign anyone in nor end a session that already exists.
    if (!transaction) {
      if (sessionStorage.getItem(REFRESH_TOKEN_KEY)) return restore()
      return signedOut('failed')
    }

    try {
      await completeSignIn(url, transaction)
    } catch {
      signedOut(noticeFor(url.searchParams, transaction.state))
    }
  }

  const revoke = async (token: string) => {
    try {
      const response = await oauth.revocationRequest(server, client, clientAuth, token, requestOptions())
      await oauth.processRevocationResponse(response)
    } catch {
      // Sign-out continues. The token is already gone from this browser.
    }
  }

  const endLocalSession = async () => {
    signingOut = true
    signedOut()
    // Let a refresh in flight finish, so the newest token is the one revoked.
    await refreshing
    const token = sessionStorage.getItem(REFRESH_TOKEN_KEY)
    sessionStorage.removeItem(REFRESH_TOKEN_KEY)
    sessionStorage.removeItem(TRANSACTION_KEY)
    if (token) await revoke(token)
  }

  // Signing out in one tab signs out the others, which hold their own tokens.
  const channel = typeof BroadcastChannel === 'undefined' ? undefined : new BroadcastChannel(CHANNEL_NAME)
  if (channel) {
    channel.onmessage = (event) => {
      if (event.data === 'sign-out') void endLocalSession()
    }
  }

  // Timers pause while a device sleeps, so check again when the tab returns.
  const onVisible = () => {
    if (document.visibilityState === 'visible' && refreshAt && Date.now() >= refreshAt) void refresh()
  }
  document.addEventListener('visibilitychange', onVisible)

  return {
    getState: () => state,

    /** Held in memory only. Undefined unless signed in. */
    getAccessToken: () => accessToken,

    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },

    /** Handles the callback or restores a session. Safe to call repeatedly. */
    start: () => {
      started ??= window.location.pathname === CALLBACK_PATH ? handleCallback() : restore()
      return started
    },

    signIn: async () => {
      try {
        signingOut = false
        const transaction: Transaction = {
          state: oauth.generateRandomState(),
          nonce: oauth.generateRandomNonce(),
          verifier: oauth.generateRandomCodeVerifier(),
        }
        sessionStorage.setItem(TRANSACTION_KEY, JSON.stringify(transaction))
        const url = new URL(server.authorization_endpoint!)
        url.search = new URLSearchParams({
          response_type: 'code',
          client_id: config.clientId,
          redirect_uri: redirectUri(),
          scope: 'openid email profile',
          identity_provider: 'Google',
          // Lets someone whose account was refused choose a different one.
          prompt: 'select_account',
          state: transaction.state,
          nonce: transaction.nonce,
          code_challenge_method: 'S256',
          code_challenge: await oauth.calculatePKCECodeChallenge(transaction.verifier),
        }).toString()
        navigate(url.toString())
      } catch {
        signedOut('failed')
      }
    },

    /** Revokes the refresh token, then clears the Cognito login cookie. */
    signOut: async () => {
      channel?.postMessage('sign-out')
      await endLocalSession()
      const url = new URL(`${config.loginUrl}/logout`)
      url.search = new URLSearchParams({
        client_id: config.clientId,
        logout_uri: `${window.location.origin}/`,
      }).toString()
      navigate(url.toString())
    },

    dispose: () => {
      stopTimer()
      channel?.close()
      document.removeEventListener('visibilitychange', onVisible)
    },
  }
}

/** The pending sign-in, usable once. */
function takeTransaction(): Transaction | null {
  const raw = sessionStorage.getItem(TRANSACTION_KEY)
  sessionStorage.removeItem(TRANSACTION_KEY)
  if (!raw) return null
  try {
    const value = JSON.parse(raw) as Partial<Transaction>
    return value.state && value.nonce && value.verifier ? (value as Transaction) : null
  } catch {
    return null
  }
}

// Chooses between fixed messages only. The provider's error text is matched,
// never displayed. An error without state still counts: it can only pick a
// message, never sign anyone in.
function noticeFor(parameters: URLSearchParams, expectedState: string): Notice {
  const returnedState = parameters.get('state')
  const refused =
    (returnedState === null || returnedState === expectedState) &&
    parameters.get('error') === 'invalid_request' &&
    (parameters.get('error_description') ?? '').includes('PreSignUp failed')
  return refused ? 'not-allowed' : 'failed'
}

/** True when Cognito says the refresh token or client is no longer acceptable. */
function isRejectedGrant(error: unknown) {
  return (
    error instanceof oauth.ResponseBodyError &&
    ['invalid_grant', 'invalid_client', 'unauthorized_client'].includes(error.error)
  )
}
