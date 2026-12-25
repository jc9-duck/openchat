import type { APIGatewayProxyEvent } from 'aws-lambda'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { handler as health } from '../src/health'
import { handler as me } from '../src/me'

const ORIGIN = 'https://openchat.jeffcooper.dev'
const claims = { sub: 'user-1', client_id: 'web-client', token_use: 'access', scope: 'openid' }

function event(authorizer?: object, extra: Partial<APIGatewayProxyEvent> = {}) {
  return {
    headers: {},
    queryStringParameters: null,
    body: null,
    stageVariables: { allowedOrigin: ORIGIN },
    requestContext: { authorizer },
    ...extra,
  } as unknown as APIGatewayProxyEvent
}

beforeEach(() => {
  vi.stubEnv('CLIENT_ID', 'web-client')
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})

afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

test('health answers without any identity', async () => {
  const response = await health(event())
  expect(response.statusCode).toBe(200)
  expect(JSON.parse(response.body)).toEqual({ status: 'ok' })
  expect(response.headers).toMatchObject({ 'access-control-allow-origin': ORIGIN, 'cache-control': 'no-store' })
})

test('returns only the sub of a valid access token', async () => {
  const response = await me(event({ claims: { ...claims, email: 'demo@example.com', username: 'Google_1' } }))
  expect(response.statusCode).toBe(200)
  expect(JSON.parse(response.body)).toEqual({ sub: 'user-1' })
})

test('takes identity from the claims, never from the request', async () => {
  const response = await me(
    event(
      { claims },
      { headers: { 'x-user-id': 'other' }, queryStringParameters: { sub: 'other' }, body: '{"sub":"other"}' },
    ),
  )
  expect(JSON.parse(response.body)).toEqual({ sub: 'user-1' })
})

test.each([
  ['no authorizer context', undefined],
  ['no claims', {}],
  ['another client', { claims: { ...claims, client_id: 'other-client' } }],
  ['no client ID', { claims: { ...claims, client_id: undefined } }],
  ['an ID token', { claims: { ...claims, token_use: 'id', client_id: undefined, aud: 'web-client' } }],
  ['no token type', { claims: { ...claims, token_use: undefined } }],
  ['no sub', { claims: { ...claims, sub: undefined } }],
  ['an empty sub', { claims: { ...claims, sub: '' } }],
])('refuses %s with 401 and CORS', async (_, authorizer) => {
  const response = await me(event(authorizer))
  expect(response.statusCode).toBe(401)
  expect(JSON.parse(response.body)).toEqual({ message: 'Unauthorized' })
  expect(response.headers).toMatchObject({ 'access-control-allow-origin': ORIGIN })
  expect(console.warn).toHaveBeenCalledWith('deny: claims_rejected')
})

test('refuses everyone when the client ID is not configured', async () => {
  vi.stubEnv('CLIENT_ID', '')
  expect((await me(event({ claims: { ...claims, client_id: '' } }))).statusCode).toBe(401)
})

test('ignores the Origin header when choosing the allowed origin', async () => {
  const response = await health(event(undefined, { headers: { origin: 'https://evil.example' } }))
  expect(response.headers?.['access-control-allow-origin']).toBe(ORIGIN)
})
