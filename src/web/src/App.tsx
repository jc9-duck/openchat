import { AssistantRuntimeProvider } from '@assistant-ui/react'
import { useRef, useState } from 'react'
import { ApiStatus } from './api/ApiStatus'
import type { Account } from './auth/AuthGate'
import { ConversationList } from './components/ConversationList'
import { ModelDisplay } from './components/ModelDisplay'
import { Thread } from './components/Thread'
import { useDemoRuntime } from './demo/useDemoRuntime'

export function App({ account, apiUrl }: { account: Account; apiUrl?: string | null }) {
  const { runtime, activeTitle } = useDemoRuntime()
  // Only affects narrow screens; the list is always visible on wide ones.
  const [listOpen, setListOpen] = useState(false)
  const toggle = useRef<HTMLButtonElement>(null)

  const closeList = () => {
    if (!listOpen) return
    setListOpen(false)
    // The list is about to be hidden, so keep focus on something visible.
    toggle.current?.focus()
  }

  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <a className="skip-link" href="#composer-input">
        Skip to message input
      </a>
      <div className="app">
        <header className="header">
          <h1 className="brand">OpenChat</h1>
          <p className="demo-badge">Demo data, no backend</p>
          <div className="account">
            <span className="account-label">{account.label}</span>
            <button type="button" className="button" onClick={account.onSignOut}>
              Sign out
            </button>
          </div>
          <button
            ref={toggle}
            type="button"
            className="button list-toggle"
            aria-expanded={listOpen}
            aria-controls="conversations"
            onClick={() => setListOpen((open) => !open)}
          >
            Conversations
          </button>
        </header>
        <nav
          id="conversations"
          className="sidebar"
          data-open={listOpen}
          aria-label="Conversations"
          onKeyDown={(event) => {
            if (event.key === 'Escape') closeList()
          }}
        >
          <ConversationList onSelect={closeList} />
        </nav>
        <main className="main">
          <div className="main-header">
            <h2 className="title">{activeTitle}</h2>
            <ModelDisplay />
            {apiUrl && <ApiStatus apiUrl={apiUrl} getAccessToken={account.getAccessToken} />}
          </div>
          <Thread />
        </main>
      </div>
    </AssistantRuntimeProvider>
  )
}
