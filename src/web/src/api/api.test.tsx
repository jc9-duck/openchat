import { render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { ApiStatus } from './ApiStatus'
import { readApiUrl } from './config'

const apiUrl = 'https://abc123.execute-api.us-east-1.amazonaws.com/dev'
const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>()
const token = () => 'access-token'

beforeEach(() => vi.stubGlobal('fetch', fetchMock))
afterEach(() => {
  vi.unstubAllGlobals()
  fetchMock.mockReset()
})

test('sends the access token to the authenticated route without cookies', async () => {
  fetchMock.mockResolvedValue(new Response(JSON.stringify({ sub: 'user-1' })))
  render(<ApiStatus apiUrl={apiUrl} getAccessToken={token} />)

  expect(await screen.findByText('API access verified')).toBeInTheDocument()
  expect(fetchMock).toHaveBeenCalledTimes(1)
  expect(fetchMock.mock.calls[0][0]).toBe(`${apiUrl}/me`)
  expect(fetchMock.mock.calls[0][1]).toMatchObject({
    headers: { authorization: 'Bearer access-token' },
    credentials: 'omit',
  })
  expect(document.body).not.toHaveTextContent('user-1')
})

test.each([
  ['a 401', async () => new Response('{"message":"Unauthorized"}', { status: 401 })],
  ['a network error', async () => Promise.reject(new TypeError('offline'))],
  ['an unexpected body', async () => new Response('{}')],
])('reports %s without its detail', async (_, answer) => {
  fetchMock.mockImplementation(answer)
  render(<ApiStatus apiUrl={apiUrl} getAccessToken={token} />)

  expect(await screen.findByText('API access check failed')).toBeInTheDocument()
  expect(document.body).not.toHaveTextContent(/Unauthorized|offline/)
})

test('sends nothing without a token', async () => {
  render(<ApiStatus apiUrl={apiUrl} getAccessToken={() => undefined} />)

  expect(await screen.findByText('API access check failed')).toBeInTheDocument()
  expect(fetchMock).not.toHaveBeenCalled()
})

test('accepts only an https API address', () => {
  expect(readApiUrl({ VITE_API_URL: `${apiUrl}/` })).toBe(apiUrl)
  expect(readApiUrl({ VITE_API_URL: 'http://insecure' })).toBeNull()
  expect(readApiUrl({})).toBeNull()
})
