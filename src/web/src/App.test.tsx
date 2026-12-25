import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import axe from 'axe-core'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import model from '../../../config/model.json'
import { App } from './App'
import { NOTICES } from './chat/client'

const apiUrl = 'https://abc123.execute-api.us-east-1.amazonaws.com/dev'
let token: string | undefined = 'access-token'
const account = { label: 'demo@example.com', onSignOut: () => {}, getAccessToken: () => token }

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

const reply = (...events: object[]) => new Response(events.map((event) => `${JSON.stringify(event)}\n`).join(''))
const done = { type: 'done', stopReason: 'end_turn' }
const answer = (chat: () => Response | Promise<Response>) =>
  fetchMock.mockImplementation(async (url) => (url.endsWith('/chat') ? chat() : new Response('{"sub":"user-1"}')))

beforeEach(() => {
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

async function ask(user: ReturnType<typeof userEvent.setup>, text: string) {
  await user.type(input(), `${text}{Enter}`)
}

test('shows the one model and offers no way to choose another', () => {
  render(<App account={account} apiUrl={apiUrl} />)

  expect(screen.getByText(model.name, { exact: false })).toBeInTheDocument()
  expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
  expect(screen.queryByText(/demo data/i)).not.toBeInTheDocument()
})

test('sends the message with the token and shows the reply as it arrives', async () => {
  const stream = liveReply()
  answer(() => stream.response)
  const user = userEvent.setup()
  render(<App account={account} apiUrl={apiUrl} />)

  await ask(user, 'Hello')
  expect(within(messages()).getByText('Waiting for the model…')).toBeInTheDocument()
  expect(chatCalls()[0][0]).toBe(`${apiUrl}/chat`)
  expect(chatCalls()[0][1]).toMatchObject({
    method: 'POST',
    headers: { authorization: 'Bearer access-token', 'content-type': 'application/json' },
    credentials: 'omit',
  })
  expect(sent(0)).toEqual({ messages: [{ role: 'user', content: 'Hello' }] })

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
  render(<App account={account} apiUrl={apiUrl} />)

  await ask(user, 'first')
  await screen.findByRole('button', { name: 'Send' })
  await ask(user, 'second')

  expect(sent(1)).toEqual({
    messages: [
      { role: 'user', content: 'first' },
      { role: 'assistant', content: 'Hi there' },
      { role: 'user', content: 'second' },
    ],
  })
})

test('Stop cancels the request and keeps what had arrived', async () => {
  const stream = liveReply()
  answer(() => stream.response)
  const user = userEvent.setup()
  render(<App account={account} apiUrl={apiUrl} />)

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
  render(<App account={account} apiUrl={apiUrl} />)

  await ask(user, 'forget me')
  await user.click(screen.getByRole('button', { name: 'New chat' }))

  expect(chatCalls()[0][1].signal?.aborted).toBe(true)
  expect(within(messages()).queryByText('forget me')).not.toBeInTheDocument()

  answer(() => reply(done))
  await ask(user, 'fresh')
  expect(sent(1)).toEqual({ messages: [{ role: 'user', content: 'fresh' }] })
})

const refusal = (status: number, body: object) => () => new Response(JSON.stringify(body), { status })

test.each([
  ['an expired sign-in', refusal(401, { message: 'The incoming token has expired' }), NOTICES.expired],
  ['API Gateway throttling', refusal(429, { message: 'Too Many Requests' }), NOTICES.throttled],
  ['the daily limit', refusal(429, { code: 'day_limit' }), NOTICES.day_limit],
  ['the monthly limit', refusal(429, { code: 'month_limit' }), NOTICES.month_limit],
  ['chat being off', refusal(503, { code: 'disabled' }), NOTICES.disabled],
  ['access denied', refusal(502, { code: 'access_denied' }), NOTICES.access_denied],
  ['a gateway timeout', refusal(504, { message: 'Endpoint request timed out' }), NOTICES.timeout],
  ['unknown server text', refusal(500, { code: 'secret internal detail' }), NOTICES.failed],
  ['a network failure', () => Promise.reject(new TypeError('offline')), NOTICES.network],
  ['an error partway through', () => reply({ type: 'delta', text: 'a' }, { type: 'error', code: 'timeout' }), NOTICES.timeout],
  ['a stream with no end', () => reply({ type: 'delta', text: 'a' }), NOTICES.broken],
  ['an unreadable stream', () => new Response('not json\n'), NOTICES.broken],
  ['an empty reply', () => reply(done), NOTICES.empty],
  ['a reply at its limit', () => reply({ type: 'delta', text: 'a' }, { type: 'done', stopReason: 'max_tokens' }), NOTICES.max_tokens],
])('explains %s in fixed words', async (_, chat, notice) => {
  answer(chat)
  const user = userEvent.setup()
  render(<App account={account} apiUrl={apiUrl} />)

  await ask(user, 'Hello')

  expect(await within(messages()).findByRole('alert')).toHaveTextContent(notice)
  expect(document.body).not.toHaveTextContent(/incoming token|Too Many|Endpoint|secret internal|offline/)
  expect(screen.getByRole('button', { name: 'Send' })).toBeInTheDocument()
})

test('reports a connection lost partway through', async () => {
  const stream = liveReply()
  answer(() => stream.response)
  const user = userEvent.setup()
  render(<App account={account} apiUrl={apiUrl} />)

  await ask(user, 'Hello')
  stream.send({ type: 'delta', text: 'Half' })
  await within(messages()).findByText('Half')
  stream.fail()

  expect(await within(messages()).findByRole('alert')).toHaveTextContent(NOTICES.broken)
})

test('sends nothing without a token', async () => {
  token = undefined
  const user = userEvent.setup()
  render(<App account={account} apiUrl={apiUrl} />)

  await ask(user, 'Hello')

  expect(await within(messages()).findByRole('alert')).toHaveTextContent(NOTICES.expired)
  expect(chatCalls()).toHaveLength(0)
})

test('shows markup in a reply as text', async () => {
  const markup = '<img src=x onerror=alert(1)>'
  answer(() => reply({ type: 'delta', text: markup }, done))
  const user = userEvent.setup()
  render(<App account={account} apiUrl={apiUrl} />)

  await ask(user, 'Hello')

  expect(await within(messages()).findByText(markup)).toBeInTheDocument()
  expect(messages().querySelector('img')).toBeNull()
})

test('reaches every control in order with Tab', async () => {
  const user = userEvent.setup()
  render(<App account={account} />)

  const expected = [
    screen.getByRole('link', { name: 'Skip to message input' }),
    screen.getByRole('button', { name: 'New chat' }),
    screen.getByRole('button', { name: 'Sign out' }),
    messages(),
    input(),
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
  const { baseElement } = render(<App account={account} apiUrl={apiUrl} />)
  await ask(user, 'Hello')
  await within(messages()).findByRole('alert')

  const { violations } = await axe.run(baseElement, {
    rules: { 'color-contrast': { enabled: false } },
  })

  expect(violations.map((v) => v.id)).toEqual([])
})
