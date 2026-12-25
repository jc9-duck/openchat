import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, test, vi } from 'vitest'
import { GoogleSignInButton } from './GoogleSignInButton'

test('is named by its text alone, with the G hidden from assistive technology', () => {
  render(<GoogleSignInButton onClick={() => {}} />)
  const button = screen.getByRole('button', { name: 'Sign in with Google' })
  const logo = button.querySelector('svg')
  expect(logo).toHaveAttribute('aria-hidden', 'true')
  expect(logo).toHaveAttribute('focusable', 'false')
})

test('loads nothing from another origin', () => {
  const { container } = render(<GoogleSignInButton onClick={() => {}} />)
  expect(container.querySelector('img, image, script, link, use')).toBeNull()
  expect(container.innerHTML).not.toMatch(/url\((?!#)|(href|src)="http/)
})

test('takes keyboard focus and activates with Enter and Space', async () => {
  const onClick = vi.fn()
  const user = userEvent.setup()
  render(<GoogleSignInButton onClick={onClick} />)
  await user.tab()
  expect(screen.getByRole('button')).toHaveFocus()
  await user.keyboard('{Enter}')
  await user.keyboard(' ')
  expect(onClick).toHaveBeenCalledTimes(2)
})
