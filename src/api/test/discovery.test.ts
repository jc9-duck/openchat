import { readFileSync } from 'node:fs'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import catalog from '../../../config/models.json'
import { handleChat } from '../src/chat/handle'
import { MAX_TOOL_BODY_BYTES } from '../src/chat/limits'
import { testChoice } from '../src/chat/probe'
import { MAX_RESULTS_BYTES } from '../src/chat/tool-steps'
import { checkModels } from '../src/models/check'
import { admit, candidates, DEFAULT_MEMORY, LARGEST_INPUT_BYTES, readPrices } from '../src/models/discovery'
import { addedModels, type Status } from '../src/models/status'

const NOW = new Date('2026-12-28T12:00:00Z')

/** One price list row, as AWS publishes them: USD per thousand tokens. */
const rows = (entries: [string, string | undefined, number, number][]) => {
  const products: Record<string, unknown> = {}
  const OnDemand: Record<string, unknown> = {}
  for (const [base, model, input, output] of entries) {
    for (const [side, usd] of [['input', input], ['output', output]] as const) {
      const sku = `${base}-${side}`
      products[sku] = { attributes: { model, usagetype: `USE1-${base}-${side}-tokens-standard` } }
      OnDemand[sku] = { t: { priceDimensions: { d: { unit: '1K tokens', pricePerUnit: { USD: String(usd / 1000) } } } } }
    }
  }
  return { products, terms: { OnDemand } } as never
}

const listed = (modelId: string, modelName: string, more: object = {}) => ({
  modelId,
  modelName,
  inputModalities: ['TEXT'],
  outputModalities: ['TEXT'],
  responseStreamingSupported: true,
  inferenceTypesSupported: ['ON_DEMAND'],
  modelLifecycle: { status: 'ACTIVE' },
  ...more,
}) as never

const GEMMA = 'google.gemma-3-12b-it'
const list = rows([
  ['google.gemma-3-12b-it-mantle', 'Gemma 3 12B', 0.09, 0.29],
  ['Qwen3-32B', 'Qwen3 32B', 0.15, 0.6],
  ['qwen.qwen3-32b', undefined, 0.15, 0.6],
  ['deepseek.v3.2', 'DeepSeek v3.2', 0.62, 1.85],
])
const prices = readPrices(list)

describe('which listed models are asked', () => {
  test('approved families with a price within the limit, matched by ID or by name', () => {
    const { found, skipped } = candidates(
      [
        listed(GEMMA, 'Gemma 3 12B IT'),
        listed('qwen.qwen3-32b-v1:0', 'Qwen3 32B'),
        listed('deepseek.v3.2', 'DeepSeek V3.2'),
        listed('zai.glm-9', 'GLM 9'),
      ],
      prices,
      4096,
    )
    expect(found.map(({ id }) => id)).toEqual([GEMMA, 'qwen.qwen3-32b-v1:0'])
    expect(found[0]).toMatchObject({ name: 'Google Gemma 3 12B IT', price: { inputUsdPerMillion: 0.09 } })
    expect(skipped).toEqual([
      { id: 'deepseek.v3.2', reason: 'too_dear' },
      { id: 'zai.glm-9', reason: 'no_price' },
    ])
  })

  test.each([
    ['a closed model', listed('anthropic.claude-x', 'Claude')],
    ['a closed model from an approved publisher', listed('qwen.qwen3-max', 'Qwen3 Max')],
    ['a safety classifier', listed('openai.gpt-oss-safeguard-20b', 'Safeguard')],
    ['one that needs an inference profile', listed(GEMMA, 'Gemma', { inferenceTypesSupported: ['INFERENCE_PROFILE'] })],
    ['one being retired', listed(GEMMA, 'Gemma', { modelLifecycle: { status: 'LEGACY' } })],
    ['one that cannot stream', listed(GEMMA, 'Gemma', { responseStreamingSupported: false })],
    ['one that writes no text', listed(GEMMA, 'Gemma', { outputModalities: ['EMBEDDING'] })],
  ])('never %s', (_, model) => {
    expect(candidates([model], prices, 4096)).toEqual({ found: [], skipped: [] })
  })
})

describe('the price limit counts the largest request (#217)', () => {
  const variables = readFileSync(new URL('../../../infra/dev/variables.tf', import.meta.url), 'utf8')
  const defaultOfVariable = (name: string) =>
    Number(new RegExp(`variable "${name}" \\{[^}]*?default\\s*=\\s*(\\d+)`).exec(variables)?.[1])

  const offered = (input: number, output: number) =>
    candidates([listed(GEMMA, 'Gemma')], readPrices(rows([[GEMMA, 'Gemma', input, output]])), 4096).found.length === 1

  test('the memory it counts is what OpenTofu sets by default', () => {
    expect(DEFAULT_MEMORY).toEqual({
      maxMemories: defaultOfVariable('memory_max_count'),
      maxChars: defaultOfVariable('memory_max_chars'),
    })
  })

  test('the request holds the tool continuation, its results, full memory and the tools', () => {
    const memoryBytes = 3 * DEFAULT_MEMORY.maxMemories * DEFAULT_MEMORY.maxChars
    const rest = LARGEST_INPUT_BYTES - MAX_TOOL_BODY_BYTES - MAX_RESULTS_BYTES - memoryBytes
    // The instruction around the memories, and the tool definitions.
    expect(rest).toBeGreaterThan(0)
    // The figure docs/cost.md uses. Update it and the docs together.
    expect(LARGEST_INPUT_BYTES).toBe(121_582)
  })

  // Prices per million tokens of the models found on 2026-12-28, read 2026-12-29.
  test.each([
    ['Gemma 3 27B', 0.23, 0.38],
    ['Nemotron Nano 12B v2', 0.2, 0.6],
    ['Ministral 3 14B', 0.2, 0.2],
    ['Qwen3 Next 80B', 0.15, 1.2],
    ['Nemotron 3 Super', 0.15, 0.65],
    ['gpt-oss-120b', 0.15, 0.6],
    ['Qwen3 32B', 0.15, 0.6],
    ['Qwen3 Coder 30B', 0.15, 0.6],
    ['Ministral 3 8B', 0.15, 0.15],
    ['Ministral 3 3B', 0.1, 0.1],
    ['Gemma 3 12B', 0.09, 0.29],
    ['GLM 4.7 Flash', 0.07, 0.4],
    ['gpt-oss-20b', 0.07, 0.3],
    ['Nemotron Nano 3 30B', 0.06, 0.24],
    ['Nemotron Nano 9B v2', 0.06, 0.23],
    ['Gemma 3 4B', 0.04, 0.08],
  ])('%s stays offered', (_, input, output) => {
    expect(offered(input, output)).toBe(true)
  })

  // The closest of the models left out on 2026-12-29.
  test.each([
    ['Qwen3 235B', 0.22, 0.88],
    ['MiniMax M2', 0.3, 1.2],
    ['DeepSeek V3.1', 0.58, 1.68],
  ])('%s stays left out', (_, input, output) => {
    expect(offered(input, output)).toBe(false)
  })

  test('a model that only a plain chat would fit is left out', () => {
    // 32 KB and a reply cost under USD 0.01; the largest request costs over 0.03.
    expect(offered(0.29, 0.12)).toBe(false)
  })
})

/** Answers with these events, one list per call. */
function answering(...replies: object[][]) {
  const sent: { modelId: string; inferenceConfig: { maxTokens: number } }[] = []
  return {
    sent,
    send: async (command: { input: (typeof sent)[number] }) => {
      sent.push(command.input)
      const events = replies[Math.min(sent.length, replies.length) - 1]
      return { stream: (async function* () { yield* events })() }
    },
  }
}
const said = [{ contentBlockDelta: { delta: { text: 'Hello' } } }, { messageStop: { stopReason: 'end_turn' } }]
const thought = [
  { contentBlockDelta: { delta: { reasoningContent: { text: 'hm' } } } },
  { messageStop: { stopReason: 'max_tokens' } },
]
const silent = [{ messageStop: { stopReason: 'end_turn' } }]

describe('the hello test', () => {
  const choice = { modelId: GEMMA, effort: null }

  test.each([
    ['passes on a short reply', [said], true, [100]],
    ['asks again with chat’s limit when the model only reasoned', [thought, said], true, [100, 4096]],
    ['does not ask again when the model simply said nothing', [silent], false, [100]],
  ])('%s', async (_, replies, ok, budgets) => {
    const bedrock = answering(...replies)
    const result = await testChoice(bedrock as never, choice, 4096, 1000)
    expect(result.ok).toBe(ok)
    expect(bedrock.sent.map((input) => input.inferenceConfig.maxTokens)).toEqual(budgets)
  })
})

/** One item, as the status table holds it. */
function table(initial?: Status) {
  let item: unknown = initial && { status: { S: JSON.stringify(initial) } }
  return {
    send: async (command: { input: { Item?: unknown } }) => {
      if (command.input.Item) item = command.input.Item
      return { Item: item }
    },
  }
}

const env = { CHAT_ENABLED: 'true', STATUS_TABLE: 'status', MAX_OUTPUT_TOKENS: '4096', CALL_TIMEOUT_MS: '1000' }

/** Runs one check against what Bedrock lists, with `dead` models refused. */
async function check(dynamo: object, ids: string[], dead: string[] = [], listingFails = false, priced = list) {
  const asked: string[] = []
  const summary = await checkModels({
    dynamo: dynamo as never,
    env,
    now: () => NOW,
    remainingMs: () => 900_000,
    fetch: (async () => new Response(JSON.stringify(priced))) as typeof fetch,
    models: {
      send: async () => {
        if (listingFails) throw new Error('very-private-detail')
        const modelLifecycle = { status: 'ACTIVE', startOfLifeTime: new Date('2026-03-01') }
        return { modelSummaries: ids.map((id) => listed(id, id, { modelLifecycle })) }
      },
    } as never,
    bedrock: {
      send: async (command: { input: { modelId: string } }) => {
        asked.push(command.input.modelId)
        if (dead.includes(command.input.modelId)) {
          throw Object.assign(new Error('very-private-detail'), { name: 'AccessDeniedException' })
        }
        return { stream: (async function* () { yield* said })() }
      },
    } as never,
  })
  const response = await dynamo_get(dynamo)
  return { summary, asked, added: addedModels(response, 4096).map(({ id }) => id) }
}
const dynamo_get = async (dynamo: object) => {
  const { Item } = await (dynamo as ReturnType<typeof table>).send({ input: {} })
  return JSON.parse((Item as { status: { S: string } }).status.S) as Status
}

beforeEach(() => {
  for (const method of ['log', 'warn', 'error'] as const) vi.spyOn(console, method).mockImplementation(() => {})
})
afterEach(() => vi.restoreAllMocks())

describe('the list keeps itself', () => {
  const QWEN = 'qwen.qwen3-32b-v1:0'

  test('a listed model is added only if it answers', async () => {
    const { added, summary } = await check(table(), [GEMMA, QWEN], [QWEN])
    expect(added).toEqual([GEMMA])
    expect(summary.added).toBe(1)
  })

  test('the publisher and the date it arrived on Bedrock are kept for the picker', async () => {
    const dynamo = table()
    await check(dynamo, [GEMMA])
    const status = await dynamo_get(dynamo)
    expect(status.found?.[0]).toMatchObject({ provider: 'Google' })
    expect(status.released).toEqual({ [GEMMA]: '2026-03-01T00:00:00.000Z' })
  })

  test('a model that stops answering or stops being listed drops out', async () => {
    const dynamo = table()
    await check(dynamo, [GEMMA, QWEN])
    expect((await check(dynamo, [GEMMA, QWEN], [QWEN])).added).toEqual([GEMMA])
    expect((await check(dynamo, [QWEN])).added).toEqual([QWEN])
  })

  test('an empty listing keeps the models already found', async () => {
    const dynamo = table()
    await check(dynamo, [GEMMA])
    expect(await check(dynamo, [])).toMatchObject({ asked: [GEMMA], added: [GEMMA] })
  })

  test('if Bedrock cannot be listed, the models already found are asked again', async () => {
    const dynamo = table()
    await check(dynamo, [GEMMA])
    const { asked, added } = await check(dynamo, [GEMMA, QWEN], [], true)
    expect(asked).toContain(GEMMA)
    expect(asked).not.toContain(QWEN)
    expect(added).toEqual([GEMMA])
    expect(JSON.stringify(vi.mocked(console.error).mock.calls)).not.toContain('very-private')
  })

  test('the last list outlives a check in which nothing passed', async () => {
    const dynamo = table()
    await check(dynamo, [GEMMA])
    expect((await check(dynamo, [GEMMA], [GEMMA])).added).toEqual([GEMMA])
  })
})

describe('a price missing from the list (#216)', () => {
  const QWEN = 'qwen.qwen3-32b-v1:0'
  const gemmaRow: [string, string, number, number] = ['google.gemma-3-12b-it-mantle', 'Gemma 3 12B', 0.09, 0.29]
  const gemmaOnly = rows([gemmaRow])
  const withQwen = (input: number) => rows([gemmaRow, ['qwen.qwen3-32b', 'Qwen3 32B', input, 0.6]])

  const both = async () => {
    const dynamo = table()
    await check(dynamo, [GEMMA, QWEN])
    return dynamo
  }
  /** A check in which the price list has no row for Qwen. */
  const missing = (dynamo: object, ids = [GEMMA, QWEN], dead: string[] = []) => check(dynamo, ids, dead, false, gemmaOnly)
  const qwenIn = async (dynamo: object) => (await dynamo_get(dynamo)).found?.find(({ id }) => id === QWEN)

  test('keeps an offered model at its last known price for two checks, then drops it', async () => {
    const dynamo = await both()
    for (const priceMissed of [1, 2]) {
      expect((await missing(dynamo)).added).toEqual([GEMMA, QWEN])
      expect(await qwenIn(dynamo)).toMatchObject({ priceMissed, price: { inputUsdPerMillion: 0.15 } })
    }
    expect((await missing(dynamo)).added).toEqual([GEMMA])
    expect((await missing(dynamo)).added).toEqual([GEMMA])
  })

  test('takes the new price and starts the count again when the price is back', async () => {
    const dynamo = await both()
    await missing(dynamo)
    await missing(dynamo)
    await check(dynamo, [GEMMA, QWEN], [], false, withQwen(0.1))
    expect(await qwenIn(dynamo)).toMatchObject({ price: { inputUsdPerMillion: 0.1 } })
    expect(await qwenIn(dynamo)).not.toHaveProperty('priceMissed')
    await missing(dynamo)
    expect((await missing(dynamo)).added).toEqual([GEMMA, QWEN])
  })

  test('counts checks in which every model failed', async () => {
    const dynamo = await both()
    await missing(dynamo, [GEMMA, QWEN], [GEMMA, QWEN])
    await missing(dynamo, [GEMMA, QWEN], [GEMMA, QWEN])
    expect((await missing(dynamo, [GEMMA, QWEN], [GEMMA, QWEN])).added).toEqual([GEMMA])
  })

  test('does not count a check that could not read Bedrock', async () => {
    const dynamo = await both()
    await missing(dynamo)
    await check(dynamo, [GEMMA, QWEN], [], true)
    expect(await qwenIn(dynamo)).toMatchObject({ priceMissed: 1 })
  })

  test('never adds a model that was not offered', async () => {
    const dynamo = table()
    await check(dynamo, [GEMMA, QWEN], [QWEN])
    const { added, asked } = await missing(dynamo)
    expect(added).toEqual([GEMMA])
    expect(asked).not.toContain(QWEN)
  })

  test('drops it at once if it is no longer listed', async () => {
    expect((await missing(await both(), [GEMMA])).added).toEqual([GEMMA])
  })

  test('drops it at once if the price it has is over the limit', async () => {
    const dynamo = await both()
    await check(dynamo, [GEMMA, QWEN], [], false, withQwen(0.62))
    expect((await missing(dynamo)).added).toEqual([GEMMA])
  })

  test.each([
    ['Legacy', listed(QWEN, 'Qwen3 32B', { modelLifecycle: { status: 'LEGACY' } }), QWEN],
    ['excluded', listed('qwen.qwen3-max', 'Qwen3 Max'), 'qwen.qwen3-max'],
  ])('never keeps a model that is %s', (_, model, id) => {
    const last = [{ id, name: id, provider: 'Qwen', price: { inputUsdPerMillion: 0.1, outputUsdPerMillion: 0.1 } }]
    expect(candidates([model], prices, 4096, last).found).toEqual([])
  })

  test('keeps the last list, as before, if no model at all qualifies', async () => {
    const dynamo = table()
    await check(dynamo, [QWEN])
    for (let run = 0; run < 4; run++) expect((await missing(dynamo, [QWEN])).added).toEqual([QWEN])
  })
})

// USD per million tokens. The default here is Nemotron at 0.15 and 0.65.
const SUPER = 'nvidia.nemotron-super-3-120b'
const NEWER = 'nvidia.nemotron-super-4-120b'
const DEARER = 'qwen.qwen3-dearer'
const CHEAPER = 'qwen.qwen3-cheaper'
const priceRows = (entries: Record<string, [number, number]>) =>
  rows(Object.entries(entries).map(([id, [input, output]]) => [id, id, input, output]))

describe('a new model must not be much dearer than the default (#179)', () => {
  const prices = priceRows({
    [SUPER]: [0.15, 0.65],
    [NEWER]: [0.16, 0.7],
    [DEARER]: [0.18, 0.65],
    [CHEAPER]: [0.1, 0.1],
  })
  const run = (dynamo: object, ids: string[], priced = prices, dead: string[] = [], listingFails = false) =>
    check(dynamo, ids, dead, listingFails, priced)
  const started = async () => {
    const dynamo = table()
    await run(dynamo, [SUPER])
    return dynamo
  }

  test('a new account gets every model within the price limit', async () => {
    const { added } = await run(table(), [SUPER, DEARER, CHEAPER])
    expect(added).toEqual([SUPER, DEARER, CHEAPER])
  })

  test('one within 10% is added, a dearer one is held back, logged, and never asked', async () => {
    const dynamo = await started()
    const { added, asked } = await run(dynamo, [SUPER, NEWER, DEARER, CHEAPER])
    expect(added).toEqual([SUPER, NEWER, CHEAPER])
    expect(asked).not.toContain(DEARER)
    expect(console.log).toHaveBeenCalledWith(`model_check: ${DEARER} held_back 18% over the default, limit 10%`)
  })

  test('one held back stays out when a dearer default takes over', async () => {
    const dynamo = await started()
    // NEWER becomes the default, and DEARER is within 10% of it.
    await run(dynamo, [SUPER, NEWER, DEARER])
    for (let next = 0; next < 2; next++) expect((await run(dynamo, [SUPER, NEWER, DEARER])).added).toEqual([SUPER, NEWER])
    await run(dynamo, [SUPER, NEWER, DEARER], prices, [], true)
    expect((await run(dynamo, [SUPER, NEWER, DEARER])).added).toEqual([SUPER, NEWER])
  })

  test('is added once its price is low enough', async () => {
    const dynamo = await started()
    await run(dynamo, [SUPER, DEARER])
    const cheaper = priceRows({ [SUPER]: [0.15, 0.65], [DEARER]: [0.15, 0.65] })
    expect((await run(dynamo, [SUPER, DEARER], cheaper)).added).toEqual([SUPER, DEARER])
  })

  test('one already offered stays, though it is dearer than the default or was away for a while', async () => {
    const dynamo = table()
    await run(dynamo, [SUPER, DEARER])
    expect((await run(dynamo, [SUPER, DEARER])).added).toEqual([SUPER, DEARER])
    await run(dynamo, [SUPER])
    expect((await run(dynamo, [SUPER, DEARER])).added).toEqual([SUPER, DEARER])
  })

  test('a status saved before the rule keeps all its models', async () => {
    const old = await dynamo_get(await (async () => {
      const dynamo = table()
      await run(dynamo, [SUPER, DEARER])
      return dynamo
    })())
    delete old.admitted
    delete old.held
    expect((await run(table(old), [SUPER, DEARER])).added).toEqual([SUPER, DEARER])
  })

  test('a model that did not answer the first check is not held back later', async () => {
    const dynamo = table()
    await run(dynamo, [CHEAPER, SUPER], prices, [SUPER])
    expect((await run(dynamo, [CHEAPER, SUPER])).added).toEqual([CHEAPER, SUPER])
  })

  test('the rule never leaves no model', async () => {
    const dynamo = await started()
    expect((await run(dynamo, [DEARER])).added).toEqual([DEARER])
  })

  test('allowDearer in config/models.json lets one in', () => {
    const found = [{ id: DEARER, name: DEARER, provider: 'Qwen', price: { inputUsdPerMillion: 0.2, outputUsdPerMillion: 1 } }]
    const current = { inputUsdPerMillion: 0.1, outputUsdPerMillion: 0.1 }
    const kept = { id: SUPER, name: SUPER, provider: 'NVIDIA', price: current }
    const judge = () => admit([kept, ...found], { known: new Set([SUPER]), held: {}, current, maxTokens: 4096 })
    expect(judge().allowed).toEqual([kept])
    const allowDearer: string[] = catalog.discovery.allowDearer
    allowDearer.push(DEARER)
    expect(judge().allowed).toEqual([kept, ...found])
    allowDearer.pop()
  })
})

describe('a price over the limit drops its model (#179)', () => {
  const dear = priceRows({ [SUPER]: [0.62, 1.85] })
  const fine = priceRows({ [SUPER]: [0.15, 0.65] })

  test('even if that leaves none, and it returns when the price does', async () => {
    const dynamo = table()
    await check(dynamo, [SUPER], [], false, fine)
    expect(await check(dynamo, [SUPER], [], false, dear)).toMatchObject({ added: [], asked: [] })
    expect((await check(dynamo, [SUPER], [], true)).added).toEqual([])
    expect((await check(dynamo, [SUPER], [], false, fine)).added).toEqual([SUPER])
  })

  test('a model with no price is never newly offered', async () => {
    expect(await check(table(), [SUPER], [], false, rows([]))).toMatchObject({ added: [], asked: [] })
  })

  test('chat refuses a stored model over the limit without waiting for a check', async () => {
    const dynamo = table()
    await check(dynamo, [SUPER], [], false, fine)
    const status = await dynamo_get(dynamo)
    status.found![0].price = { inputUsdPerMillion: 0.62, outputUsdPerMillion: 1.85 }
    expect(await chat(SUPER, table(status))).toEqual({ status: 400, called: [] })
  })
})

test('IAM denies the excluded name parts, and none matches a model recorded as offered', () => {
  const read = (path: string) => readFileSync(new URL(`../../../${path}`, import.meta.url), 'utf8')
  for (const file of ['infra/dev/chat.tf', 'infra/dev/model-check.tf']) {
    expect(read(file)).toMatch(/Effect\s+= "Deny"\s+Action\s+= "bedrock:InvokeModelWithResponseStream"\s+Resource = local\.excluded_model_arns/)
  }
  // The 16 found by the owner's probe on 2026-12-28.
  const offered = [...read('docs/tool-use-results.md').split('## Results')[1].matchAll(/^\| `([^`]+)`/gm)].map((row) => row[1])
  expect(offered).toHaveLength(16)
  expect(offered.filter((id) => catalog.discovery.exclude.some((part) => id.includes(part)))).toEqual([])
})

/** One chat request for `model`, returning the status and the models called. */
async function chat(model: string, dynamo: object, effort?: string) {
  const bedrock = answering(said)
  let status = 0
  await handleChat(
    {
      body: JSON.stringify({ messages: [{ role: 'user', content: 'Hi' }], model, effort }),
      requestContext: { authorizer: { claims: { sub: 'u', client_id: 'web', token_use: 'access' } } },
    } as never,
    {
      bedrock: bedrock as never,
      dynamo: {
        send: async (command: { constructor: { name: string }; input: { Item?: unknown } }) =>
          command.constructor.name === 'GetItemCommand' ? (dynamo as ReturnType<typeof table>).send(command) : {},
      } as never,
      open: (code) => {
        status = code
        return { write: () => {}, end: () => {} }
      },
      env: { ...env, CLIENT_ID: 'web', AUDIT_MODE: 'strict', USAGE_TABLE: 'usage', BUDGET_TABLE: 'budget', TESTER_BUDGET_USD: '5', DAILY_LIMIT: '10', MONTHLY_LIMIT: '10' },
      now: () => NOW,
      budgetMs: 1000,
    },
  )
  return { status, called: bedrock.sent.map((input) => input.modelId) }
}

describe('chat', () => {
  test('calls a discovered model only while the check offers it', async () => {
    const dynamo = table()
    await check(dynamo, [GEMMA])
    expect(await chat(GEMMA, dynamo)).toEqual({ status: 200, called: [GEMMA] })
    expect(await chat('google.gemma-3-27b-it', dynamo)).toEqual({ status: 400, called: [] })
    expect(await chat(GEMMA, dynamo, 'high')).toEqual({ status: 400, called: [] })
    expect(await chat(GEMMA, table())).toEqual({ status: 400, called: [] })
  })

  test('calls nothing when the result cannot be read', async () => {
    const broken = {
      send: async () => {
        throw new Error('down')
      },
    }
    expect(await chat(GEMMA, broken)).toEqual({ status: 503, called: [] })
  })
})

// #334: failing every call would hide every model, so the list is not touched.
test('a check that cannot assume the model role calls nothing and keeps the list', async () => {
  const touched = vi.fn()
  const error = vi.spyOn(console, 'error').mockImplementation(() => {})
  await expect(
    checkModels({
      modelReady: async () => {
        throw new Error('very-private-detail')
      },
      dynamo: { send: touched },
      models: { send: touched },
      bedrock: { send: touched },
      fetch: touched as never,
      env,
      now: () => NOW,
      remainingMs: () => 900_000,
    }),
  ).rejects.toThrow('model_role')
  expect(touched).not.toHaveBeenCalled()
  expect(error.mock.calls).toEqual([['model_check: model_role']])
  error.mockRestore()
})
