// Sends one chat turn and reads the streamed reply: one JSON event per line.
// Only the codes below leave this file. Server, AWS, and model error text is
// never shown, and nothing is logged.
import type { Turn } from './history'

/** The reply must produce something this often, or it is abandoned. */
const IDLE_TIMEOUT_MS = 65_000

export const NOTICES = {
  expired: 'Your sign-in has expired. Sign out, then sign in again.',
  throttled: 'Too many messages at once. Wait a few seconds and try again.',
  day_limit: "The demo's daily chat limit is reached. Try again tomorrow (UTC).",
  month_limit: "The demo's monthly chat limit is reached.",
  disabled: 'Chat is turned off right now.',
  timeout: 'The reply took too long and was cut off. Try again.',
  access_denied: "The model isn't available to this app right now.",
  unavailable: 'The model is temporarily unavailable. Try again shortly.',
  broken: 'The connection broke before the reply finished.',
  network: "Couldn't reach the server. Check your connection and try again.",
  invalid_request: "That message couldn't be sent. Start a new chat and try again.",
  failed: 'Something went wrong. Try again.',
  not_configured: "Chat isn't set up in this build.",
  stopped: 'Stopped.',
  max_tokens: 'The reply reached its length limit.',
  empty: 'The model returned no text. Try again.',
}

export type Notice = keyof typeof NOTICES

const SERVER_CODES: readonly Notice[] = [
  'throttled',
  'day_limit',
  'month_limit',
  'disabled',
  'timeout',
  'access_denied',
  'unavailable',
  'broken',
  'invalid_request',
  'failed',
]

const serverCode = (code: unknown, fallback: Notice): Notice =>
  SERVER_CODES.find((known) => known === code) ?? fallback

const byStatus = (status: number): Notice => {
  if (status === 401 || status === 403) return 'expired'
  if (status === 429) return 'throttled'
  if (status === 504) return 'timeout'
  if (status === 503) return 'unavailable'
  return 'failed'
}

/**
 * Calls `onText` for each piece of the reply. Returns a notice about how it
 * ended, or null for a normal end. Aborting `signal` stops it.
 */
export async function streamReply(options: {
  apiUrl: string
  token: string | undefined
  turns: Turn[]
  signal: AbortSignal
  onText: (text: string) => void
}): Promise<Notice | null> {
  const { apiUrl, token, turns, signal, onText } = options
  if (!token) return 'expired'

  const idle = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  const alive = () => {
    clearTimeout(timer)
    timer = setTimeout(() => idle.abort(), IDLE_TIMEOUT_MS)
  }
  // Why a request or read failed, when we ended it ourselves.
  const ended = (otherwise: Notice): Notice => (signal.aborted ? 'stopped' : idle.signal.aborted ? 'timeout' : otherwise)

  alive()
  const either = AbortSignal.any([signal, idle.signal])
  try {
    let response: Response
    try {
      response = await fetch(`${apiUrl}/chat`, {
        method: 'POST',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ messages: turns }),
        cache: 'no-store',
        credentials: 'omit',
        signal: either,
      })
    } catch {
      return ended('network')
    }

    if (!response.ok) {
      // API Gateway's own refusals carry no code; the status decides.
      const body = (await response.json().catch(() => null)) as { code?: unknown } | null
      return response.status === 401 ? 'expired' : serverCode(body?.code, byStatus(response.status))
    }
    if (!response.body) return 'broken'

    const reader = response.body.getReader()
    const decoder = new TextDecoder()
    let buffered = ''
    let received = false
    // Ends a read that is waiting, so that stopping takes effect at once.
    const stop = () => void reader.cancel().catch(() => {})
    either.addEventListener('abort', stop)
    try {
      for (;;) {
        const { done, value } = await reader.read()
        // Stopped or idle, whatever the read returned.
        if (either.aborted || done) return ended('broken')
        alive()
        buffered += decoder.decode(value, { stream: true })
        const lines = buffered.split('\n')
        buffered = lines.pop() ?? ''
        for (const line of lines) {
          const event = JSON.parse(line) as { type?: unknown; text?: unknown; stopReason?: unknown; code?: unknown }
          if (event.type === 'delta' && typeof event.text === 'string') {
            received = true
            onText(event.text)
          } else if (event.type === 'done') {
            if (event.stopReason === 'max_tokens') return 'max_tokens'
            return received ? null : 'empty'
          } else if (event.type === 'error') {
            return serverCode(event.code, 'failed')
          }
        }
      }
    } catch {
      return ended('broken')
    } finally {
      either.removeEventListener('abort', stop)
      // Ends the request if it is still open.
      stop()
    }
  } finally {
    clearTimeout(timer)
  }
}
