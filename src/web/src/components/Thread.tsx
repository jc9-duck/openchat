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
          {({ message }) => (
            <MessagePrimitive.Root className={`message message-${message.role}`}>
              <h3 className="message-author">
                {message.role === 'user' ? 'You' : 'Assistant (demo)'}
              </h3>
              <div className="message-text">
                <MessagePrimitive.Parts />
              </div>
            </MessagePrimitive.Root>
          )}
        </ThreadPrimitive.Messages>
      </ThreadPrimitive.Viewport>
      <Composer />
    </ThreadPrimitive.Root>
  )
}
