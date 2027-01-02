import type { APIGatewayProxyEvent } from 'aws-lambda'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { handleChat, type Deps } from '../src/chat/handle'
import { titleFrom, titleModel } from '../src/chat/title'
import { addedModels } from '../src/models/status'
import { SEARCH_SERVER_ID } from '../src/tools/config'
import { passed } from './offered'

// A conversation title (#56): one more model call, under the same limits.

const SECRET = 'very-private-prompt'
const SESSION = '11111111-1111-4111-8111-111111111111'
const env = {
  CLIENT_ID: 'web-client',
  CHAT_ENABLED: 'true',
  TITLES_ENABLED: 'true',
  TITLE_MAX_OUTPUT_TOKENS: '64',
  TITLE_MAX_INPUT_CHARS: '100',
  TITLE_TIMEOUT_MS: '1000',
  DAILY_LIMIT: '100',
  MONTHLY_LIMIT: '2000',
  USAGE_TABLE: 'usage',
  BUDGET_TABLE: 'budget',
  TESTER_BUDGET_USD: '5',
  AUDIT_TABLE: 'audit',
  STATUS_TABLE: 'status',
}

const asked = { title: { user: SECRET, reply: 'An answer' }, session: SESSION }
const delta = (text: string) => ({ contentBlockDelta: { delta: { text }, contentBlockIndex: 0 } })
const events = (text: string) => [
  delta(text),
  { messageStop: { stopReason: 'end_turn' } },
  { metadata: { usage: { inputTokens: 50, outputTokens: 5 } } },
]

interface Setup {
  body?: object
  text?: string
  env?: Record<string, string>
  modelFailure?: Error
  /** Never answers until aborted. */
  hangs?: boolean
  fail?: string
  tools?: Deps['tools']
  modelReady?: () => Promise<void>
}

async function run(setup: Setup = {}) {
  const chunks: string[] = []
  let status = 0
  const bedrock = vi.fn(async (_command: unknown, options: { abortSignal: AbortSignal }) => {
    if (setup.modelFailure) throw setup.modelFailure
    if (setup.hangs) {
      await new Promise((_, reject) => options.abortSignal.addEventListener('abort', () => reject(new Error(SECRET))))
    }
    return {
      stream: (async function* () {
        yield* events(setup.text ?? 'Planning a garden')
      })(),
    }
  })
  const writes: { table: string; input: Record<string, unknown> }[] = []
  const dynamo = {
    send: async (command: { constructor: { name: string }; input: Record<string, unknown> }) => {
      if (command.constructor.name === 'GetItemCommand') return { Item: { status: { S: JSON.stringify(passed) } } }
      const items = (command.input.TransactItems ?? []) as { Update: { TableName: string } }[]
      for (const { Update } of items) {
        if (Update.TableName === setup.fail) throw new Error(SECRET)
        writes.push({ table: Update.TableName, input: Update as unknown as Record<string, unknown> })
      }
      return {}
    },
  }
  await handleChat(
    {
      body: JSON.stringify(setup.body ?? asked),
      isBase64Encoded: false,
      stageVariables: { allowedOrigin: 'https://chat.example.com' },
      requestContext: { authorizer: { claims: { sub: 'user-1', client_id: 'web-client', token_use: 'access' } } },
    } as unknown as APIGatewayProxyEvent,
    {
      bedrock: { send: bedrock } as unknown as Deps['bedrock'],
      dynamo: dynamo as unknown as Deps['dynamo'],
      open: (code) => {
        status = code
        return { write: (chunk) => void chunks.push(chunk), end: () => {} }
      },
      env: { ...env, ...setup.env },
      now: () => new Date('2026-12-25T12:00:00Z'),
      budgetMs: 5000,
      ...(setup.modelReady && { modelReady: setup.modelReady }),
      tools: setup.tools,
    },
  )
  return { status, body: JSON.parse(chunks.join('')), bedrock, writes }
}

const logged: unknown[][] = []
beforeEach(() => {
  logged.length = 0
  for (const method of ['log', 'info', 'warn', 'error'] as const) {
    vi.spyOn(console, method).mockImplementation((...args) => void logged.push(args))
  }
})
afterEach(() => {
  expect(JSON.stringify(logged)).not.toMatch(/very-private-prompt|garden|user-1/)
  vi.restoreAllMocks()
})

const sent = (bedrock: Awaited<ReturnType<typeof run>>['bedrock']) =>
  (bedrock.mock.calls[0][0] as { input: Record<string, never> }).input

describe('a title', () => {
  test('is written by an offered model, with its limits, and charged to the user', async () => {
    const { status, body, bedrock, writes } = await run({ body: { title: { user: 'x'.repeat(500), reply: 'y' } } })
    expect(status).toBe(200)
    expect(body).toMatchObject({ title: 'Planning a garden', usage: { inputTokens: 50, outputTokens: 5 } })
    expect(body.costUsd).toBeGreaterThan(0)
    expect(sent(bedrock)).toMatchObject({ inferenceConfig: { maxTokens: 64 }, modelId: body.model })
    // Each part is cut to the configured length.
    expect(JSON.stringify(sent(bedrock))).not.toContain('x'.repeat(101))
    // Taken from the budget, given back, counted as a chat, and recorded.
    expect(writes.map((write) => write.table)).toEqual(['budget', 'usage', 'usage', 'audit', 'audit', 'budget', 'audit', 'audit'])
  })

  test('records no content, and no reply of the user’s', async () => {
    const { writes } = await run()
    expect(JSON.stringify(writes)).not.toMatch(/very-private-prompt|garden|An answer/)
    const total = writes.find((write) => JSON.stringify(write.input.Key).includes('total'))!
    expect(JSON.stringify(total.input.ExpressionAttributeValues)).toContain('":replies":{"N":"0"}')
  })

  test('writes no usage record in strict mode', async () => {
    const { status, writes } = await run({ env: { AUDIT_MODE: 'strict' } })
    expect(status).toBe(200)
    expect(writes.some((write) => write.table === 'audit')).toBe(false)
  })
})

describe('no model is called', () => {
  test.each([
    ['titles are off', { env: { TITLES_ENABLED: 'false' } }, 503],
    ['chat is off', { env: { CHAT_ENABLED: 'false' } }, 503],
    ['the daily limit is 0', { env: { DAILY_LIMIT: '0' } }, 429],
    ['the budget cannot be read', { fail: 'budget' }, 502],
    ['the usage record cannot be written', { fail: 'audit' }, 502],
    ['the browser names a model', { body: { ...asked, model: 'x' } }, 400],
    ['a part is too long', { body: { title: { user: 'x'.repeat(4001), reply: 'y' } } }, 400],
  ])('when %s', async (_, setup, code) => {
    const { status, bedrock } = await run(setup as Setup)
    expect(status).toBe(code)
    expect(bedrock).not.toHaveBeenCalled()
  })
})

// #262: a title request names the same sites a chat message may not.
describe('a blocked site', () => {
  const searchOn = (checked: string[][] = []): Deps['tools'] => ({
    request: async () => {
      throw new Error('no tool is called for a title')
    },
    servers: [{ id: SEARCH_SERVER_ID, name: 'Web search', endpoint: '', tools: [] }],
    signingKey: 'k',
    blockedDomains: ['listed.example'],
    checkDomains: async (hosts) => {
      checked.push([...hosts])
      return new Map(hosts.map((host) => [host, host === 'bad.example' ? 'blocked' : 'passed'] as const))
    },
  })
  const title = (user: string, reply = 'An answer') => ({ title: { user, reply } })

  test.each([
    ['the user’s text names a listed one', title('open www.listed.example')],
    ['the reply names a listed one', title('Hello', 'See listed.example/a')],
    ['the user’s text names one the check blocks', title('open bad.example')],
  ])('is refused before anything is counted or called when %s', async (_, body) => {
    const { status, body: answer, bedrock, writes } = await run({ body, tools: searchOn() })
    expect([status, answer]).toEqual([400, { code: 'blocked_site' }])
    expect(bedrock).not.toHaveBeenCalled()
    expect(writes).toEqual([])
  })

  test('is never looked up from the reply, which is the model’s words', async () => {
    const checked: string[][] = []
    const { status } = await run({ body: title('about ok.example', 'See bad.example'), tools: searchOn(checked) })
    expect(status).toBe(200)
    expect(checked).toEqual([['ok.example']])
  })

  test('is not looked for while search is off', async () => {
    const { status } = await run({ body: title('open listed.example'), tools: { ...searchOn()!, servers: [] } })
    expect(status).toBe(200)
  })
})

describe('failure', () => {
  test('of the model gives a code, never its words', async () => {
    const { status, body } = await run({ modelFailure: Object.assign(new Error(SECRET), { name: 'ThrottlingException' }) })
    expect([status, body]).toEqual([502, { code: 'throttled' }])
  })

  test('to answer in time is given up', async () => {
    const { status, body } = await run({ hangs: true, env: { TITLE_TIMEOUT_MS: '20' } })
    expect([status, body]).toEqual([502, { code: 'timeout' }])
  })

  test('to write anything gives no title', async () => {
    const { status, body } = await run({ text: ' \n ' })
    expect([status, body]).toEqual([502, { code: 'failed' }])
  })
})

test('the model’s words are made one plain, short line', () => {
  expect(titleFrom('\n**Title: "Planning a garden."**\nmore')).toBe('Planning a garden')
  expect(titleFrom('a\u202Eb')).toBe('ab')
  expect(Array.from(titleFrom('🌱'.repeat(100))!)).toHaveLength(60)
  expect(titleFrom('""')).toBeNull()
})

test('the cheapest offered model is used unless an offered one is named', () => {
  const offered = addedModels(passed as never, 4096)
  const cost = (id: string) => {
    const { price } = offered.find((model) => model.id === id)!
    return price.inputUsdPerMillion + price.outputUsdPerMillion
  }
  const cheapest = titleModel(offered)!
  expect(Math.min(...offered.map((model) => cost(model.id)))).toBe(cost(cheapest.choice.modelId))
  expect(titleModel(offered, offered.at(-1)!.id)!.choice.modelId).toBe(offered.at(-1)!.id)
  expect(titleModel(offered, 'not.offered')!.choice.modelId).toBe(cheapest.choice.modelId)
  expect(titleModel([])).toBeNull()
})

// #334: the model is in another account, and its role cannot be assumed.
test('a model role that cannot be assumed costs a title nothing', async () => {
  const { status, body, bedrock, writes } = await run({
    modelReady: async () => {
      throw new Error(SECRET)
    },
  })
  expect([status, body]).toEqual([503, { code: 'unavailable' }])
  expect(bedrock).not.toHaveBeenCalled()
  expect(writes).toEqual([])
  expect(logged).toEqual([['chat_title_failed: model_role']])
})
