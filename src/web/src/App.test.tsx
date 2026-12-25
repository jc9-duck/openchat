import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import axe from 'axe-core'
import { expect, test, vi } from 'vitest'
import { App } from './App'
import { DEMO_MODEL_NAME, DEMO_REPLY, demoConversations } from './demo/fixtures'

const account = { label: 'demo@example.com', onSignOut: () => {}, getAccessToken: () => undefined }
const [first, second] = demoConversations
const messages = () => screen.getByRole('log', { name: 'Messages' })

test('renders the labeled shell regions and the single model', () => {
  render(<App account={account} />)

  expect(screen.getByText('Demo data, no backend')).toBeInTheDocument()
  const list = screen.getByRole('navigation', { name: 'Conversations' })
  expect(within(list).getAllByRole('button')).toHaveLength(demoConversations.length)
  expect(within(messages()).getByText(first.messages[0].text)).toBeInTheDocument()
  expect(screen.getByRole('textbox', { name: 'Message' })).toBeInTheDocument()
  expect(screen.getByText(DEMO_MODEL_NAME, { exact: false })).toBeInTheDocument()
  expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
})

test('switches conversations with the keyboard', async () => {
  const user = userEvent.setup()
  render(<App account={account} />)

  const target = screen.getByRole('button', { name: second.title })
  target.focus()
  await user.keyboard('{Enter}')

  expect(screen.getByRole('heading', { level: 2, name: second.title })).toBeInTheDocument()
  expect(within(messages()).getByText(second.messages[0].text)).toBeInTheDocument()
  expect(within(messages()).queryByText(first.messages[0].text)).not.toBeInTheDocument()
})

test('reaches every control in order with Tab', async () => {
  const user = userEvent.setup()
  render(<App account={account} />)

  const expected = [
    screen.getByRole('link', { name: 'Skip to message input' }),
    screen.getByRole('button', { name: 'Sign out' }),
    screen.getByRole('button', { name: 'Conversations' }),
    screen.getByRole('button', { name: first.title }),
    screen.getByRole('button', { name: second.title }),
    messages(),
    screen.getByRole('textbox', { name: 'Message' }),
  ]
  for (const element of expected) {
    await user.tab()
    expect(element).toHaveFocus()
  }
})

test('sends with Enter and answers locally without any network request', async () => {
  const fetchSpy = vi.spyOn(globalThis, 'fetch')
  const user = userEvent.setup()
  render(<App account={account} />)

  const input = screen.getByRole('textbox', { name: 'Message' })
  expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled()
  await user.type(input, 'Hello{Enter}')

  expect(await within(messages()).findByText('Hello')).toBeInTheDocument()
  expect(within(messages()).getByText(DEMO_REPLY)).toBeInTheDocument()
  expect(input).toHaveValue('')
  expect(fetchSpy).not.toHaveBeenCalled()
})

test('toggles the conversation list and returns focus when it closes', async () => {
  const user = userEvent.setup()
  render(<App account={account} />)
  const toggle = screen.getByRole('button', { name: 'Conversations' })

  await user.click(toggle)
  expect(toggle).toHaveAttribute('aria-expanded', 'true')

  screen.getByRole('button', { name: second.title }).focus()
  await user.keyboard('{Escape}')
  expect(toggle).toHaveAttribute('aria-expanded', 'false')
  expect(toggle).toHaveFocus()

  await user.click(toggle)
  await user.click(screen.getByRole('button', { name: second.title }))
  expect(toggle).toHaveAttribute('aria-expanded', 'false')
  expect(toggle).toHaveFocus()
})

// Color contrast needs real layout, so jsdom cannot check it.
test('has no automatically detectable accessibility violations', async () => {
  const { baseElement } = render(<App account={account} />)

  const { violations } = await axe.run(baseElement, {
    rules: { 'color-contrast': { enabled: false } },
  })

  expect(violations.map((v) => v.id)).toEqual([])
})
