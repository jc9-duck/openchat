// Saving and Zero Data Retention through the UI (#139, #23, #26), against an
// in-memory stand-in for the API. The real routes, keys and isolation are tested
// in src/api and tests/live/conversations-smoke.sh.
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import axe from 'axe-core'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { App } from '../App'
import { textOf, type SavedMessage } from './api'
import { hideWelcome } from '../test/welcome'
import { LIST } from '../test/models'

const apiUrl = 'https://abc123.execute-api.us-east-1.amazonaws.com/dev'
const account = {
  label: 'demo@example.com',
  onSignOut: () => {},
  getAccessToken: () => 'access-token',
  getIdToken: () => 'id-token',
}

interface Stored {
  version: number
  messages: SavedMessage[]
}
const server = new Map<string, Stored>()
/** IDs that were deleted. They are never saved again (#214). */
const gone = new Set<string>()
/** Replies to use instead of the stand-in's, one per matching request. */
const failures: { method: string; reply: (apply: () => Response) => Response | Promise<Response> }[] = []

const said = (role: SavedMessage['role'], text: string): SavedMessage => ({ role, parts: [{ type: 'text', text }] })

const json = (status: number, body: object) => new Response(JSON.stringify(body), { status })

function conversations(method: string, id: string | undefined, init: RequestInit): Response {
  if (!id) {
    const list = [...server].map(([key, { version, messages }]) => ({
      id: key,
      title: textOf(messages[0]),
      version,
      state: 'saved',
      updatedAt: '2026-12-27T00:00:00.000Z',
    }))
    return json(200, { conversations: list })
  }
  const stored = server.get(id)
  if (method === 'DELETE') {
    server.delete(id)
    gone.add(id)
    return json(200, { id, deleted: true })
  }
  if (method === 'GET') return stored ? json(200, { id, ...stored }) : json(404, { code: 'not_found' })
  const { version, messages } = JSON.parse(init.body as string) as Stored
  if (gone.has(id)) return json(404, { code: 'not_found' })
  if (version === 0 && stored) return json(409, { code: 'version_conflict' })
  if (version > 0 && !stored) return json(404, { code: 'not_found' })
  if (stored && stored.version !== version) return json(409, { code: 'version_conflict' })
  server.set(id, { version: version + 1, messages })
  return json(200, { id, version: version + 1 })
}

let replies = 0
const fetchMock = vi.fn(async (url: string, init: RequestInit) => {
  if (url.endsWith('/chat')) {
    const events = [{ type: 'delta', text: `Reply ${++replies}` }, { type: 'done', stopReason: 'end_turn' }]
    return new Response(events.map((event) => `${JSON.stringify(event)}\n`).join(''))
  }
  const match = /\/conversations(?:\/(.+))?$/.exec(url)
  if (!match) return json(200, { sub: 'user-1' })
  const method = init.method!
  const apply = () => conversations(method, match[1], init)
  const at = failures.findIndex((failure) => failure.method === method)
  return at < 0 ? apply() : failures.splice(at, 1)[0].reply(apply)
})

const savedCalls = () => fetchMock.mock.calls.filter(([url]) => url.includes('/conversations'))
const methods = () => savedCalls().map(([, init]) => init.method)

beforeEach(() => {
  hideWelcome()
  replies = 0
  server.clear()
  gone.clear()
  failures.length = 0
  vi.stubGlobal('fetch', fetchMock)
  vi.spyOn(window, 'confirm').mockReturnValue(true)
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  fetchMock.mockClear()
})

const toggle = () => screen.getByRole('switch', { name: 'Zero Data Retention', hidden: true })
const status = () => screen.getByRole('status', { name: 'Save status' })
const messages = () => screen.getByRole('log', { name: 'Messages' })
const panel = () => screen.getByRole('group', { name: 'Saved conversations' })
const click = (user: ReturnType<typeof userEvent.setup>, name: string | RegExp) =>
  user.click(screen.getByRole('button', { name }))
const says = (text: string) => waitFor(() => expect(status()).toHaveTextContent(text))

async function ask(user: ReturnType<typeof userEvent.setup>, text: string) {
  const count = replies
  await user.type(screen.getByRole('textbox', { name: 'Message' }), `${text}{Enter}`)
  await within(messages()).findByText(`Reply ${count + 1}`)
  await screen.findByRole('button', { name: 'Send' })
}

function start() {
  const user = userEvent.setup()
  const view = render(<App models={LIST} account={account} apiUrl={apiUrl} />)
  return { user, ...view }
}

/** A chat with one exchange, saved. */
async function saved() {
  const app = start()
  await ask(app.user, 'Hello')
  await app.user.click(toggle())
  await says('Saved.')
  return app
}

test('with Zero Data Retention On, no saved-conversation route is called', async () => {
  const { user } = start()
  expect(toggle()).toBeChecked()

  await ask(user, 'one')
  await ask(user, 'two')
  await click(user, 'New chat')
  await ask(user, 'three')

  expect(toggle()).toBeChecked()
  expect(status()).toHaveTextContent('Not saved.')
  expect(savedCalls()).toHaveLength(0)
  expect(window.confirm).not.toHaveBeenCalled()
})

test('turning it Off saves the conversation so far, then each later turn', async () => {
  const { user } = await saved()

  expect(toggle()).not.toBeChecked()
  const [url, init] = savedCalls()[0]
  expect(url).toMatch(/\/conversations\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/)
  expect(init).toMatchObject({
    method: 'PUT',
    headers: { authorization: 'Bearer access-token', 'x-id-token': 'id-token' },
    credentials: 'omit',
  })

  await ask(user, 'again')
  await says('Saved.')
  expect([...server.values()]).toEqual([
    {
      version: 2,
      messages: [
        expect.objectContaining(said('user', 'Hello')),
        expect.objectContaining(said('assistant', 'Reply 1')),
        expect.objectContaining(said('user', 'again')),
        expect.objectContaining(said('assistant', 'Reply 2')),
      ],
    },
  ])
})

test('a saved conversation survives a reload, continues, and is deleted only after confirming', async () => {
  const first = await saved()
  first.unmount()

  // A reload, or another device signed in to the same account.
  const { user } = start()
  await click(user, 'Saved conversations')
  await user.click(await within(panel()).findByRole('button', { name: 'Open Hello' }))

  expect(await within(messages()).findByText('Reply 1')).toBeInTheDocument()
  expect(toggle()).not.toBeChecked()
  expect(status()).toHaveTextContent('Saved.')

  await ask(user, 'more')
  await says('Saved.')
  expect([...server.values()][0]).toMatchObject({ version: 2, messages: { length: 4 } })

  vi.mocked(window.confirm).mockReturnValueOnce(false)
  await user.click(toggle())
  expect(server.size).toBe(1)
  expect(toggle()).not.toBeChecked()

  await user.click(toggle())
  await says('The saved copy was deleted.')
  expect(toggle()).toBeChecked()
  expect(server.size).toBe(0)

  await click(user, 'Saved conversations')
  expect(await within(panel()).findByText('No saved conversations.')).toBeInTheDocument()
})

test('the list deletes after confirming, and clears the chat if it was open', async () => {
  const { user } = await saved()
  await click(user, 'Saved conversations')
  const remove = await within(panel()).findByRole('button', { name: 'Delete Hello' })

  vi.mocked(window.confirm).mockReturnValueOnce(false)
  await user.click(remove)
  expect(server.size).toBe(1)

  await user.click(remove)
  expect(await within(panel()).findByText('No saved conversations.')).toBeInTheDocument()
  expect(within(messages()).queryByText('Hello')).not.toBeInTheDocument()
  expect(toggle()).toBeChecked()
})

test('a delete from the list that is not confirmed keeps the row and says so', async () => {
  const { user } = await saved()
  await click(user, 'New chat')
  await click(user, 'Saved conversations')
  let release!: () => void
  failures.push({
    method: 'DELETE',
    reply: () => new Promise((resolve) => (release = () => resolve(json(502, { code: 'delete_incomplete' })))),
  })

  await user.click(await within(panel()).findByRole('button', { name: 'Delete Hello' }))
  expect(screen.getByRole('button', { name: 'Saved conversations' })).toBeDisabled()
  release()

  expect(await within(panel()).findByRole('alert')).toHaveTextContent('Delete of “Hello” not confirmed.')
  expect(within(panel()).getByText('Hello')).toBeInTheDocument()
  expect(server.size).toBe(1)
})

test('says nothing is saved or deleted until the API confirms it', async () => {
  let release!: () => void
  const hold = () =>
    failures.push({
      method: 'PUT',
      reply: (apply) => new Promise((resolve) => (release = () => resolve(apply()))),
    })
  const { user } = start()
  await ask(user, 'Hello')

  hold()
  await user.click(toggle())
  expect(status()).toHaveTextContent('Saving…')
  expect(toggle()).toBeDisabled()
  expect(screen.getByRole('button', { name: 'New chat' })).toBeDisabled()
  release()
  await says('Saved.')

  failures.push({ method: 'DELETE', reply: (apply) => new Promise((resolve) => (release = () => resolve(apply()))) })
  await user.click(toggle())
  expect(status()).toHaveTextContent('Deleting the saved copy…')
  expect(toggle()).not.toBeChecked()
  release()
  await says('The saved copy was deleted.')
})

test.each([
  ['no key for this account', 403, 'saving_unavailable', "Nothing was saved. Saving isn't available"],
  ['the service being unavailable', 503, 'unavailable', 'Not saved. Saving is temporarily unavailable'],
  ['a limit', 409, 'limit_reached', 'Not saved. A limit'],
  ['an unexplained error', 500, 'secret detail', "Couldn't confirm whether this was saved"],
])('reports a save refused for %s', async (_, code, body, words) => {
  failures.push({ method: 'PUT', reply: () => json(code, { code: body }) })
  const { user } = start()
  await ask(user, 'Hello')
  await user.click(toggle())

  await says(words)
  expect(status()).not.toHaveTextContent(/^Saved|secret/)
  expect(server.size).toBe(0)
})

test('a failed save can be tried again', async () => {
  failures.push({ method: 'PUT', reply: () => json(503, { code: 'unavailable' }) })
  const { user } = start()
  await ask(user, 'Hello')
  await user.click(toggle())
  await says('Not saved.')

  await click(user, 'Try saving again')

  await says('Saved.')
  expect(server.size).toBe(1)
})

test('recovers when the reply to a save that worked is lost', async () => {
  failures.push({
    method: 'PUT',
    reply: (apply) => {
      apply()
      return Promise.reject(new TypeError('reset'))
    },
  })
  const { user } = start()
  await ask(user, 'Hello')
  await user.click(toggle())
  await says("Couldn't confirm whether this was saved")

  await ask(user, 'again')

  await says('Saved.')
  expect([...server.values()][0].messages).toHaveLength(4)
})

test('does not overwrite a change made on another device', async () => {
  const { user } = await saved()
  const [id, stored] = [...server][0]
  server.set(id, { version: 2, messages: [...stored.messages, said('user', 'from my phone')] })

  await ask(user, 'from here')

  await says('The latest messages are not saved. An earlier copy is. It was changed on another device')
  expect(textOf(server.get(id)!.messages.at(-1)!)).toBe('from my phone')
  expect(screen.queryByRole('button', { name: 'Try saving again' })).not.toBeInTheDocument()

  await click(user, 'Load the saved version')
  expect(await within(messages()).findByText('from my phone')).toBeInTheDocument()
  expect(status()).toHaveTextContent('Saved.')
})

test('does not bring back a conversation deleted on another device', async () => {
  const { user } = await saved()
  server.clear()

  await ask(user, 'still here')

  await says('The saved copy was deleted elsewhere.')
  expect(toggle()).toBeChecked()
  expect(server.size).toBe(0)
})

// #214. The first save was stored, but its reply was lost.
test('does not bring back a conversation deleted elsewhere when its first save was never confirmed', async () => {
  failures.push({
    method: 'PUT',
    reply: (apply) => {
      apply()
      return Promise.reject(new TypeError('lost'))
    },
  })
  const { user } = start()
  await ask(user, 'Hello')
  await user.click(toggle())
  await waitFor(() => expect(screen.getByRole('button', { name: 'Try saving again' })).toBeInTheDocument())
  const [id] = [...server.keys()]
  conversations('DELETE', id, {})

  await ask(user, 'still here')

  await says('The saved copy was deleted elsewhere.')
  expect(toggle()).toBeChecked()
  expect(server.size).toBe(0)
})

test('a failed delete is not shown as deleted, stops saving, and can be tried again', async () => {
  const { user } = await saved()
  failures.push({ method: 'DELETE', reply: () => json(502, { code: 'delete_incomplete' }) })

  await user.click(toggle())
  await says('Delete not confirmed: a saved copy may still be stored.')
  await user.click(screen.getByRole('button', { name: /^Privacy/ }))
  expect(screen.getByText('Memories you add are saved, even when this is On.')).toBeVisible() // #220
  expect(toggle()).not.toBeChecked()

  await ask(user, 'after')
  expect(methods()).toEqual(['PUT', 'DELETE'])

  await click(user, 'Try deleting again')
  await says('The saved copy was deleted.')
  expect(toggle()).toBeChecked()
  expect(server.size).toBe(0)
})

test('asks before leaving a conversation that did not save', async () => {
  failures.push({ method: 'PUT', reply: () => json(503, { code: 'unavailable' }) })
  const { user } = start()
  await ask(user, 'keep me')
  await user.click(toggle())
  await says('Not saved.')

  vi.mocked(window.confirm).mockReturnValueOnce(false)
  await click(user, 'New chat')

  expect(within(messages()).getByText('keep me')).toBeInTheDocument()
})

test('the list shows loading, an error with a retry, and empty', async () => {
  failures.push({ method: 'GET', reply: () => json(503, { code: 'unavailable' }) })
  const { user } = start()
  await click(user, 'Saved conversations')

  expect(await within(panel()).findByRole('alert')).toHaveTextContent("Couldn't load saved conversations.")
  await user.click(within(panel()).getByRole('button', { name: 'Try again' }))
  expect(await within(panel()).findByText('No saved conversations.')).toBeInTheDocument()

  await user.keyboard('{Escape}')
  expect(screen.queryByRole('group', { name: 'Saved conversations' })).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Saved conversations' })).toHaveFocus()
})

// Color contrast needs real layout, so jsdom cannot check it.
test('the toggle and list have no automatically detectable accessibility violations', async () => {
  const { user, baseElement } = await saved()
  await click(user, 'Saved conversations')
  await within(panel()).findByRole('button', { name: 'Open Hello' })

  const { violations } = await axe.run(baseElement, { rules: { 'color-contrast': { enabled: false } } })

  expect(violations.map((v) => v.id)).toEqual([])
})

const reason = "Saving isn't available for this account."
const usual = fetchMock.getMockImplementation()!
/** Reads of the memories are answered like this until the test ends. */
const memoriesAnswer = (status: number, body: object) =>
  fetchMock.mockImplementation(async (url, init) => (url.endsWith('/memories') ? json(status, body) : usual(url, init)))

describe('what reading the memories says about saving (#232)', () => {
  afterEach(() => void fetchMock.mockImplementation(usual))

  test('the switch is disabled, stays On and says why, when this account is known to have no key', async () => {
    memoriesAnswer(403, { code: 'saving_unavailable' })
    const { user, container } = start()

    await says(`Not saved. ${reason}`)
    expect(toggle()).toBeDisabled()
    expect(toggle()).toBeChecked()
    expect(toggle()).toHaveAccessibleDescription(`Not saved. ${reason}`)

    await user.click(toggle())
    await ask(user, 'one')
    expect(toggle()).toBeChecked()
    expect(savedCalls()).toHaveLength(0)
    expect((await axe.run(container, { rules: { 'color-contrast': { enabled: false } } })).violations).toEqual([])
  })

  test.each([
    ['a temporary failure', 503, 'unavailable'],
    ['an expired sign-in', 401, 'unauthorized'],
    ['too many requests', 429, 'throttled'],
  ])('%s leaves the switch usable', async (_, status, code) => {
    memoriesAnswer(status, { code })
    const { user } = start()
    await screen.findByRole('button', { name: 'Memory: not loaded, so not used', hidden: true })

    expect(toggle()).toBeEnabled()
    expect(toggle()).not.toHaveAccessibleDescription()
    expect(screen.getByRole('status', { name: 'Save status' })).not.toHaveTextContent(reason)
    await user.click(toggle())
    expect(toggle()).not.toBeChecked()
  })
})

test.each([
  ['an empty chat', false],
  ['a chat with messages', true],
])('the shield stores nothing in %s (#336)', async (_, asked) => {
  const { user } = start()
  if (asked) {
    await ask(user, 'private words')
    await screen.findByRole('button', { name: 'Regenerate' })
  }
  await user.click(screen.getByRole('button', { name: /^Privacy/ }))
  expect(toggle()).toBeChecked()
  await ask(user, 'more words')
  await waitFor(() => expect(screen.getAllByRole('button', { name: 'Regenerate' })).toHaveLength(1))
  expect(toggle()).toBeChecked()
  expect(savedCalls()).toHaveLength(0)
})
