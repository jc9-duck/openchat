// Compare two models (#199), against a stand-in for the API. Each side is an
// ordinary chat request, so the server's own checks are tested in src/api.
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import axe from 'axe-core'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { App } from './App'
import { NOTICES } from './chat/client'
import type { SavedMessage } from './conversations/api'
import { GPT_20, LIST, NEMOTRON, QWEN } from './test/models'
import { chooseModel, modelButton } from './test/picker'
import { hideWelcome } from './test/welcome'

const apiUrl = 'https://abc123.execute-api.us-east-1.amazonaws.com/dev'
const account = { label: 'demo', onSignOut: () => {}, getAccessToken: () => 'access', getIdToken: () => 'id' }
const models = { ...LIST, added: LIST.added.map((model) => ({ ...model, tools: true })), webSearch: true }

const usage = { inputTokens: 1_000, outputTokens: 500 }
const says = (text: string) => [
  { type: 'delta', text },
  { type: 'done', stopReason: 'end_turn', usage },
]
const lines = (events: object[]) => events.map((event) => `${JSON.stringify(event)}\n`).join('')

type Answer = () => Response
const replies = (events: object[]): Answer => () => new Response(lines(events))
const refused = (status: number, code: string): Answer => () => new Response(JSON.stringify({ code }), { status })
/** A reply that never ends until it is stopped. */
const hangs = (text: string): Answer => () =>
  new Response(
    new ReadableStream({
      start: (controller) => controller.enqueue(new TextEncoder().encode(lines([{ type: 'delta', text }]))),
    }),
  )

/** By model, in the order asked. */
let answers: Record<string, Answer[]>
let saves: SavedMessage[][]
const json = (body: object) => new Response(JSON.stringify(body))
const fetchMock = vi.fn(async (url: string, init: RequestInit) => {
  if (url.endsWith('/chat')) return answers[(JSON.parse(init.body as string) as { model: string }).model]!.shift()!()
  const match = /\/conversations(?:\/(.+))?$/.exec(url)
  if (!match) return json({ sub: 'user-1' })
  if (!match[1]) return json({ conversations: [] })
  saves.push((JSON.parse(init.body as string) as { messages: SavedMessage[] }).messages)
  return json({ id: match[1], version: saves.length })
})
const chats = () =>
  fetchMock.mock.calls
    .filter(([url]) => url.endsWith('/chat'))
    .map(([, init]) => JSON.parse(init.body as string) as Record<string, unknown>)

beforeEach(() => {
  hideWelcome()
  answers = { [NEMOTRON.id]: [replies(says('From Nemotron'))], [GPT_20.id]: [replies(says('From gpt-oss'))] }
  saves = []
  vi.stubGlobal('fetch', fetchMock)
  vi.spyOn(window, 'confirm').mockReturnValue(true)
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  fetchMock.mockClear()
})

type User = ReturnType<typeof userEvent.setup>
const messages = () => screen.getByRole('log', { name: 'Messages' })
const input = () => screen.getByRole('textbox', { name: 'Message' })
const ask = (user: User, text: string) => user.type(input(), `${text}{Enter}`)
const pickButton = (name: RegExp) => screen.findByRole('button', { name: new RegExp(`^Continue with this one: .*${name.source}`) })
const side = (which: 'First' | 'Second') => screen.getByRole('region', { name: new RegExp(`^${which} reply`) })

async function compareWith(user: User, id: string) {
  await user.click(modelButton())
  await user.click(screen.getByRole('button', { name: 'Compare two models' }))
  const menu = screen.getByRole('group', { name: 'Choose the second model' })
  const item = menu.querySelector<HTMLElement>(`[data-model="${id}"]`)!
  const group = item.closest('details')!
  if (!group.open) await user.click(group.querySelector('summary')!)
  await user.click(item)
  await user.keyboard('{Escape}')
}

async function start() {
  const user = userEvent.setup()
  render(<App models={models} account={account} apiUrl={apiUrl} />)
  return user
}

test('compare is off until chosen in the picker, says its cost before sending, and turns off in one action', async () => {
  const user = await start()
  expect(screen.queryByText(/Compare is on/)).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Turn compare off' })).not.toBeInTheDocument()

  await compareWith(user, GPT_20.id)
  expect(modelButton()).toHaveAccessibleName(`Model: ${NEMOTRON.name}, compared with ${GPT_20.name}`)
  expect(modelButton()).toHaveTextContent(`${NEMOTRON.name} vs ${GPT_20.name}`)
  expect(screen.getByText(/Compare is on/)).toHaveTextContent('counts as two chats')
  expect(screen.getByText(/Compare is on/)).toHaveTextContent('Tools and web search are off')
  expect(screen.getByText(/Compare is on/)).toHaveTextContent('Zero Data Retention is On, so nothing is saved')
  expect(screen.queryByRole('button', { name: /Web search/ })).not.toBeInTheDocument()
  expect(chats()).toHaveLength(0)

  await user.click(screen.getByRole('button', { name: 'Turn compare off' }))
  expect(modelButton()).toHaveAccessibleName(`Model: ${NEMOTRON.name}`)
  expect(screen.queryByText(/Compare is on/)).not.toBeInTheDocument()
  await ask(user, 'Hello')
  await screen.findByRole('button', { name: 'Regenerate' })
  expect(chats()).toHaveLength(1)
})

test('asks both at once with tools and search off, and waits for a pick', async () => {
  const user = await start()
  await user.click(screen.getByRole('switch', { name: 'Web search', hidden: true }))
  await compareWith(user, GPT_20.id)
  await ask(user, 'Which is better?')
  await pickButton(/gpt-oss/)

  expect(chats()).toHaveLength(2)
  const [first, second] = chats()
  expect(first).toMatchObject({ model: NEMOTRON.id, effort: 'medium' })
  expect(second).toMatchObject({ model: GPT_20.id, effort: 'medium' })
  expect(first!.messages).toEqual([{ role: 'user', content: 'Which is better?' }])
  expect(second!.messages).toEqual(first!.messages)
  expect(first).not.toHaveProperty('tools')
  expect(second).not.toHaveProperty('tools')
  expect(side('First')).toHaveTextContent('From Nemotron')
  expect(side('Second')).toHaveTextContent('From gpt-oss')
  expect(messages()).toHaveTextContent('Which is better?')
  expect(within(messages()).queryByRole('button', { name: 'Edit message' })).not.toBeInTheDocument()
  expect(modelButton()).toBeDisabled()
  expect(screen.getByRole('button', { name: 'Turn compare off' })).toBeDisabled()

  // Nothing more goes until one is picked, and what was typed stays.
  await ask(user, 'More')
  expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled()
  expect(chats()).toHaveLength(2)
  expect(input()).toHaveValue('More')
})

test('goes on from the picked reply with its model, with compare off and the other gone', async () => {
  answers[GPT_20.id] = [replies(says('From gpt-oss')), replies(says('And more'))]
  const user = await start()
  await compareWith(user, GPT_20.id)
  await ask(user, 'Which is better?')
  await user.click(await pickButton(/gpt-oss/))

  expect(screen.queryByRole('region', { name: /reply/ })).not.toBeInTheDocument()
  expect(messages()).toHaveTextContent('From gpt-oss')
  expect(messages()).not.toHaveTextContent('From Nemotron')
  expect(modelButton()).toHaveAccessibleName(`Model: ${GPT_20.name}`)
  expect(screen.getByRole('button', { name: 'Edit message' })).toBeInTheDocument()
  // Both were billed, so both are in the total.
  expect(screen.getByText('Usage and estimated cost').closest('details')).toHaveTextContent('2,000 input tokens')

  await ask(user, 'Go on')
  await waitFor(() => expect(messages()).toHaveTextContent('And more'))
  expect(chats()).toHaveLength(3)
  expect(chats()[2]).toMatchObject({
    model: GPT_20.id,
    messages: [
      { role: 'user', content: 'Which is better?' },
      { role: 'assistant', content: 'From gpt-oss' },
      { role: 'user', content: 'Go on' },
    ],
  })
})

test('saves nothing until a pick, and then only the picked reply', async () => {
  const user = await start()
  await user.click(screen.getByRole('button', { name: /^Privacy:/ }))
  await user.click(screen.getByRole('switch', { name: 'Zero Data Retention' }))
  await compareWith(user, GPT_20.id)
  expect(screen.getByText(/Compare is on/)).toHaveTextContent('Only your message and the reply you pick are saved')
  await ask(user, 'Which is better?')
  const pick = await pickButton(/Nemotron/)
  expect(saves).toHaveLength(0)

  await user.click(pick)
  await waitFor(() => expect(saves).toHaveLength(1))
  expect(JSON.stringify(saves[0])).toContain('From Nemotron')
  expect(JSON.stringify(saves[0])).not.toContain('From gpt-oss')
  expect(saves[0]).toHaveLength(2)
})

test('leaves the other reply usable when one is refused, and can ask that side again', async () => {
  answers[GPT_20.id] = [refused(429, 'day_limit'), replies(says('Second time'))]
  const user = await start()
  await compareWith(user, GPT_20.id)
  await ask(user, 'Which is better?')
  await pickButton(/Nemotron/)

  expect(side('Second')).toHaveTextContent(NOTICES.day_limit)
  expect(within(side('Second')).queryByRole('button', { name: /^Continue/ })).not.toBeInTheDocument()
  expect(within(side('First')).queryByRole('button', { name: /^Try again/ })).not.toBeInTheDocument()

  await user.click(within(side('Second')).getByRole('button', { name: /^Try again \(one more chat\)/ }))
  await waitFor(() => expect(side('Second')).toHaveTextContent('Second time'))
  expect(chats()).toHaveLength(3)
  expect(side('First')).toHaveTextContent('From Nemotron')
  await user.click(await pickButton(/gpt-oss/))
  expect(messages()).toHaveTextContent('Second time')
})

test('Stop ends both, and what arrived can be picked', async () => {
  answers = { [NEMOTRON.id]: [hangs('Half from Nemotron')], [QWEN.id]: [hangs('Half from Qwen')] }
  const user = await start()
  await compareWith(user, QWEN.id)
  await ask(user, 'Which is better?')
  await waitFor(() => expect(side('Second')).toHaveTextContent('Half from Qwen'))
  expect(screen.queryByRole('button', { name: /^Continue with this one/ })).not.toBeInTheDocument()

  await user.click(screen.getByRole('button', { name: 'Stop' }))
  await pickButton(/Qwen/)
  expect(side('First')).toHaveTextContent(NOTICES.stopped)
  expect(side('Second')).toHaveTextContent(NOTICES.stopped)
})

test('Discard both keeps the earlier chat and puts the message back in the box', async () => {
  const user = await start()
  await chooseModel(user, NEMOTRON.id)
  await compareWith(user, GPT_20.id)
  await ask(user, 'Which is better?')
  await pickButton(/Nemotron/)
  await user.click(screen.getByRole('button', { name: 'Discard both' }))

  expect(messages()).not.toHaveTextContent('From Nemotron')
  expect(input()).toHaveValue('Which is better?')
  // Still on: the note is there before it is sent again.
  expect(screen.getByText(/Compare is on/)).toBeInTheDocument()
  expect(saves).toHaveLength(0)
})

test('a new chat drops the comparison and turns compare off', async () => {
  const user = await start()
  await compareWith(user, GPT_20.id)
  await ask(user, 'Which is better?')
  await pickButton(/Nemotron/)
  await user.click(screen.getByRole('button', { name: /menu/i }))
  await user.click(screen.getByRole('button', { name: 'New chat' }))

  expect(screen.queryByRole('region', { name: /reply/ })).not.toBeInTheDocument()
  expect(modelButton()).toHaveAccessibleName(`Model: ${NEMOTRON.name}`)
  expect(screen.queryByText(/Compare is on/)).not.toBeInTheDocument()
})

test('the second model’s effort is set in the picker', async () => {
  const user = await start()
  await compareWith(user, GPT_20.id)
  await user.click(modelButton())
  await user.selectOptions(screen.getByRole('combobox', { name: 'Its effort' }), 'high')
  await user.keyboard('{Escape}')
  await ask(user, 'Which is better?')
  await pickButton(/High/)
  expect(chats()[1]).toMatchObject({ model: GPT_20.id, effort: 'high' })
})

test('has no accessibility violations while comparing', async () => {
  const user = await start()
  await compareWith(user, GPT_20.id)
  await ask(user, 'Which is better?')
  await pickButton(/Nemotron/)
  const found = await axe.run(document.body, { rules: { 'color-contrast': { enabled: false } } })
  expect(found.violations).toEqual([])
})
