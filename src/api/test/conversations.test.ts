import { readFileSync } from 'node:fs'
import type { APIGatewayProxyEvent } from 'aws-lambda'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { handleConversations } from '../src/conversations/handle'
import { MAX_USER_CHARS, titleOf } from '../src/conversations/limits'
import { fakeAws, idToken, KEYS, ROLE } from './fake-aws'

const SECRET = 'very-private-content'
const ID = '11111111-1111-4111-8111-111111111111'
const OTHER = '22222222-2222-4222-8222-222222222222'
const env = {
  CLIENT_ID: 'web-client',
  BUCKET: 'bucket',
  TABLE: 'table',
  DATA_ROLE_ARN: ROLE,
  USER_KEYS: JSON.stringify(KEYS),
  MAX_CONVERSATIONS: '3',
  MAX_MESSAGES: '10',
  MAX_BYTES: '20000',
  MAX_VERSIONS: '5',
}

const messages = [
  { role: 'user', content: SECRET },
  { role: 'assistant', content: 'reply' },
]

let aws: ReturnType<typeof fakeAws>
let logs: unknown[]
let clock: number

beforeEach(() => {
  aws = fakeAws()
  logs = []
  clock = Date.parse('2026-12-26T00:00:00Z')
  for (const level of ['log', 'info', 'warn', 'error'] as const) {
    vi.spyOn(console, level).mockImplementation((...args) => void logs.push(...args))
  }
})

afterEach(() => {
  // Nothing logged may hold content or a token.
  expect(JSON.stringify(logs)).not.toContain(SECRET)
  expect(JSON.stringify(logs)).not.toContain(idToken('alice'))
  vi.restoreAllMocks()
})

interface Options {
  sub?: string
  id?: string | null
  body?: unknown
  token?: string | null
  claims?: object
  env?: Record<string, string>
}

async function call(method: string, options: Options = {}) {
  const sub = options.sub ?? 'alice'
  const token = options.token === undefined ? idToken(sub) : options.token
  const event = {
    httpMethod: method,
    headers: token === null ? {} : { 'X-Id-Token': token },
    pathParameters: options.id === null ? null : { id: options.id ?? ID },
    body: options.body === undefined ? null : typeof options.body === 'string' ? options.body : JSON.stringify(options.body),
    isBase64Encoded: false,
    stageVariables: { allowedOrigin: 'https://openchat.jeffcooper.dev' },
    requestContext: { authorizer: { claims: options.claims ?? { sub, client_id: 'web-client', token_use: 'access' } } },
  } as unknown as APIGatewayProxyEvent

  const response = await handleConversations(event, {
    sts: aws.sts,
    clients: aws.clients,
    env: { ...env, ...options.env },
    now: () => new Date((clock += 1000)),
  })
  return { status: response.statusCode, body: JSON.parse(response.body) }
}

const put = (version: number, options: Options = {}) => call('PUT', { body: { version, messages }, ...options })
const listOf = async (sub = 'alice') => (await call('GET', { sub, id: null })).body.conversations

describe('each operation', () => {
  test('saves, lists, reads, replaces and deletes', async () => {
    expect(await put(0)).toMatchObject({ status: 200, body: { id: ID, version: 1, state: 'saved', title: SECRET } })
    expect(await listOf()).toEqual([expect.objectContaining({ id: ID, title: SECRET, version: 1 })])

    const longer = [...messages, { role: 'user', content: 'again' }]
    expect((await call('PUT', { body: { version: 1, messages: longer } })).body.version).toBe(2)
    expect((await call('GET')).body.messages).toEqual(longer)
    expect(aws.objects.get(`users/alice/${ID}.json`)).toHaveLength(2)

    expect(await call('DELETE')).toEqual({ status: 200, body: { id: ID, deleted: true } })
    expect(aws.objects.size).toBe(0)
    expect(aws.items.size).toBe(0)
    expect((await call('GET')).status).toBe(404)
  })

  test('writes with the caller’s own key and keeps the title encrypted', async () => {
    await put(0)
    await put(0, { sub: 'bob' })
    expect(aws.objects.get(`users/alice/${ID}.json`)![0].keyId).toBe(KEYS.alice)
    expect(aws.objects.get(`users/bob/${ID}.json`)![0].keyId).toBe(KEYS.bob)
    const item = aws.items.get(`alice/${ID}`)!
    expect(Object.keys(item).sort()).toEqual(['createdAt', 'id', 'sealed', 'state', 'sub', 'updatedAt', 'version'])
  })

  test('lists newest first', async () => {
    await put(0)
    await put(0, { id: OTHER })
    expect((await listOf()).map((c: { id: string }) => c.id)).toEqual([OTHER, ID])
  })

  test('reads a missing, an empty and a populated conversation', async () => {
    expect((await call('GET')).status).toBe(404)
    aws.state.fail = 'PutObject'
    await put(0)
    aws.state.fail = undefined
    expect((await call('GET')).body).toMatchObject({ state: 'incomplete', messages: [] })
    await put(0)
    expect((await call('GET')).body.messages).toEqual(messages)
  })

  test('deleting something that is not there succeeds', async () => {
    expect((await call('DELETE')).status).toBe(200)
  })
})

describe('two devices', () => {
  test('refuses a stale save and changes nothing', async () => {
    await put(0)
    await put(1)
    expect(await put(1)).toEqual({ status: 409, body: { code: 'version_conflict' } })
    expect(await put(0)).toEqual({ status: 409, body: { code: 'version_conflict' } })
    expect((await call('GET')).body.version).toBe(2)
  })

  test('does not bring back a deleted conversation', async () => {
    await put(0)
    await call('DELETE')
    expect((await put(1)).status).toBe(404)
    expect(aws.objects.size).toBe(0)
  })

  test('keeps the version when a retried update is refused after it landed', async () => {
    aws.state.retryUpdate = true
    expect((await put(0)).status).toBe(200)
    expect((await call('GET')).body.messages).toEqual(messages)
  })

  test('removes its own version when another save wins', async () => {
    await put(0)
    aws.state.beforeUpdate = () => {
      aws.items.get(`alice/${ID}`)!.version = { N: '9' }
    }
    expect((await put(1)).status).toBe(409)
    expect(aws.objects.get(`users/alice/${ID}.json`)).toHaveLength(1)
  })
})

describe('partial failures', () => {
  test.each(['PutObject', 'Encrypt', 'UpdateItem'])('a save failing at %s keeps the old version readable', async (step) => {
    await put(0)
    aws.state.fail = step
    expect((await put(1)).status).toBe(500)
    aws.state.fail = undefined
    expect((await call('GET')).body).toMatchObject({ version: 1, messages })
    await call('DELETE')
    expect(aws.objects.size).toBe(0)
  })

  test.each(['PutObject', 'Encrypt', 'UpdateItem'])('a first save failing at %s stays listed and deletable', async (step) => {
    aws.state.fail = step
    await put(0)
    aws.state.fail = undefined
    expect(await listOf()).toEqual([expect.objectContaining({ id: ID, state: 'incomplete' })])
    await call('DELETE')
    expect(aws.objects.size + aws.items.size).toBe(0)
  })

  test.each(['UpdateItem', 'ListObjectVersions', 'DeleteObjects', 'DeleteItem'])(
    'a delete failing at %s reports it, and a retry finishes',
    async (step) => {
      await put(0)
      aws.state.fail = step
      expect(await call('DELETE')).toEqual({ status: 502, body: { code: 'delete_incomplete' } })
      expect(aws.items.size).toBe(1)
      aws.state.fail = undefined
      expect((await call('DELETE')).status).toBe(200)
      expect(aws.objects.size + aws.items.size).toBe(0)
    },
  )

  test('refuses a document that was swapped', async () => {
    await put(0)
    aws.objects.get(`users/alice/${ID}.json`)![0].body = '{"messages":[]}'
    expect(await call('GET')).toEqual({ status: 500, body: { code: 'integrity_failed' } })
  })
})

// F-25. The live smoke script checks the same against real IAM and KMS.
describe('tenant isolation', () => {
  beforeEach(async () => {
    await put(0)
  })

  test('bob cannot list, read, change or delete alice’s by changing IDs', async () => {
    expect(await listOf('bob')).toEqual([])
    expect((await call('GET', { sub: 'bob' })).status).toBe(404)
    expect((await put(1, { sub: 'bob' })).status).toBe(404)
    expect((await call('DELETE', { sub: 'bob' })).status).toBe(200)
    expect((await call('GET')).body.messages).toEqual(messages)
  })

  test.each(['sub', 'userId', 'keyId', 'kmsKeyId', 'title'])('rejects %s in a request', async (field) => {
    expect((await call('PUT', { sub: 'bob', body: { version: 0, messages, [field]: 'alice' } })).status).toBe(400)
  })

  test.each([
    ['another user’s ID token', { sub: 'bob', token: idToken('alice') }],
    ['no ID token', { token: null }],
    ['an unreadable ID token', { token: 'nonsense' }],
    ['another client', { claims: { sub: 'alice', client_id: 'other', token_use: 'access' } }],
    ['an ID token as the access token', { claims: { sub: 'alice', aud: 'web-client', token_use: 'id' } }],
  ])('refuses %s before asking AWS for anything', async (_, options) => {
    aws.calls.length = 0
    expect((await call('GET', options as Options)).status).toBe(401)
    expect(aws.calls).toEqual([])
  })

  test.each(['carol', 'constructor', '__proto__'])('gives %s, with no key, nothing', async (sub) => {
    aws.calls.length = 0
    expect(await call('GET', { sub, id: null })).toEqual({ status: 403, body: { code: 'saving_unavailable' } })
    expect(aws.calls).toEqual([])
  })
})

describe('bad requests and limits', () => {
  test.each([
    ['a bad ID', { id: '../../bob' }],
    ['no body', { body: '' }],
    ['not JSON', { body: SECRET }],
    ['no messages', { body: { version: 0, messages: [] } }],
    ['a reply first', { body: { version: 0, messages: [messages[1]] } }],
    ['too long', { body: { version: 0, messages: [{ role: 'user', content: 'x'.repeat(MAX_USER_CHARS + 1) }] } }],
    ['too many', { body: { version: 0, messages: Array(11).fill(messages[0]) } }],
    ['too large', { body: { version: 0, messages: Array(6).fill({ role: 'user', content: 'x'.repeat(4000) }) } }],
    ['a system message', { body: { version: 0, messages: [{ role: 'system', content: 'x' }] } }],
  ])('refuses %s', async (_, options) => {
    expect(await call('PUT', { body: { version: 0, messages }, ...options })).toEqual({
      status: 400,
      body: { code: 'invalid_request' },
    })
  })

  test('caps conversations and saves', async () => {
    for (const last of ['1', '2', '3']) await put(0, { id: ID.slice(0, -1) + last })
    expect((await put(0, { id: OTHER })).body).toEqual({ code: 'limit_reached' })
    for (let version = 1; version < 5; version++) await put(version)
    expect((await put(5)).body).toEqual({ code: 'limit_reached' })
  })

  test('answers safely when AWS fails', async () => {
    aws.state.fail = 'Query'
    expect(await call('GET', { id: null })).toEqual({ status: 500, body: { code: 'failed' } })
  })

  test('makes a one-line title that splits no character', () => {
    expect(titleOf([{ role: 'user', content: `a\n\n b ${'🙂'.repeat(80)}` }])).toBe(`a b ${'🙂'.repeat(56)}`)
  })
})

// The policies themselves are only proven live; these catch an accidental edit.
describe('infrastructure', () => {
  const read = (file: string) => readFileSync(new URL(`../../../infra/dev/${file}`, import.meta.url), 'utf8')
  const tf = read('conversations.tf')

  test('limits the data role and each key to the signed-in sub', () => {
    expect(tf).toContain('users/$${${local.issuer_host}:sub}/*')
    expect(tf).toContain('"dynamodb:LeadingKeys" = "$${${local.issuer_host}:sub}"')
    expect(tf).toContain('"${local.issuer_host}:sub" = local.conversation_subs[each.key]')
  })

  test('gives the chat role no access to saved conversations', () => {
    expect(read('chat.tf')).not.toMatch(/conversation|kms:|s3:/i)
  })
})
