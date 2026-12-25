import { useExternalStoreRuntime, type AppendMessage, type ThreadMessageLike } from '@assistant-ui/react'
import { useEffect, useRef, useState } from 'react'
import { NOTICES, streamReply } from './client'
import { recentTurns, type ChatMessage } from './history'

const convertMessage = (message: ChatMessage): ThreadMessageLike => ({
  id: message.id,
  role: message.role,
  content: [{ type: 'text', text: message.text }],
  ...(message.role === 'assistant' && {
    status: message.pending ? { type: 'running' } : { type: 'complete', reason: 'stop' },
    metadata: { custom: { notice: message.notice, waiting: message.pending && message.text === '' } },
  }),
})

/** One chat, held in memory only: it is gone after a reload or "New chat". */
export function useChatRuntime(apiUrl: string | null | undefined, getAccessToken: () => string | undefined) {
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [isRunning, setRunning] = useState(false)
  const request = useRef<AbortController | null>(null)
  const nextId = useRef(0)

  // Signing out removes the chat, so end any request with it.
  useEffect(() => () => request.current?.abort(), [])

  const update = (id: string, change: (message: ChatMessage) => ChatMessage) =>
    setMessages((all) => all.map((message) => (message.id === id ? change(message) : message)))

  const onNew = async (message: AppendMessage) => {
    const text = message.content.map((part) => (part.type === 'text' ? part.text : '')).join('')
    const id = ++nextId.current
    const replyId = `message-${id}-reply`
    const turns = recentTurns(messages, text)
    setMessages((all) => [
      ...all,
      { id: `message-${id}-user`, role: 'user', text },
      { id: replyId, role: 'assistant', text: '', pending: true },
    ])

    const controller = new AbortController()
    request.current = controller
    setRunning(true)
    const notice = apiUrl
      ? await streamReply({
          apiUrl,
          token: getAccessToken(),
          turns,
          signal: controller.signal,
          onText: (piece) => update(replyId, (reply) => ({ ...reply, text: reply.text + piece })),
        })
      : 'not_configured'
    update(replyId, (reply) => ({ ...reply, pending: false, notice: notice ? NOTICES[notice] : undefined }))
    // A newer request may have started while this one was ending.
    if (request.current === controller) setRunning(false)
  }

  const runtime = useExternalStoreRuntime({
    messages,
    convertMessage,
    isRunning,
    onNew,
    onCancel: async () => request.current?.abort(),
  })

  const newChat = () => {
    request.current?.abort()
    request.current = null
    setRunning(false)
    setMessages([])
  }

  return { runtime, newChat }
}
