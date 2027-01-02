// Memory (#165) through the UI, against an in-memory stand-in for the API. The
// records, keys and signatures are tested in src/api/test/memory.test.ts.
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import axe from 'axe-core'
import { afterEach, beforeEach, expect, onTestFinished, test, vi } from 'vitest'
import { App } from './App'
import type { Memory } from './conversations/api'
import { LIST } from './test/models'
import { hideWelcome } from './test/welcome'
import { toRemember } from './chat/remember'

const apiUrl = 'https://abc123.execute-api.us-east-1.amazonaws.com/dev'
const account = {
  label: 'demo@example.com',
  onSignOut: () => {},
  getAccessToken: () => 'access-token',
  getIdToken: () => 'id-token',
}
const models = { ...LIST, toolServers: [{ id: 'docs', name: 'Docs' }], added: LIST.added.map((m) => ({ ...m, tools: true })) }

const at = '2026-12-28T00:00:00.000Z'
const memory = (id: string, text: string, verified = true): Memory => ({ id, text, verified, createdAt: at, updatedAt: at })
const json = (status: number, body: object) => new Response(JSON.stringify(body), { status })
const lines = (...events: object[]) => new Response(events.map((event) => `${JSON.stringify(event)}\n`).join(''))
const done = { type: 'done', stopReason: 'end_turn' }

let stored: Memory[]
let replies: (() => Response)[]
let saved: unknown

const fetchMock = vi.fn(async (url: string, init: RequestInit) => {
  if (url.endsWith('/chat')) {
    const next = replies.shift()
    if (next) return next()
    const { memory: on } = JSON.parse(init.body as string) as { memory?: boolean }
    const count = stored.filter((entry) => entry.verified).length
    return lines(...(on ? [{ type: 'memory', count }] : []), { type: 'delta', text: '[a link](https://x.test/q)' }, done)
  }
  if (url.includes('/conversations/')) {
    saved = JSON.parse(init.body as string)
    return json(200, { version: 1 })
  }
  const match = /\/memories(?:\/(.+))?$/.exec(url)
  if (!match) return json(200, { sub: 'user-1' })
  const [, id] = match
  if (init.method === 'GET') return json(200, { memories: stored, limits: { maxMemories: 3, maxChars: 40 } })
  if (init.method === 'DELETE') {
    stored = id ? stored.filter((entry) => entry.id !== id) : []
    return json(200, { deleted: true })
  }
  const { text } = JSON.parse(init.body as string) as { text: string }
  const next = memory(id!, text)
  stored = [...stored.filter((entry) => entry.id !== id), next]
  return json(200, next)
})

const chatCalls = () => fetchMock.mock.calls.filter(([url]) => url.endsWith('/chat'))
const memoryCalls = () => fetchMock.mock.calls.filter(([url]) => url.includes('/memories'))
const writes = () => memoryCalls().filter(([, init]) => init.method !== 'GET')
const request = (call: number) => {
  const [, init] = chatCalls()[call]!
  return { headers: init.headers as Record<string, string>, body: JSON.parse(init.body as string) as Record<string, unknown> }
}

beforeEach(() => {
  hideWelcome()
  stored = []
  replies = []
  saved = undefined
  vi.stubGlobal('fetch', fetchMock)
  vi.stubGlobal('confirm', () => true)
})
afterEach(() => {
  vi.unstubAllGlobals()
  fetchMock.mockClear()
})

const start = () => {
  render(<App models={models} account={account} apiUrl={apiUrl} />)
  return userEvent.setup()
}
const panel = () => screen.getByRole('group', { name: 'Memory' })
const opener = () => screen.getByRole('button', { name: /^Memory/, hidden: true })
const messages = () => screen.getByRole('log', { name: 'Messages' })
async function ask(user: ReturnType<typeof userEvent.setup>, text: string) {
  await user.type(screen.getByRole('textbox', { name: 'Message' }), `${text}{Enter}`)
  await screen.findByRole('button', { name: 'Send' })
}

test('add from a message only when the user saves it, then edit and delete', async () => {
  const user = start()
  await ask(user, 'I like short answers')
  await user.click(within(messages()).getByRole('button', { name: 'Add to memory' }))

  const box = within(panel()).getByRole('textbox', { name: 'New memory' })
  expect(box).toHaveValue('I like short answers')
  expect(panel()).toHaveTextContent('Zero Data Retention is on. A memory is still saved')
  expect(writes()).toHaveLength(0)

  await user.click(within(panel()).getByRole('button', { name: 'Save memory' }))
  expect(await within(panel()).findByText('Saved.')).toBeInTheDocument()
  expect(panel()).toHaveTextContent(`Added ${new Date(at).toLocaleDateString()}`)
  expect(screen.getByRole('button', { name: 'Memory: 1 in use', hidden: true })).toBeInTheDocument()
  expect((await axe.run(document.body, { rules: { 'color-contrast': { enabled: false } } })).violations).toEqual([])

  await user.click(within(panel()).getByRole('button', { name: 'Edit memory 1' }))
  const edit = within(panel()).getByRole('textbox', { name: 'Edit memory 1' })
  await user.clear(edit)
  await user.type(edit, 'Be brief')
  await user.click(within(panel()).getByRole('button', { name: 'Save changes' }))
  expect(await within(panel()).findByText('Be brief')).toBeInTheDocument()
  expect(JSON.parse(writes()[1][1].body as string)).toEqual({ text: 'Be brief', updatedAt: at })

  await user.click(within(panel()).getByRole('button', { name: 'Delete memory 1' }))
  expect(await within(panel()).findByText('Nothing is remembered.')).toBeInTheDocument()
  expect(stored).toEqual([])
})

test('a message over the limit cannot be saved, and delete all removes everything', async () => {
  stored = [memory('a', 'one'), memory('b', 'two')]
  const user = start()
  await screen.findByRole('button', { name: 'Memory: 2 in use', hidden: true })
  await user.click(opener())
  const box = await within(panel()).findByRole('textbox', { name: 'New memory' })
  await user.type(box, 'x'.repeat(41))
  expect(within(panel()).getByRole('button', { name: 'Save memory' })).toBeDisabled()
  await user.click(within(panel()).getByRole('button', { name: 'Delete all' }))
  expect(await within(panel()).findByText('All deleted.')).toBeInTheDocument()
  expect(stored).toEqual([])
})

test('a record that does not verify is shown as such, and only deleted', async () => {
  stored = [memory('a', 'planted', false)]
  const user = start()
  await user.click(await screen.findByRole('button', { name: 'Memory: 0 in use · 1 not verified', hidden: true }))
  expect(panel()).toHaveTextContent('Not verified')
  expect(within(panel()).queryByRole('button', { name: 'Edit memory 1' })).not.toBeInTheDocument()
  expect(within(panel()).getByRole('button', { name: 'Delete memory 1' })).toBeEnabled()
  // Nothing to use, so the server is not asked to read anything.
  await ask(user, 'hi')
  expect(request(0).body).not.toHaveProperty('memory')
  expect(request(0).headers).not.toHaveProperty('x-id-token')
})

test('chat sends the token and a flag, never memory text; off sends neither', async () => {
  stored = [memory('a', 'very private')]
  const user = start()
  await screen.findByRole('button', { name: 'Memory: 1 in use', hidden: true })
  await ask(user, 'hi')
  expect(request(0).body.memory).toBe(true)
  expect(request(0).headers['x-id-token']).toBe('id-token')
  expect(JSON.stringify(request(0))).not.toContain('very private')
  expect(messages()).toHaveTextContent('Input includes 1 memory.')
  // Without a tool, a link works as before.
  expect(within(messages()).getByRole('link', { name: 'a link' })).toBeInTheDocument()

  await user.click(opener())
  await user.click(within(panel()).getByRole('checkbox', { name: 'Use in this conversation' }))
  expect(screen.getByRole('button', { name: 'Memory: off here', hidden: true })).toBeInTheDocument()
  await ask(user, 'again')
  expect(request(1).body).not.toHaveProperty('memory')
  expect(request(1).headers).not.toHaveProperty('x-id-token')

  await user.click(screen.getByRole('button', { name: 'New chat' }))
  expect(screen.getByRole('button', { name: 'Memory: 1 in use', hidden: true })).toBeInTheDocument()
})

test('with a tool on, links are written out, also after saving', async () => {
  stored = [memory('a', 'one')]
  const user = start()
  await screen.findByRole('button', { name: 'Memory: 1 in use', hidden: true })
  await user.click(screen.getByText('Tools'))
  await user.click(screen.getByRole('checkbox', { name: 'Docs' }))
  expect(screen.getByRole('status', { name: 'Tools notice' })).toHaveTextContent('your words and your saved memories')
  await ask(user, 'hi')
  expect(messages()).toHaveTextContent('a link (https://x.test/q)')
  expect(within(messages()).queryByRole('link', { name: 'a link' })).not.toBeInTheDocument()

  await user.click(screen.getByRole('switch', { name: 'Zero Data Retention', hidden: true }))
  await waitFor(() => expect(saved).toBeDefined())
  expect(saved).toMatchObject({ messages: [{ role: 'user' }, { reply: { memories: 1 } }] })
})

test('the approval notice says memories can be sent', async () => {
  stored = [memory('a', 'one')]
  const call = { id: 'c1', server: 'docs', tool: 'search', input: { q: 'one' } }
  replies = [
    () => lines({ type: 'memory', count: 1 }, { type: 'tool_calls', calls: [call], state: 's' }, { type: 'done', stopReason: 'tool_use' }),
    () => lines({ type: 'memory', count: 1 }, { type: 'tool_result', id: 'c1', status: 'denied', text: 'no' }, { type: 'delta', text: 'ok' }, done),
  ]
  const user = start()
  await screen.findByRole('button', { name: 'Memory: 1 in use', hidden: true })
  await user.click(screen.getByText('Tools'))
  await user.click(screen.getByRole('checkbox', { name: 'Docs' }))
  await ask(user, 'hi')
  expect(messages()).toHaveTextContent('The model has your saved memories, so this can include them.')

  await user.click(within(messages()).getByRole('button', { name: "Don't allow" }))
  await screen.findByRole('button', { name: 'Send' })
  expect(request(1).body.memory).toBe(true)
  expect(messages()).not.toHaveTextContent('so this can include them')
})

test('says when a reply could not use memory', async () => {
  stored = [memory('a', 'one')]
  replies = [() => lines({ type: 'memory', count: 0, unavailable: true }, { type: 'delta', text: 'ok' }, done)]
  const user = start()
  await screen.findByRole('button', { name: 'Memory: 1 in use', hidden: true })
  await ask(user, 'hi')
  expect(messages()).toHaveTextContent('this reply didn\'t use them')
})

test('"remember ..." opens the box with the user’s own words, and saves nothing by itself', async () => {
  const user = start()
  await screen.findByRole('button', { name: 'Memory', hidden: true })
  await ask(user, 'Please remember that I am vegetarian')

  const box = within(panel()).getByRole('textbox', { name: 'New memory' })
  expect(box).toHaveValue('I am vegetarian')
  expect(box).toHaveFocus()
  expect(messages()).toHaveTextContent('Please remember that I am vegetarian')
  expect(chatCalls()).toHaveLength(1)
  expect(writes()).toHaveLength(0)
})

test.each([
  ['remember this: use metric units', 'use metric units'],
  ['Remember, I live in Ohio.', 'I live in Ohio.'],
  ['remember to answer briefly', 'remember to answer briefly'],
  ['remember that if I ask for code, I mean TypeScript', 'if I ask for code, I mean TypeScript'],
  ['remember this', null],
  ['remember when we talked about DNS', null],
  ['Remember the DNS question?', null],
  ['Do you remember my name', null],
  ['remembering is hard', null],
])('%s', (message, words) => {
  expect(toRemember(message)).toBe(words)
})

// #220: said at the switch, with nothing to open.
const NOTE = 'Memories you add are saved, even when this is On.'

test('the switch says memories are saved, On or Off, with no memories', async () => {
  const user = start()
  await waitFor(() => expect(memoryCalls()).toHaveLength(1))
  await user.click(screen.getByRole('button', { name: /^Privacy/ }))
  const toggle = screen.getByRole('switch', { name: 'Zero Data Retention' })
  expect(toggle).toBeChecked()
  expect(screen.getByText(NOTE)).toBeVisible()
  expect(screen.getByText(NOTE).closest('details')).toBeNull()

  await ask(user, 'hi')
  await user.click(screen.getByRole('button', { name: /^Privacy/ }))
  await user.click(toggle)
  await waitFor(() => expect(saved).toBeDefined())
  expect(toggle).not.toBeChecked()
  expect(screen.getByText(NOTE)).toBeVisible()
})

test('the note is left out when memory is not available for the account', async () => {
  const usual = fetchMock.getMockImplementation()!
  fetchMock.mockImplementation(async (url, init) =>
    url.includes('/memories') ? json(403, { code: 'saving_unavailable' }) : usual(url, init),
  )
  onTestFinished(() => void fetchMock.mockImplementation(usual))
  start()
  await waitFor(() => expect(screen.queryByText(NOTE)).not.toBeInTheDocument())
  expect(screen.queryByRole('button', { name: /^Memory/, hidden: true })).not.toBeInTheDocument()
})

test('what is still kept names the Google picture address and the firewall samples', () => {
  start()
  const kept = screen.getByText('What is still kept when this is On').closest('details')!
  expect(kept).toHaveTextContent('name, email address, and the address of your Google picture')
  expect(kept).toHaveTextContent('firewall also keeps a short sample of web requests, including IP addresses')
})
