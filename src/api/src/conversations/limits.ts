/** What a saved conversation may hold. OpenTofu sets the counts and sizes. */
export interface Limits {
  maxConversations: number
  maxMessages: number
  maxBytes: number
  /** Saves of one conversation. Each save keeps another object version. */
  maxVersions: number
}

export const MAX_USER_CHARS = 4_000
export const MAX_ASSISTANT_CHARS = 20_000
export const TITLE_CHARS = 60

export interface Message {
  role: 'user' | 'assistant'
  content: string
}

export interface SaveRequest {
  /** The version the caller last saw, or 0 for a new conversation. */
  version: number
  messages: Message[]
}

// The browser chooses the ID. It is only ever used under the caller's own sub.
export const isConversationId = (id: unknown): id is string =>
  typeof id === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id)

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const hasOnly = (value: Record<string, unknown>, keys: string[]) => Object.keys(value).every((key) => keys.includes(key))

/**
 * A save request, or null if anything about it is unexpected. A user, key,
 * title, or timestamp in the body is refused, not ignored. Unlike a chat
 * request, turns need not alternate: a stopped reply can leave a gap.
 */
export function readSave(body: string | null, isBase64Encoded: boolean, limits: Limits): SaveRequest | null {
  if (!body) return null
  const text = isBase64Encoded ? Buffer.from(body, 'base64').toString('utf8') : body
  if (Buffer.byteLength(text, 'utf8') > limits.maxBytes) return null

  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return null
  }
  if (!isRecord(parsed) || !hasOnly(parsed, ['version', 'messages'])) return null

  const { version, messages } = parsed
  if (typeof version !== 'number' || !Number.isSafeInteger(version) || version < 0) return null
  if (!Array.isArray(messages) || messages.length < 1 || messages.length > limits.maxMessages) return null

  const clean: Message[] = []
  for (const message of messages) {
    if (!isRecord(message) || !hasOnly(message, ['role', 'content'])) return null
    const { role, content } = message
    if (role !== 'user' && role !== 'assistant') return null
    if (clean.length === 0 && role !== 'user') return null
    const max = role === 'user' ? MAX_USER_CHARS : MAX_ASSISTANT_CHARS
    if (typeof content !== 'string' || content.trim() === '' || content.length > max) return null
    clean.push({ role, content })
  }
  return { version, messages: clean }
}

/** The start of the first message, on one line. Splits no surrogate pair. */
export const titleOf = (messages: Message[]) =>
  Array.from(messages[0].content.replace(/\s+/g, ' ').trim()).slice(0, TITLE_CHARS).join('')
