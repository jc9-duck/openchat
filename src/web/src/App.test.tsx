import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import axe from 'axe-core'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { App } from './App'
import { chooseModel, modelButton } from './test/picker'
import { hideWelcome } from './test/welcome'
import { NOTICES } from './chat/client'
import { LIST } from './test/models'

const apiUrl = 'https://abc123.execute-api.us-east-1.amazonaws.com/dev'
let token: string | undefined = 'access-token'
const account = { label: 'demo@example.com', onSignOut: () => {}, getAccessToken: () => token, getIdToken: () => 'id-token' }

const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>()
const chatCalls = () => fetchMock.mock.calls.filter(([url]) => url.endsWith('/chat'))
const sent = (call: number) => JSON.parse(chatCalls()[call][1].body as string) as unknown

/** A reply that the test writes one piece at a time. */
function liveReply() {
  let controller!: ReadableStreamDefaultController<Uint8Array>
  const cancelled = vi.fn()
  const body = new ReadableStream<Uint8Array>({
    start: (c) => {
      controller = c
    },
    cancel: cancelled,
  })
  const write = (text: string) => controller.enqueue(new TextEncoder().encode(text))
  return {
    response: new Response(body),
    cancelled,
    write,
    send: (event: object) => write(`${JSON.stringify(event)}\n`),
    close: () => controller.close(),
    fail: () => controller.error(new TypeError('reset')),
  }
}

const defaults = { model: LIST.default, effort: 'medium' }
const reply = (...events: object[]) => new Response(events.map((event) => `${JSON.stringify(event)}\n`).join(''))
const done = { type: 'done', stopReason: 'end_turn' }
const answer = (chat: () => Response | Promise<Response>) =>
  fetchMock.mockImplementation(async (url) => (url.endsWith('/chat') ? chat() : new Response('{"sub":"user-1"}')))

beforeEach(() => {
  hideWelcome()
  token = 'access-token'
  vi.stubGlobal('fetch', fetchMock)
  answer(() => reply({ type: 'delta', text: 'Hi there' }, done))
})
afterEach(() => {
  vi.unstubAllGlobals()
  fetchMock.mockReset()
})

const messages = () => screen.getByRole('log', { name: 'Messages' })
const input = () => screen.getByRole('textbox', { name: 'Message' })
const picker = (name: string) => screen.getByRole('combobox', { name })

async function ask(user: ReturnType<typeof userEvent.setup>, text: string) {
  await user.type(input(), `${text}{Enter}`)
}

/** What goes with each request for the usage record (#254). */
const audit = { session: expect.any(String), zdr: true }

test('starts on the default model and its effort', () => {
  render(<App models={LIST} account={account} apiUrl={apiUrl} />)

  expect(modelButton()).toHaveTextContent(LIST.added[0].name)
  expect(picker('Effort')).toHaveValue('medium')
})

test('shows only the chosen model’s effort levels, and sends the choice', async () => {
  const user = userEvent.setup()
  render(<App models={LIST} account={account} apiUrl={apiUrl} />)
  const levels = () => within(picker('Effort')).getAllByRole('option').map((option) => option.textContent)
  expect(levels()).toEqual(['Off', 'Low', 'Medium', 'High'])

  await chooseModel(user, 'openai.gpt-oss-120b-1:0')
  expect(levels()).toEqual(['Low', 'Medium', 'High'])
  await user.selectOptions(picker('Effort'), 'high')
  await ask(user, 'One')
  await screen.findByRole('button', { name: 'Send' })
  expect(sent(0)).toMatchObject({ model: 'openai.gpt-oss-120b-1:0', effort: 'high' })

  // The choice outlives the conversation; a model without levels shows none.
  await user.click(screen.getByRole('button', { name: 'New chat' }))
  expect(picker('Effort')).toHaveValue('high')
  await chooseModel(user, 'qwen.qwen3-next-80b-a3b')
  expect(screen.queryByRole('combobox', { name: 'Effort' })).not.toBeInTheDocument()
  await ask(user, 'Two')
  await screen.findByRole('button', { name: 'Send' })
  expect(sent(1)).toEqual({ messages: [{ role: 'user', content: 'Two' }], model: 'qwen.qwen3-next-80b-a3b', ...audit })
  expect((await axe.run(document.body, { rules: { 'color-contrast': { enabled: false } } })).violations).toEqual([])
})

test('sends the message with the token and shows the reply as it arrives', async () => {
  const stream = liveReply()
  answer(() => stream.response)
  const user = userEvent.setup()
  render(<App models={LIST} account={account} apiUrl={apiUrl} />)

  await ask(user, 'Hello')
  expect(within(messages()).getByText('Waiting for the model…')).toBeInTheDocument()
  expect(chatCalls()[0][0]).toBe(`${apiUrl}/chat`)
  expect(chatCalls()[0][1]).toMatchObject({
    method: 'POST',
    headers: { authorization: 'Bearer access-token', 'content-type': 'application/json' },
    credentials: 'omit',
  })
  expect(sent(0)).toEqual({ messages: [{ role: 'user', content: 'Hello' }], ...defaults, ...audit })

  stream.send({ type: 'delta', text: 'One' })
  expect(await within(messages()).findByText('One')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Stop' })).toBeInTheDocument()

  // A line split across two pieces of the response.
  stream.write('{"type":"delta","text":" two')
  stream.write('"}\n')
  expect(await within(messages()).findByText('One two')).toBeInTheDocument()

  stream.send(done)
  expect(await screen.findByRole('button', { name: 'Send' })).toBeInTheDocument()
  expect(within(messages()).queryByRole('alert')).not.toBeInTheDocument()
})

test('resends recent turns and nothing else', async () => {
  const user = userEvent.setup()
  render(<App models={LIST} account={account} apiUrl={apiUrl} />)

  await ask(user, 'first')
  await screen.findByRole('button', { name: 'Send' })
  await ask(user, 'second')

  expect(sent(1)).toEqual({
    messages: [
      { role: 'user', content: 'first' },
      { role: 'assistant', content: 'Hi there' },
      { role: 'user', content: 'second' },
    ],
    ...defaults,
    ...audit,
  })
})

test('Stop cancels the request and keeps what had arrived', async () => {
  const stream = liveReply()
  answer(() => stream.response)
  const user = userEvent.setup()
  render(<App models={LIST} account={account} apiUrl={apiUrl} />)

  await ask(user, 'Hello')
  stream.send({ type: 'delta', text: 'Partial' })
  await within(messages()).findByText('Partial')
  await user.click(screen.getByRole('button', { name: 'Stop' }))

  expect(await within(messages()).findByText(NOTICES.stopped)).toBeInTheDocument()
  expect(chatCalls()[0][1].signal?.aborted).toBe(true)
  expect(within(messages()).getByText('Partial')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Send' })).toBeInTheDocument()
})

test('New chat cancels the request and forgets the turns', async () => {
  const stream = liveReply()
  answer(() => stream.response)
  const user = userEvent.setup()
  render(<App models={LIST} account={account} apiUrl={apiUrl} />)

  await ask(user, 'forget me')
  await user.click(screen.getByRole('button', { name: 'New chat' }))

  expect(chatCalls()[0][1].signal?.aborted).toBe(true)
  expect(within(messages()).queryByText('forget me')).not.toBeInTheDocument()

  answer(() => reply(done))
  await ask(user, 'fresh')
  expect(sent(1)).toEqual({ messages: [{ role: 'user', content: 'fresh' }], ...defaults, ...audit })
})

const refusal = (status: number, body: object) => () => new Response(JSON.stringify(body), { status })

test.each([
  ['an expired sign-in', refusal(401, { message: 'The incoming token has expired' }), NOTICES.expired],
  ['API Gateway throttling', refusal(429, { message: 'Too Many Requests' }), NOTICES.throttled],
  ['the daily limit', refusal(429, { code: 'day_limit' }), NOTICES.day_limit],
  ['the monthly limit', refusal(429, { code: 'month_limit' }), NOTICES.month_limit],
  ['chat being off', refusal(503, { code: 'disabled' }), NOTICES.disabled],
  ['an unavailable model', refusal(502, { code: 'model_unavailable' }), NOTICES.model_unavailable],
  ['a model no longer offered', refusal(400, { code: 'model_unavailable' }), NOTICES.model_unavailable],
  ['a gateway timeout', refusal(504, { message: 'Endpoint request timed out' }), NOTICES.timeout],
  ['unknown server text', refusal(500, { code: 'secret internal detail' }), NOTICES.failed],
  ['a network failure', () => Promise.reject(new TypeError('offline')), NOTICES.network],
  ['an error partway through', () => reply({ type: 'delta', text: 'a' }, { type: 'error', code: 'timeout' }), NOTICES.timeout],
  ['a stream with no end', () => reply({ type: 'delta', text: 'a' }), NOTICES.broken],
  ['an unreadable stream', () => new Response('not json\n'), NOTICES.broken],
  ['an empty reply', () => reply(done), NOTICES.empty],
  ['a reply of blank lines', () => reply({ type: 'delta', text: '\n\n' }, done), NOTICES.empty],
  ['reasoning that used the whole limit', () => reply({ type: 'done', stopReason: 'max_tokens' }), NOTICES.no_room],
  ['a reply at its limit', () => reply({ type: 'delta', text: 'a' }, { type: 'done', stopReason: 'max_tokens' }), NOTICES.max_tokens],
])('explains %s in fixed words', async (_, chat, notice) => {
  answer(chat)
  const user = userEvent.setup()
  render(<App models={LIST} account={account} apiUrl={apiUrl} />)

  await ask(user, 'Hello')

  expect(await within(messages()).findByRole('alert')).toHaveTextContent(notice)
  expect(document.body).not.toHaveTextContent(/incoming token|Too Many|Endpoint|secret internal|offline/)
  expect(screen.getByRole('button', { name: 'Send' })).toBeInTheDocument()
})

test('reports a connection lost partway through', async () => {
  const stream = liveReply()
  answer(() => stream.response)
  const user = userEvent.setup()
  render(<App models={LIST} account={account} apiUrl={apiUrl} />)

  await ask(user, 'Hello')
  stream.send({ type: 'delta', text: 'Half' })
  await within(messages()).findByText('Half')
  stream.fail()

  expect(await within(messages()).findByRole('alert')).toHaveTextContent(NOTICES.broken)
})

test('sends nothing without a token', async () => {
  token = undefined
  const user = userEvent.setup()
  render(<App models={LIST} account={account} apiUrl={apiUrl} />)

  await ask(user, 'Hello')

  expect(await within(messages()).findByRole('alert')).toHaveTextContent(NOTICES.expired)
  expect(chatCalls()).toHaveLength(0)
})

test('shows markup in a reply as text', async () => {
  const markup = '<img src=x onerror=alert(1)>'
  answer(() => reply({ type: 'delta', text: markup }, done))
  const user = userEvent.setup()
  render(<App models={LIST} account={account} apiUrl={apiUrl} />)

  await ask(user, 'Hello')

  expect(await within(messages()).findByText(markup)).toBeInTheDocument()
  expect(messages().querySelector('img')).toBeNull()
})

test('reaches every control in order with Tab', async () => {
  const user = userEvent.setup()
  render(<App models={LIST} account={account} />)

  const expected = [
    screen.getByRole('link', { name: 'Skip to message input' }),
    screen.getByRole('button', { name: 'Menu' }),
    screen.getByRole('button', { name: 'New chat' }),
    screen.getByRole('button', { name: 'Saved conversations' }),
    screen.getByRole('button', { name: 'Projects' }),
    screen.getByRole('button', { name: 'About ConceptChat' }),
    screen.getByRole('button', { name: 'Theme: System' }),
    screen.getByRole('button', { name: 'Sign out' }),
    messages(),
    input(),
    modelButton(),
    picker('Effort'),
    screen.getByRole('button', { name: 'Privacy: ZDR. Zero Data Retention is on. Details' }),
    screen.getByRole('button', { name: 'Chat details: cost and models' }),
  ]
  for (const element of expected) {
    await user.tab()
    expect(element).toHaveFocus()
  }
})

// Color contrast needs real layout, so jsdom cannot check it.
test('has no automatically detectable accessibility violations', async () => {
  answer(refusal(429, { code: 'day_limit' }))
  const user = userEvent.setup()
  const { baseElement } = render(<App models={LIST} account={account} apiUrl={apiUrl} />)
  await ask(user, 'Hello')
  await within(messages()).findByRole('alert')

  const { violations } = await axe.run(baseElement, {
    rules: { 'color-contrast': { enabled: false } },
  })

  expect(violations.map((v) => v.id)).toEqual([])
})
