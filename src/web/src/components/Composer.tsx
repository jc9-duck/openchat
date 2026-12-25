import { AuiIf, ComposerPrimitive } from '@assistant-ui/react'
import { MAX_USER_CHARS } from '../chat/history'

export function Composer() {
  return (
    <ComposerPrimitive.Root className="composer">
      <ComposerPrimitive.Input
        id="composer-input"
        className="composer-input"
        aria-label="Message"
        aria-describedby="composer-hint"
        placeholder="Write a message"
        maxLength={MAX_USER_CHARS}
        rows={1}
        maxRows={6}
      />
      <AuiIf condition={(state) => !state.thread.isRunning}>
        <ComposerPrimitive.Send className="button button-primary">Send</ComposerPrimitive.Send>
      </AuiIf>
      <AuiIf condition={(state) => state.thread.isRunning}>
        <ComposerPrimitive.Cancel className="button">Stop</ComposerPrimitive.Cancel>
      </AuiIf>
      <p id="composer-hint" className="composer-hint">
        Enter sends, Shift+Enter adds a line, up to 4,000 characters. Chats are not saved.
      </p>
    </ComposerPrimitive.Root>
  )
}
