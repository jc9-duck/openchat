import type { APIGatewayProxyEvent } from 'aws-lambda'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { effortsFor, findChoice } from '../src/chat/catalog'
import { handleChat, type Deps } from '../src/chat/handle'
import { MAX_ASSISTANT_CHARS, MAX_MESSAGES, MAX_USER_CHARS, readRequest } from '../src/chat/limits'
import { CHOICES, IDS, passed } from './offered'
import { CANNOT_SAVE } from '../src/memory/chat'
import { isBudget } from './fake-budget'

const ORIGIN = 'https://chat.example.com'
const SECRET = 'very-private-prompt'
const claims = { sub: 'user-1', client_id: 'web-client', token_use: 'access' }
const env = {
  CLIENT_ID: 'web-client',
  CHAT_ENABLED: 'true',
  MAX_OUTPUT_TOKENS: '1024',
  DAILY_LIMIT: '100',
  MONTHLY_LIMIT: '2000',
  USAGE_TABLE: 'usage',
  BUDGET_TABLE: 'budget',
  TESTER_BUDGET_USD: '5',
  // Usage records have their own tests (audit.test.ts).
  AUDIT_MODE: 'strict',
  STATUS_TABLE: 'status',
}

const user = (content: string) => ({ role: 'user', content })
const assistant = (content: string) => ({ role: 'assistant', content })
const body = (...messages: unknown[]) => JSON.stringify({ messages })

const delta = (text: string) => ({ contentBlockDelta: { delta: { text }, contentBlockIndex: 0 } })
const stop = { messageStop: { stopReason: 'end_turn' } }
const named = (name: string) => Object.assign(new Error(`${name}: ${SECRET}`), { name })

async function* stream(events: unknown[], failure?: Error) {
  yield* events
  if (failure) throw failure
}

interface Setup {
  events?: unknown[]
  streamFailure?: Error
  modelFailure?: Error
  counterFailure?: unknown
  /** Thrown by the first counts, one each; the next one succeeds. */
  counterFailures?: unknown[]
  statusFailure?: Error
  status?: object | null
  env?: Record<string, string>
  body?: string | null
  claims?: object
  budgetMs?: number
  modelReady?: () => Promise<void>
}

async function run(setup: Setup = {}) {
  const chunks: string[] = []
  const opened: { status: number; headers: Record<string, string> }[] = []
  let ended = false
  const bedrock = vi.fn(async () => {
    if (setup.modelFailure) throw setup.modelFailure
    return { stream: stream(setup.events ?? [delta('Hel'), delta('lo'), stop], setup.streamFailure) }
  })
  const failures = [...(setup.counterFailures ?? [])]
  const dynamo = vi.fn<(command?: unknown) => Promise<object>>(async () => {
    const failure = failures.shift() ?? setup.counterFailure
    if (failure) throw failure
    return {}
  })
  const event = {
    body: setup.body === undefined ? body(user(SECRET)) : setup.body,
    isBase64Encoded: false,
    stageVariables: { allowedOrigin: ORIGIN },
    requestContext: { authorizer: { claims: setup.claims ?? claims } },
  } as unknown as APIGatewayProxyEvent

  await handleChat(event, {
    bedrock: { send: bedrock } as unknown as Deps['bedrock'],
    // `dynamo` counts only the usage table: reading the model list is not a cost.
    dynamo: {
      send: async (command: { constructor: { name: string } }) => {
        if (isBudget(command)) return {}
        if (command.constructor.name !== 'GetItemCommand') return dynamo(command)
        if (setup.statusFailure) throw setup.statusFailure
        const status = setup.status === undefined ? passed : setup.status
        return { Item: status ? { status: { S: JSON.stringify(status) } } : undefined }
      },
    } as unknown as Deps['dynamo'],
    open: (status, headers) => {
      opened.push({ status, headers })
      return {
        write: (chunk) => void chunks.push(chunk),
        end: () => {
          ended = true
        },
      }
    },
    env: { ...env, ...setup.env },
    now: () => new Date('2026-12-25T23:59:00Z'),
    budgetMs: setup.budgetMs ?? 1000,
    ...(setup.modelReady && { modelReady: setup.modelReady }),
  })

  expect(opened).toHaveLength(1)
  expect(ended).toBe(true)
  const lines = chunks.join('').split('\n').filter(Boolean)
  return { ...opened[0], lines: lines.map((line) => JSON.parse(line)), chunks, bedrock, dynamo }
}

const logged: unknown[][] = []
beforeEach(() => {
  logged.length = 0
  for (const method of ['log', 'info', 'warn', 'error'] as const) {
    vi.spyOn(console, method).mockImplementation((...args) => void logged.push(args))
  }
})
afterEach(() => {
  // Nothing a person typed, or a model or AWS said, reaches the logs.
  expect(JSON.stringify(logged)).not.toMatch(/very-private-prompt|Hel|user-1|demo@/)
  vi.restoreAllMocks()
})

test('streams each piece as it arrives, then says it is done', async () => {
  const result = await run()

  expect(result.status).toBe(200)
  expect(result.headers).toMatchObject({
    'content-type': 'application/x-ndjson',
    'strict-transport-security': 'max-age=31536000',
    'x-content-type-options': 'nosniff',
    'cache-control': 'no-store',
    'access-control-allow-origin': ORIGIN,
    'access-control-expose-headers': 'x-amzn-RequestId',
  })
  expect(result.chunks).toHaveLength(3)
  expect(result.lines).toEqual([
    { type: 'delta', text: 'Hel' },
    { type: 'delta', text: 'lo' },
    { type: 'done', stopReason: 'end_turn' },
  ])
})

const metadata = (usage: object) => ({ metadata: { usage } })

test.each([
  ['the counts', { inputTokens: 12, outputTokens: 34, totalTokens: 46 }, { inputTokens: 12, outputTokens: 34 }, 0.000019],
  [
    'cached input as input',
    { inputTokens: 2, outputTokens: 3, cacheReadInputTokens: 10, cacheWriteInputTokens: 5 },
    { inputTokens: 17, outputTokens: 3 },
    0.000004,
  ],
])('passes on %s Bedrock reports after the reply stops', async (_, reported, usage, costUsd) => {
  const { lines } = await run({ events: [delta('Hel'), stop, metadata(reported)] })

  expect(lines.at(-1)).toEqual({ type: 'done', stopReason: 'end_turn', usage, costUsd })
  // Counts are for the browser only: nothing is logged.
  expect(logged).toEqual([])
})

test.each([
  ['no counts', { events: [delta('Hel'), stop] }],
  ['half the counts', { events: [delta('Hel'), stop, metadata({ inputTokens: 1 })] }],
  ['nonsense counts', { events: [delta('Hel'), stop, metadata({ inputTokens: -1, outputTokens: 1.5 })] }],
  ['a failure after the reply stopped', { events: [delta('Hel'), stop], streamFailure: named('InternalError') }],
])('still completes the reply, without usage, given %s', async (_, setup) => {
  const { lines } = await run(setup)

  expect(lines.at(-1)).toEqual({ type: 'done', stopReason: 'end_turn' })
})

test('sends the default model, its effort, the turns, and a token limit', async () => {
  const { bedrock } = await run({ body: body(user('a'), assistant('b'), user('c')) })

  const [command, options] = bedrock.mock.calls[0] as unknown as [{ input: unknown }, { abortSignal: AbortSignal }]
  expect(command.input).toEqual({
    modelId: IDS[0],
    system: [{ text: CANNOT_SAVE }],
    messages: [
      { role: 'user', content: [{ text: 'a' }] },
      { role: 'assistant', content: [{ text: 'b' }] },
      { role: 'user', content: [{ text: 'c' }] },
    ],
    inferenceConfig: { maxTokens: 1024 },
    additionalModelRequestFields: { reasoning_effort: 'medium' },
  })
  expect(options.abortSignal).toBeInstanceOf(AbortSignal)
})

test('drops reasoning and events it does not know', async () => {
  const { lines } = await run({
    events: [
      { messageStart: { role: 'assistant' } },
      { contentBlockDelta: { delta: { reasoningContent: { text: 'thinking' } } } },
      {},
      { somethingNew: true },
      { contentBlockDelta: {} },
      delta('Hel'),
      stop,
      { metadata: { usage: {} } },
    ],
  })
  expect(lines).toEqual([
    { type: 'delta', text: 'Hel' },
    { type: 'done', stopReason: 'end_turn' },
  ])
})

test.each([
  ['ThrottlingException', 429, 'throttled'],
  ['AccessDeniedException', 502, 'model_unavailable'],
  ['ResourceNotFoundException', 502, 'model_unavailable'],
  ['ModelTimeoutException', 504, 'timeout'],
  ['ServiceUnavailableException', 503, 'unavailable'],
  ['ValidationException', 500, 'failed'],
])('answers %s before the reply with %i %s', async (name, status, code) => {
  const result = await run({ modelFailure: named(name) })

  expect(result.status).toBe(status)
  expect(result.lines).toEqual([{ code }])
  expect(logged).toEqual([[`chat_failed: ${code}`]])
})

test.each([
  ['a thrown error', { streamFailure: named('throttlingException') }, 'throttled'],
  ['a modeled error event', { events: [delta('Hel'), { modelStreamErrorException: { message: SECRET } }] }, 'broken'],
  ['an early end', { events: [delta('Hel')] }, 'broken'],
  ['a malformed event', { events: [delta('Hel'), null] }, 'broken'],
])('reports %s during the reply as a final error event', async (_, setup, code) => {
  const result = await run({ events: [delta('Hel')], ...setup })

  expect(result.status).toBe(200)
  expect(result.lines).toEqual([
    { type: 'delta', text: 'Hel' },
    { type: 'error', code },
  ])
})

test('reports a timeout when the model takes too long', async () => {
  const chunks: string[] = []
  await handleChat(
    {
      body: body(user('hi')),
      requestContext: { authorizer: { claims } },
    } as unknown as APIGatewayProxyEvent,
    {
      bedrock: {
        send: (_: unknown, { abortSignal }: { abortSignal: AbortSignal }) =>
          new Promise((_, reject) => abortSignal.addEventListener('abort', () => reject(named('Anything')))),
      } as unknown as Deps['bedrock'],
      dynamo: {
        send: async () => ({ Item: { status: { S: JSON.stringify(passed) } } }),
      } as unknown as Deps['dynamo'],
      open: () => ({ write: (chunk) => void chunks.push(chunk), end: () => {} }),
      env,
      now: () => new Date(),
      budgetMs: 10,
    },
  )
  expect(chunks).toEqual(['{"code":"timeout"}'])
})

describe('the spending cap', () => {
  test('counts the day and month together before calling the model', async () => {
    const { dynamo, bedrock } = await run()

    const [command] = dynamo.mock.calls[0] as unknown as [{ input: { TransactItems: { Update: never }[] } }]
    const updates = command.input.TransactItems.map((item) => item.Update) as unknown as {
      Key: { period: { S: string } }
      ConditionExpression: string
      ExpressionAttributeValues: Record<string, { N: string }>
    }[]
    expect(updates.map((u) => u.Key.period.S)).toEqual(['day#2026-12-25', 'month#2026-12'])
    expect(updates.map((u) => u.ExpressionAttributeValues[':limit'].N)).toEqual(['100', '2000'])
    expect(updates[0].ConditionExpression).toBe('attribute_not_exists(#used) OR #used < :limit')
    expect(dynamo.mock.invocationCallOrder[0]).toBeLessThan(bedrock.mock.invocationCallOrder[0])
  })

  const cancelled = (...codes: string[]) =>
    Object.assign(named('TransactionCanceledException'), { CancellationReasons: codes.map((Code) => ({ Code })) })

  test.each([
    [['ConditionalCheckFailed', 'None'], 'day_limit'],
    [['None', 'ConditionalCheckFailed'], 'month_limit'],
    [['ConditionalCheckFailed', 'ConditionalCheckFailed'], 'month_limit'],
  ])('refuses at the limit without calling the model (%s)', async (codes, code) => {
    const result = await run({ counterFailure: cancelled(...codes) })

    expect(result.status).toBe(429)
    expect(result.lines).toEqual([{ code }])
    expect(result.bedrock).not.toHaveBeenCalled()
  })

  test.each([
    ['the day count', ['TransactionConflict', 'None']],
    ['the month count', ['None', 'TransactionConflict']],
    ['both counts', ['TransactionConflict', 'TransactionConflict']],
  ])('tries again when another chat holds %s, then calls the model once', async (_, codes) => {
    const result = await run({ counterFailures: [cancelled(...codes), cancelled(...codes)] })

    expect(result.status).toBe(200)
    // Two cancelled transactions wrote nothing; the third counts the chat, and no more follow.
    expect(result.dynamo).toHaveBeenCalledTimes(3)
    expect(result.bedrock).toHaveBeenCalledTimes(1)
    expect(result.dynamo.mock.invocationCallOrder[2]).toBeLessThan(result.bedrock.mock.invocationCallOrder[0])
  })

  test('says to try again if the counts stay busy', async () => {
    const random = vi.spyOn(Math, 'random')
    const result = await run({ counterFailure: cancelled('TransactionConflict', 'None') })

    expect(result.status).toBe(429)
    expect(result.lines).toEqual([{ code: 'throttled' }])
    expect(result.dynamo).toHaveBeenCalledTimes(4)
    expect(random).toHaveBeenCalledTimes(3)
    expect(result.bedrock).not.toHaveBeenCalled()
    expect(logged).toEqual([['chat_refused: throttled']])
  })

  test.each([
    [['ConditionalCheckFailed', 'TransactionConflict'], 'day_limit'],
    [['TransactionConflict', 'ConditionalCheckFailed'], 'month_limit'],
  ])('does not try again when a limit is reached as well (%s)', async (codes, code) => {
    const result = await run({ counterFailure: cancelled(...codes) })

    expect(result.lines).toEqual([{ code }])
    expect(result.dynamo).toHaveBeenCalledTimes(1)
    expect(result.bedrock).not.toHaveBeenCalled()
  })

  test.each([
    ['the limit is reached', cancelled('ConditionalCheckFailed', 'None'), 'day_limit'],
    ['the table fails', named('AccessDeniedException'), 'failed'],
  ])('stops if, on trying again, %s', async (_, then, code) => {
    const result = await run({ counterFailures: [cancelled('TransactionConflict', 'None'), then] })

    expect(result.lines).toEqual([{ code }])
    expect(result.dynamo).toHaveBeenCalledTimes(2)
    expect(result.bedrock).not.toHaveBeenCalled()
  })

  test.each([
    ['the table cannot be reached', named('AccessDeniedException')],
    ['the cancellation is for something else', cancelled('ValidationError', 'None')],
    // The write may have happened, so trying again could count the chat twice.
    ['the outcome is unknown', named('InternalServerError')],
  ])('counts only once when %s', async (_, failure) => {
    const result = await run({ counterFailure: failure })

    expect(result.dynamo).toHaveBeenCalledTimes(1)
    expect(result.bedrock).not.toHaveBeenCalled()
  })

  test.each([
    ['the table cannot be reached', { counterFailure: named('AccessDeniedException') }],
    ['no table is configured', { env: { USAGE_TABLE: '' } }],
    ['no token limit is configured', { env: { MAX_OUTPUT_TOKENS: '' } }],
  ])('refuses when %s', async (_, setup) => {
    const result = await run(setup)

    expect(result.status).toBeGreaterThanOrEqual(429)
    expect(result.bedrock).not.toHaveBeenCalled()
  })

  test.each(['0', '', 'many'])('allows nothing with a daily limit of "%s"', async (limit) => {
    const result = await run({ env: { DAILY_LIMIT: limit } })

    expect(result.lines).toEqual([{ code: 'day_limit' }])
    expect(result.bedrock).not.toHaveBeenCalled()
  })

  test('can be switched off', async () => {
    const result = await run({ env: { CHAT_ENABLED: 'false' } })

    expect(result.status).toBe(503)
    expect(result.dynamo).not.toHaveBeenCalled()
    expect(result.bedrock).not.toHaveBeenCalled()
  })
})

test.each([
  ['another client', { claims: { ...claims, client_id: 'other' } }, 401],
  ['an ID token', { claims: { ...claims, token_use: 'id' } }, 401],
  ['a bad body', { body: '{}' }, 400],
])('refuses %s before counting or calling anything', async (_, setup, status) => {
  const result = await run(setup)

  expect(result.status).toBe(status)
  expect(result.headers['access-control-allow-origin']).toBe(ORIGIN)
  expect(result.dynamo).not.toHaveBeenCalled()
  expect(result.bedrock).not.toHaveBeenCalled()
})

describe('request validation', () => {
  const turns = (count: number) =>
    Array.from({ length: count }, (_, i) => (i % 2 === 0 ? user('q') : assistant('a')))

  test.each([
    ['one message', body(user('hi'))],
    ['the most turns', body(...turns(MAX_MESSAGES - 1))],
    ['the longest messages', body(user('x'.repeat(MAX_USER_CHARS)), assistant('y'.repeat(MAX_ASSISTANT_CHARS)), user('z'))],
  ])('accepts %s', (_, value) => expect(readRequest(value)).not.toBeNull())

  test('reads a base64 body', () => {
    expect(readRequest(Buffer.from(body(user('hi'))).toString('base64'), true)?.turns).toEqual([user('hi')])
  })

  test.each([
    ['nothing', null],
    ['text that is not JSON', 'hi'],
    ['no messages', body()],
    ['an unknown field', JSON.stringify({ messages: [user('hi')], modelId: 'other' })],
    ['a model that is not text', JSON.stringify({ messages: [user('hi')], model: ['a'] })],
    ['an effort that is not text', JSON.stringify({ messages: [user('hi')], effort: 3 })],
    ['a system prompt', JSON.stringify({ messages: [user('hi')], system: 'x' })],
    ['a token limit', JSON.stringify({ messages: [user('hi')], maxTokens: 9999 })],
    ['a system turn', body({ role: 'system', content: 'x' })],
    ['extra message fields', body({ ...user('hi'), name: 'x' })],
    ['a non-text message', body({ role: 'user', content: [{ text: 'hi' }] })],
    ['a blank message', body(user('  '))],
    ['an assistant turn last', body(user('a'), assistant('b'))],
    ['two user turns in a row', body(user('a'), user('b'), user('c'))],
    ['too many turns', body(...turns(MAX_MESSAGES + 1))],
    ['a long user message', body(user('x'.repeat(MAX_USER_CHARS + 1)))],
    ['a long assistant message', body(user('a'), assistant('y'.repeat(MAX_ASSISTANT_CHARS + 1)), user('b'))],
    ['a large body', body(...turns(10).map((t) => ({ ...t, content: '€'.repeat(3_900) })), user('q'))],
  ])('refuses %s', (_, value) => expect(readRequest(value)).toBeNull())
})

describe('which model is called', () => {
  const asking = (choice: object) => JSON.stringify({ messages: [user('hi')], ...choice })
  const input = (result: Awaited<ReturnType<typeof run>>) =>
    (result.bedrock.mock.calls[0] as unknown as [{ input: Record<string, unknown> }])[0].input

  test.each(CHOICES)('sends $modelId at effort $effort', async ({ modelId, effort, requestFields }) => {
    const result = await run({ body: asking({ model: modelId, ...(effort && { effort }) }) })

    expect(result.status).toBe(200)
    expect(input(result).modelId).toBe(modelId)
    expect(input(result).additionalModelRequestFields).toEqual(requestFields)
  })

  test.each([
    ['a model that is not offered', { model: 'anthropic.claude-opus-5-6' }, 'model_unavailable'],
    ['an inference profile of an offered model', { model: `us.${IDS[0]}` }, 'model_unavailable'],
    ['a level the model does not take', { model: 'openai.gpt-oss-120b-1:0', effort: 'none' }, 'invalid_request'],
    ['a level for a model without one', { model: 'qwen.qwen3-next-80b-a3b', effort: 'low' }, 'invalid_request'],
  ])('refuses %s before counting or calling anything', async (_, choice, code) => {
    const result = await run({ body: asking(choice) })

    expect(result.status).toBe(400)
    expect(result.lines).toEqual([{ code }])
    expect(result.dynamo).not.toHaveBeenCalled()
    expect(result.bedrock).not.toHaveBeenCalled()
  })

  test('calls nothing before a check has passed, even the preferred model', async () => {
    const result = await run({ status: null, body: asking({ model: IDS[0] }) })

    expect(result.lines).toEqual([{ code: 'model_unavailable' }])
    expect(result.dynamo).not.toHaveBeenCalled()
    expect(result.bedrock).not.toHaveBeenCalled()
  })

  test('calls nothing when the list cannot be read', async () => {
    const result = await run({ statusFailure: named('InternalServerError') })

    expect(result.status).toBe(503)
    expect(result.lines).toEqual([{ code: 'unavailable' }])
    expect(result.dynamo).not.toHaveBeenCalled()
    expect(result.bedrock).not.toHaveBeenCalled()
  })

  test.each([
    'The provided model identifier is invalid.',
    'Invocation of model ID x with on-demand throughput isn’t supported.',
  ])('reports a model Bedrock cannot serve: %s', async (message) => {
    const error = Object.assign(new Error(`${message} ${SECRET}`), { name: 'ValidationException' })
    const result = await run({ modelFailure: error })

    expect(result.lines).toEqual([{ code: 'model_unavailable' }])
  })

  test('does not blame the model when the usage table refuses', async () => {
    const result = await run({ counterFailure: named('AccessDeniedException') })

    expect(result.lines).toEqual([{ code: 'failed' }])
  })

  test('without a model, takes the default', async () => {
    expect(input(await run({ body: asking({}) })).modelId).toBe(IDS[0])
    const offered = IDS.map((id) => ({ id, efforts: effortsFor(id) }))
    expect(findChoice(offered, undefined, undefined, IDS[1])).toMatchObject({ modelId: IDS[1], effort: 'medium' })
    expect(findChoice([], undefined, undefined, undefined)).toBe('unknown_model')
    expect(findChoice([{ id: IDS[0], efforts: ['none', 'high'] }], IDS[0])).toMatchObject({ effort: 'high' })
  })
})

// #334: the model is in another account, and its role cannot be assumed.
test('a model role that cannot be assumed takes nothing, counts nothing and calls nothing', async () => {
  const result = await run({
    modelReady: async () => {
      throw named('AccessDenied')
    },
  })

  expect(result.status).toBe(503)
  expect(result.lines).toEqual([{ code: 'unavailable' }])
  expect(result.bedrock).not.toHaveBeenCalled()
  // No count, no budget write, no record: `dynamo` sees every write but the budget's.
  expect(result.dynamo).not.toHaveBeenCalled()
  expect(logged).toEqual([['chat_failed: model_role']])
})
