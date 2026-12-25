import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { StrictMode } from 'react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { AuthGate } from './AuthGate'
import { readAuthConfig } from './config'
import { createAuthSession, REFRESH_TOKEN_KEY, TRANSACTION_KEY, type AuthSession } from './session'

const config = {
  loginUrl: 'https://demo.auth.us-east-1.amazoncognito.com',
  clientId: 'test-client',
  issuer: 'https://cognito-idp.us-east-1.amazonaws.com/us-east-1_TEST',
}
const SHELL = 'Protected chat shell'
const transaction = { state: 'state-1', nonce: 'nonce-1', verifier: 'v'.repeat(43) }
const refusal = 'PreSignUp failed with error Sign-up is not allowed. '

const encode = (value: object) => btoa(JSON.stringify(value)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')

// The signature is not checked: tokens come straight from the token endpoint over TLS.
function tokens({ refresh = 'refresh-2', nonce }: { refresh?: string; nonce?: string } = {}) {
  const now = Math.floor(Date.now() / 1000)
  const claims = { iss: config.issuer, aud: config.clientId, sub: 'user-1', email: 'demo@example.com', iat: now, exp: now + 900, nonce }
  return json({
    access_token: 'access',
    token_type: 'Bearer',
    expires_in: 900,
    refresh_token: refresh,
    id_token: `${encode({ alg: 'RS256' })}.${encode(claims)}.c2ln`,
  })
}

function json(body: object, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })
}

const fetchMock = vi.fn<(url: string | URL, init: RequestInit) => Promise<Response>>()
const navigate = vi.fn<(url: string) => void>()
let sessions: AuthSession[] = []

const body = (call: number) => new URLSearchParams(String(fetchMock.mock.calls[call][1].body))
const calledUrl = (call: number) => String(fetchMock.mock.calls[call][0])

function open(path: string) {
  window.history.replaceState(null, '', path)
  const session = createAuthSession(config, { navigate })
  sessions.push(session)
  render(
    <StrictMode>
      <AuthGate session={session}>
        {(account) => (
          <>
            <p>{SHELL}</p>
            <p>{account.label}</p>
            <button type="button" onClick={account.onSignOut}>
              Sign out
            </button>
          </>
        )}
      </AuthGate>
    </StrictMode>,
  )
  return session
}

const startTransaction = () => sessionStorage.setItem(TRANSACTION_KEY, JSON.stringify(transaction))
const signInButton = () => screen.findByRole('button', { name: 'Sign in with Google' })

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  sessions.forEach((session) => session.dispose())
  sessions = []
  sessionStorage.clear()
  vi.unstubAllGlobals()
  vi.useRealTimers()
  vi.restoreAllMocks()
  fetchMock.mockReset()
  navigate.mockReset()
})

test.each(['/', '/conversations/1', '//evil.example'])(
  'shows the sign-in page, not the shell, to a signed-out visitor at %s',
  async (path) => {
    // "//evil.example" is a path here, not another host.
    open(path.startsWith('//') ? `${window.location.origin}${path}` : path)

    expect(await signInButton()).toBeInTheDocument()
    expect(screen.queryByText(SHELL)).not.toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(window.location.pathname).toBe('/')
    expect(fetchMock).not.toHaveBeenCalled()
    expect(navigate).not.toHaveBeenCalled()
  },
)

test('starts sign-in with PKCE S256, state and nonce', async () => {
  // jsdom and Node each have their own ArrayBuffer, so the library does not
  // recognize Node's digest result. Browsers have one.
  const nodeDigest = crypto.subtle.digest.bind(crypto.subtle)
  vi.spyOn(crypto.subtle, 'digest').mockImplementation(
    async (algorithm, data) => new Uint8Array(await nodeDigest(algorithm, data)) as unknown as ArrayBuffer,
  )
  open('/')
  await userEvent.setup().click(await signInButton())
  await vi.waitFor(() => expect(navigate).toHaveBeenCalled())

  const url = new URL(navigate.mock.calls[0][0])
  const saved = JSON.parse(sessionStorage.getItem(TRANSACTION_KEY)!)
  expect(url.origin + url.pathname).toBe(`${config.loginUrl}/oauth2/authorize`)
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(saved.verifier))
  const challenge = btoa(String.fromCharCode(...new Uint8Array(digest)))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replaceAll('=', '')
  expect(Object.fromEntries(url.searchParams)).toEqual({
    response_type: 'code',
    client_id: config.clientId,
    redirect_uri: `${window.location.origin}/auth/callback`,
    scope: 'openid email profile',
    identity_provider: 'Google',
    prompt: 'select_account',
    state: saved.state,
    nonce: saved.nonce,
    code_challenge_method: 'S256',
    code_challenge: challenge,
  })
})

test('exchanges the callback code once and keeps only the refresh token', async () => {
  startTransaction()
  fetchMock.mockImplementation(async () => tokens({ nonce: transaction.nonce }))
  open('/auth/callback?code=abc&state=state-1')

  expect(await screen.findByText(SHELL)).toBeInTheDocument()
  expect(screen.getByText('demo@example.com')).toBeInTheDocument()
  expect(window.location.pathname + window.location.search).toBe('/')
  expect(fetchMock).toHaveBeenCalledTimes(1)
  expect(calledUrl(0)).toBe(`${config.loginUrl}/oauth2/token`)
  expect(Object.fromEntries(body(0))).toMatchObject({
    grant_type: 'authorization_code',
    code: 'abc',
    code_verifier: transaction.verifier,
    client_id: config.clientId,
    redirect_uri: `${window.location.origin}/auth/callback`,
  })
  expect({ ...sessionStorage }).toEqual({ [REFRESH_TOKEN_KEY]: 'refresh-2' })
  expect(sessions[0].getAccessToken()).toBe('access')
  expect(localStorage.length).toBe(0)
})

test.each([
  ['a different state', '?code=abc&state=forged'],
  ['no state', '?code=abc'],
])('rejects a callback with %s without calling the token endpoint', async (_, query) => {
  startTransaction()
  open(`/auth/callback${query}`)

  expect(await screen.findByRole('alert')).toHaveTextContent('Sign-in didn’t complete')
  expect(screen.queryByText(SHELL)).not.toBeInTheDocument()
  expect(fetchMock).not.toHaveBeenCalled()
  expect(sessionStorage.length).toBe(0)
})

test('rejects a callback that this tab never started', async () => {
  open('/auth/callback?code=abc&state=state-1')

  expect(await screen.findByRole('alert')).toHaveTextContent('Sign-in didn’t complete')
  expect(fetchMock).not.toHaveBeenCalled()
})

test('keeps an existing session when a stray callback arrives', async () => {
  sessionStorage.setItem(REFRESH_TOKEN_KEY, 'refresh-1')
  fetchMock.mockImplementation(async () => tokens())
  open('/auth/callback?code=attacker&state=x')

  expect(await screen.findByText(SHELL)).toBeInTheDocument()
  expect(body(0).get('grant_type')).toBe('refresh_token')
  expect(fetchMock).toHaveBeenCalledTimes(1)
})

test('rejects an ID token with the wrong nonce', async () => {
  startTransaction()
  fetchMock.mockImplementation(async () => tokens({ nonce: 'someone-else' }))
  open('/auth/callback?code=abc&state=state-1')

  expect(await screen.findByRole('alert')).toHaveTextContent('Sign-in didn’t complete')
  expect(sessionStorage.length).toBe(0)
})

test.each([
  ['with state', '&state=state-1'],
  ['without state', ''],
])('tells a refused account %s, without the raw error', async (_, state) => {
  startTransaction()
  open(`/auth/callback?${new URLSearchParams({ error: 'invalid_request', error_description: refusal })}${state}`)

  expect(await screen.findByRole('alert')).toHaveTextContent('This account isn’t allowed to use OpenChat')
  expect(document.body).not.toHaveTextContent(/PreSignUp|invalid_request|Sign-up is not allowed/)
  expect(window.location.search).toBe('')
  expect(await signInButton()).toBeInTheDocument()
})

test('shows only a generic message for any other error', async () => {
  startTransaction()
  open('/auth/callback?error=access_denied&error_description=%3Cimg+src%3Dx%3E+secret+detail&state=state-1')

  expect(await screen.findByRole('alert')).toHaveTextContent('Sign-in didn’t complete')
  expect(document.body).not.toHaveTextContent(/access_denied|secret detail/)
})

test('restores a session and stores the rotated refresh token', async () => {
  sessionStorage.setItem(REFRESH_TOKEN_KEY, 'refresh-1')
  fetchMock.mockImplementation(async () => tokens())
  open('/')

  expect(await screen.findByText(SHELL)).toBeInTheDocument()
  expect(body(0).get('refresh_token')).toBe('refresh-1')
  expect(sessionStorage.getItem(REFRESH_TOKEN_KEY)).toBe('refresh-2')
  expect(fetchMock).toHaveBeenCalledTimes(1)
})

test('returns to sign-in when the stored session has expired', async () => {
  sessionStorage.setItem(REFRESH_TOKEN_KEY, 'old')
  fetchMock.mockImplementation(async () => json({ error: 'invalid_grant' }, 400))
  open('/')

  expect(await screen.findByRole('alert')).toHaveTextContent('Your session has ended')
  expect(screen.queryByText(SHELL)).not.toBeInTheDocument()
  expect(sessionStorage.length).toBe(0)
})

test('keeps the refresh token when the sign-in service cannot be reached', async () => {
  sessionStorage.setItem(REFRESH_TOKEN_KEY, 'refresh-1')
  fetchMock.mockRejectedValue(new TypeError('offline'))
  open('/')

  expect(await screen.findByRole('alert')).toHaveTextContent('couldn’t reach the sign-in service')
  expect(screen.queryByText(SHELL)).not.toBeInTheDocument()
  expect(sessionStorage.getItem(REFRESH_TOKEN_KEY)).toBe('refresh-1')
})

test('refreshes before expiry and closes the shell once the session ends', async () => {
  vi.useFakeTimers()
  sessionStorage.setItem(REFRESH_TOKEN_KEY, 'refresh-1')
  fetchMock.mockImplementationOnce(async () => tokens())
  fetchMock.mockImplementation(async () => json({ error: 'invalid_grant' }, 400))
  open('/')
  await act(() => vi.advanceTimersByTimeAsync(0))
  expect(screen.getByText(SHELL)).toBeInTheDocument()

  await act(() => vi.advanceTimersByTimeAsync(14 * 60_000))

  expect(body(1).get('refresh_token')).toBe('refresh-2')
  expect(screen.queryByText(SHELL)).not.toBeInTheDocument()
  expect(screen.getByRole('alert')).toHaveTextContent('Your session has ended')
})

async function signOut() {
  await userEvent.setup().click(await screen.findByRole('button', { name: 'Sign out' }))
  await vi.waitFor(() => expect(navigate).toHaveBeenCalled())
}

test.each([
  ['succeeds', async () => new Response(null, { status: 200 })],
  ['fails', async () => Promise.reject(new TypeError('offline'))],
])('signs out locally and at Cognito when revocation %s', async (_, revocation) => {
  sessionStorage.setItem(REFRESH_TOKEN_KEY, 'refresh-1')
  fetchMock.mockImplementationOnce(async () => tokens())
  fetchMock.mockImplementation(revocation)
  open('/')
  await signOut()

  expect(calledUrl(1)).toBe(`${config.loginUrl}/oauth2/revoke`)
  expect(body(1).get('token')).toBe('refresh-2')
  expect(sessionStorage.length).toBe(0)
  expect(sessions[0].getAccessToken()).toBeUndefined()
  expect(screen.queryByText(SHELL)).not.toBeInTheDocument()
  const url = new URL(navigate.mock.calls[0][0])
  expect(url.origin + url.pathname).toBe(`${config.loginUrl}/logout`)
  expect(Object.fromEntries(url.searchParams)).toEqual({
    client_id: config.clientId,
    logout_uri: `${window.location.origin}/`,
  })
})

test('signs out other open tabs too', async () => {
  sessionStorage.setItem(REFRESH_TOKEN_KEY, 'refresh-1')
  fetchMock.mockImplementationOnce(async () => tokens())
  fetchMock.mockImplementation(async () => new Response(null, { status: 200 }))
  open('/')
  await screen.findByText(SHELL)

  const otherTab = new BroadcastChannel('openchat.auth')
  otherTab.postMessage('sign-out')

  expect(await signInButton()).toBeInTheDocument()
  await vi.waitFor(() => expect(sessionStorage.length).toBe(0))
  expect(navigate).not.toHaveBeenCalled()
  otherTab.close()
})

test('fails closed without complete public settings', () => {
  const env = {
    VITE_COGNITO_LOGIN_URL: `${config.loginUrl}/`,
    VITE_COGNITO_CLIENT_ID: config.clientId,
    VITE_COGNITO_ISSUER: config.issuer,
  }
  expect(readAuthConfig(env)).toEqual(config)
  for (const key of Object.keys(env)) {
    expect(readAuthConfig({ ...env, [key]: '' })).toBeNull()
  }
  expect(readAuthConfig({ ...env, VITE_COGNITO_LOGIN_URL: 'http://insecure' })).toBeNull()

  render(<AuthGate session={null}>{() => <p>{SHELL}</p>}</AuthGate>)
  expect(screen.getByRole('alert')).toHaveTextContent('isn’t set up')
  expect(screen.queryByText(SHELL)).not.toBeInTheDocument()
})
