import { useEffect, useSyncExternalStore, type ReactNode } from 'react'
import type { AuthSession, AuthState, Notice } from './session'

export interface Account {
  label: string
  onSignOut: () => void
  /** The current access token, for calls to the API only. */
  getAccessToken: () => string | undefined
}

const NOTICES: Record<Notice, string> = {
  'not-allowed': 'This account isn’t allowed to use OpenChat. You can try another Google account.',
  failed: 'Sign-in didn’t complete. Please try again.',
  expired: 'Your session has ended. Sign in again.',
  unavailable: 'We couldn’t reach the sign-in service. Check your connection, then reload the page.',
}

/** Renders its children only while there is a session. */
export function AuthGate({
  session,
  children,
}: {
  session: AuthSession | null
  children: (account: Account) => ReactNode
}) {
  if (!session) {
    return (
      <SignInPage>
        <p role="alert">Sign-in isn’t set up for this copy of OpenChat.</p>
      </SignInPage>
    )
  }
  return <SessionGate session={session}>{children}</SessionGate>
}

function SessionGate({ session, children }: { session: AuthSession; children: (account: Account) => ReactNode }) {
  const state: AuthState = useSyncExternalStore(session.subscribe, session.getState)

  useEffect(() => {
    void session.start()
  }, [session])

  if (state.status === 'signed-in') {
    return children({
      label: state.user.label,
      onSignOut: () => void session.signOut(),
      getAccessToken: session.getAccessToken,
    })
  }

  if (state.status === 'loading') {
    return (
      <SignInPage>
        <p role="status">Checking your session…</p>
      </SignInPage>
    )
  }

  return (
    <SignInPage>
      {state.notice && (
        <p className="notice" role="alert">
          {NOTICES[state.notice]}
        </p>
      )}
      <p>Access is limited to approved demo accounts.</p>
      <button type="button" className="button button-primary" onClick={() => void session.signIn()}>
        Sign in with Google
      </button>
    </SignInPage>
  )
}

function SignInPage({ children }: { children: ReactNode }) {
  return (
    <main className="sign-in">
      <h1 className="brand">OpenChat</h1>
      {children}
    </main>
  )
}
