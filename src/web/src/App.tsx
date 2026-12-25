import { AssistantRuntimeProvider } from '@assistant-ui/react'
import { ApiStatus } from './api/ApiStatus'
import type { Account } from './auth/AuthGate'
import { useChatRuntime } from './chat/useChatRuntime'
import { ModelDisplay } from './components/ModelDisplay'
import { Thread } from './components/Thread'

export function App({ account, apiUrl }: { account: Account; apiUrl?: string | null }) {
  const { runtime, newChat } = useChatRuntime(apiUrl, account.getAccessToken)

  return (
    <AssistantRuntimeProvider runtime={runtime}>
      <a className="skip-link" href="#composer-input">
        Skip to message input
      </a>
      <div className="app">
        <header className="header">
          <h1 className="brand">OpenChat</h1>
          <button type="button" className="button" onClick={newChat}>
            New chat
          </button>
          <div className="account">
            <span className="account-label">{account.label}</span>
            <button type="button" className="button" onClick={account.onSignOut}>
              Sign out
            </button>
          </div>
        </header>
        <main className="main">
          <div className="main-header">
            <ModelDisplay />
            {apiUrl && <ApiStatus apiUrl={apiUrl} getAccessToken={account.getAccessToken} />}
          </div>
          <Thread />
        </main>
      </div>
    </AssistantRuntimeProvider>
  )
}
