import {
  useExternalStoreRuntime,
  type AppendMessage,
  type ThreadMessageLike,
} from '@assistant-ui/react'
import { useRef, useState } from 'react'
import { DEMO_REPLY, demoConversations, type DemoConversation, type DemoMessage } from './fixtures'

const convertMessage = (message: DemoMessage): ThreadMessageLike => ({
  id: message.id,
  role: message.role,
  content: [{ type: 'text', text: message.text }],
})

/** In-memory assistant-ui runtime over the fixtures. No network access. */
export function useDemoRuntime() {
  const [conversations, setConversations] = useState<DemoConversation[]>(demoConversations)
  const [activeId, setActiveId] = useState(demoConversations[0].id)
  const nextId = useRef(0)
  const active = conversations.find((c) => c.id === activeId) ?? conversations[0]

  const onNew = async (message: AppendMessage) => {
    const text = message.content.map((part) => (part.type === 'text' ? part.text : '')).join('')
    const id = ++nextId.current
    setConversations((all) =>
      all.map((c) =>
        c.id === active.id
          ? {
              ...c,
              messages: [
                ...c.messages,
                { id: `local-${id}-user`, role: 'user', text },
                { id: `local-${id}-reply`, role: 'assistant', text: DEMO_REPLY },
              ],
            }
          : c,
      ),
    )
  }

  const runtime = useExternalStoreRuntime({
    messages: active.messages,
    convertMessage,
    onNew,
    adapters: {
      threadList: {
        threadId: active.id,
        threads: conversations.map((c) => ({ id: c.id, title: c.title, status: 'regular' })),
        onSwitchToThread: setActiveId,
      },
    },
  })

  return { runtime, activeTitle: active.title }
}
