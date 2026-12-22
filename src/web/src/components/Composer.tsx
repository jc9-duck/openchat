import { ComposerPrimitive } from '@assistant-ui/react'

export function Composer() {
  return (
    <ComposerPrimitive.Root className="composer">
      <ComposerPrimitive.Input
        id="composer-input"
        className="composer-input"
        aria-label="Message"
        aria-describedby="composer-hint"
        placeholder="Write a message"
        rows={1}
        maxRows={6}
      />
      <ComposerPrimitive.Send className="button button-primary">Send</ComposerPrimitive.Send>
      <p id="composer-hint" className="composer-hint">
        Enter sends, Shift+Enter adds a line. Demo only: nothing leaves your browser.
      </p>
    </ComposerPrimitive.Root>
  )
}
