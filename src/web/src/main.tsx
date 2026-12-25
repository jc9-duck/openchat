import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { readApiUrl } from './api/config'
import { App } from './App'
import { AuthGate } from './auth/AuthGate'
import { readAuthConfig } from './auth/config'
import { createAuthSession } from './auth/session'
import './styles.css'

const config = readAuthConfig(import.meta.env)
const apiUrl = readApiUrl(import.meta.env)
// Created once, outside React, so the callback code is exchanged only once.
const session = config && createAuthSession(config)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <AuthGate session={session}>{(account) => <App account={account} apiUrl={apiUrl} />}</AuthGate>
  </StrictMode>,
)
