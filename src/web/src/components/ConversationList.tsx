import { ThreadListItemPrimitive, ThreadListPrimitive } from '@assistant-ui/react'

export function ConversationList({ onSelect }: { onSelect: () => void }) {
  return (
    <ThreadListPrimitive.Root className="conversation-list">
      <ThreadListPrimitive.Items>
        {() => (
          <ThreadListItemPrimitive.Root className="conversation">
            <ThreadListItemPrimitive.Trigger className="conversation-trigger" onClick={onSelect}>
              <ThreadListItemPrimitive.Title />
            </ThreadListItemPrimitive.Trigger>
          </ThreadListItemPrimitive.Root>
        )}
      </ThreadListPrimitive.Items>
    </ThreadListPrimitive.Root>
  )
}
