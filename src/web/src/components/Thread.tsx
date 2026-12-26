import { MessagePrimitive, ThreadPrimitive } from '@assistant-ui/react'
import { Composer } from './Composer'

export function Thread() {
  return (
    <ThreadPrimitive.Root className="thread">
      {/* Focusable so keyboard users can scroll the message history. */}
      <ThreadPrimitive.Viewport
        className="viewport"
        role="log"
        aria-label="Messages"
        tabIndex={0}
      >
        <ThreadPrimitive.Messages>
          {({ message }) => {
            const { notice, waiting } = message.metadata.custom as { notice?: string; waiting?: boolean }
            return (
              <MessagePrimitive.Root className={`message message-${message.role}`}>
                <h2 className="message-author">{message.role === 'user' ? 'You' : 'Assistant'}</h2>
                {/* Parts are rendered as text, never as HTML. */}
                <div className="message-text">
                  <MessagePrimitive.Parts />
                </div>
                {waiting && <p className="message-status">Waiting for the model…</p>}
                {notice && (
                  <p className="message-status" role="alert">
                    {notice}
                  </p>
                )}
              </MessagePrimitive.Root>
            )
          }}
        </ThreadPrimitive.Messages>
      </ThreadPrimitive.Viewport>
      <Composer />
    </ThreadPrimitive.Root>
  )
}
