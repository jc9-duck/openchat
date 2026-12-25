/**
 * Limits on what the browser may send. They bound the input tokens of one
 * request, and so its cost: a token is at least about one byte of text.
 * The web client trims to the same numbers (src/web/src/chat/history.ts).
 */
export const MAX_BODY_BYTES = 32 * 1024
export const MAX_MESSAGES = 20
export const MAX_USER_CHARS = 4_000
export const MAX_ASSISTANT_CHARS = 8_000

export interface Turn {
  role: 'user' | 'assistant'
  content: string
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const hasOnly = (value: Record<string, unknown>, keys: string[]) => Object.keys(value).every((key) => keys.includes(key))

/**
 * The turns in a request body, or null if anything about it is unexpected. The
 * body carries only turns: a model, system prompt, or token limit is refused.
 * Turns start and end with the user and alternate.
 */
export function readTurns(body: string | null, isBase64Encoded = false): Turn[] | null {
  if (!body) return null
  const text = isBase64Encoded ? Buffer.from(body, 'base64').toString('utf8') : body
  if (Buffer.byteLength(text, 'utf8') > MAX_BODY_BYTES) return null

  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return null
  }
  if (!isRecord(parsed) || !hasOnly(parsed, ['messages'])) return null

  const { messages } = parsed
  if (!Array.isArray(messages) || messages.length > MAX_MESSAGES || messages.length % 2 !== 1) return null

  const turns: Turn[] = []
  for (const [index, message] of messages.entries()) {
    if (!isRecord(message) || !hasOnly(message, ['role', 'content'])) return null
    const role = index % 2 === 0 ? 'user' : 'assistant'
    const { content } = message
    const max = role === 'user' ? MAX_USER_CHARS : MAX_ASSISTANT_CHARS
    if (message.role !== role || typeof content !== 'string') return null
    if (content.trim() === '' || content.length > max) return null
    turns.push({ role, content })
  }
  return turns
}
