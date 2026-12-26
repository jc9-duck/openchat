/**
 * What to send with a new message. Nothing is stored on the server, so the
 * browser resends recent turns. These limits mirror the server's
 * (src/api/src/chat/limits.ts), which enforces them.
 */
export const MAX_USER_CHARS = 4_000
const MAX_ASSISTANT_CHARS = 8_000
const MAX_MESSAGES = 20
const MAX_BODY_BYTES = 32 * 1024

export interface ChatMessage {
  id: string
  role: 'user' | 'assistant'
  text: string
  /** Still waiting for, or receiving, this reply. */
  pending?: boolean
  /** A fixed message about how the reply ended. Never server or model text. */
  notice?: string
}

export interface Turn {
  role: 'user' | 'assistant'
  content: string
}

/**
 * Earlier exchanges that got at least some reply, then the new message. The
 * oldest exchanges are left out to stay inside the limits.
 */
export function recentTurns(messages: ChatMessage[], text: string): Turn[] {
  const turns: Turn[] = []
  for (let i = 0; i + 1 < messages.length; i += 2) {
    const [asked, answered] = [messages[i], messages[i + 1]]
    if (answered.text.trim() === '') continue
    turns.push(
      { role: 'user', content: asked.text.slice(0, MAX_USER_CHARS) },
      { role: 'assistant', content: answered.text.slice(0, MAX_ASSISTANT_CHARS) },
    )
  }
  turns.push({ role: 'user', content: text })

  const tooBig = () =>
    turns.length > MAX_MESSAGES || new TextEncoder().encode(JSON.stringify({ messages: turns })).length > MAX_BODY_BYTES
  while (turns.length > 1 && tooBig()) turns.splice(0, 2)
  return turns
}
