# OpenChat web shell

A React, Vite, and TypeScript chat layout built on [assistant-ui](https://github.com/assistant-ui/assistant-ui) primitives (F-11), behind Google sign-in through Cognito (F-15). Chat goes to the [API](../api/README.md#chat), which streams the model's reply. With `VITE_API_URL` set, it also makes one authenticated call to show that the API accepts the session. The site is at <https://openchat.jeffcooper.dev>; [`infra/`](../../infra/README.md#static-frontend-f-12) publishes the `npm run build` output.

## Requirements

Node.js 22 LTS, 22.13 or later. [`.nvmrc`](.nvmrc) selects major version 22 for tools that read it.

## Commands

Run these from `src/web`:

| Command | Purpose |
| --- | --- |
| `npm ci` | Install exactly what `package-lock.json` records |
| `npm run dev` | Local development server |
| `npm run lint` | ESLint |
| `npm run typecheck` | TypeScript, no output |
| `npm test` | Vitest and Testing Library smoke tests |
| `npm run build` | Typecheck and production build into `dist/` |
| `npm run preview` | Serve the production build locally |

## Chat

One chat, held in memory: a reload, **New chat**, or signing out discards it. Each message is sent with as many recent exchanges as fit the API's limits. **Stop** cancels the browser's request and keeps the text that arrived; the model may [keep generating](../api/README.md#chat) on the server.

Replies are shown as plain text, so markup in them is never run. Markdown and code highlighting are not implemented (#31). Errors are shown as fixed messages ([`client.ts`](src/chat/client.ts)), never as server or model text. Without `VITE_API_URL`, sending a message says chat isn't set up.

The model's name is read from [`config/model.json`](../../config/README.md).

## Sign-in settings

Sign-in needs three **public** values, read at build time. They are not secrets, but they identify the account, so they are not committed. Without all three Cognito values the app shows "Sign-in isn't set up" and never shows the shell.

| Variable | OpenTofu output |
| --- | --- |
| `VITE_COGNITO_LOGIN_URL` | `cognito_hosted_ui_url` |
| `VITE_COGNITO_CLIENT_ID` | `cognito_app_client_id` |
| `VITE_COGNITO_ISSUER` | `cognito_issuer_url` |
| `VITE_API_URL` (optional) | `api_url` for the live build, `api_local_url` for local development |

For local development, put them in the ignored `.env.local` (see [`.env.example`](.env.example)), then restart `npm run dev`. The [runbook](../../infra/README.md#test-sign-in-locally) has the command that writes it. `infra/deploy.sh` passes them to the build itself. Never put a secret in a `VITE_` variable: it ends up in the public bundle.

Use `http://localhost:5173`. The app client has no `127.0.0.1` URL, and the dev and preview servers refuse to move to another port.

## Authentication

Authorization code flow with PKCE (S256), `state` and `nonce`, for a public client with no secret. [`oauth4webapi`](https://github.com/panva/oauth4webapi) does the protocol checks; [`src/auth/`](src/auth) does the rest. The app has one page, so "protected routes" means that no path renders the shell without a session, and signed-out visitors are always sent to `/`. The browser code is public: hiding the shell is not access control. The API (#16, #17) validates every token itself.

### Where tokens are stored

| Value | Where | Lifetime |
| --- | --- | --- |
| Access and ID tokens | Memory only. The ID token is read for the email shown in the header and then dropped | 15 minutes |
| Refresh token | `sessionStorage` (this tab) | Up to 7 days from sign-in |
| `state`, `nonce`, PKCE verifier | `sessionStorage`, removed when the callback is read | One sign-in |

Nothing goes into `localStorage` or into a cookie set by the app, and tokens are never logged. Cognito keeps its own login cookie on its domain for one hour.

### Session restore and refresh

- A reload restores the session by exchanging the refresh token. A new tab, or a reopened browser, shows the sign-in page.
- The app refreshes about a minute before the access token expires, and checks again when a sleeping tab becomes visible.
- Refresh tokens rotate: each use returns a new one, which replaces the old. Rotation does not extend the 7 days.
- If Cognito rejects the refresh token, the session ends and the page says so. On a network error the token is kept: the app retries while the access token is still valid, and otherwise asks you to reload.

### Sign-out

Sign out removes the local tokens, revokes the refresh token, then visits Cognito's `/logout` to clear its cookie. Other open tabs of the app are told to sign out too, and each revokes its own token. Sign-out does not sign you out of Google.

### The XSS trade-off

Script that runs on this origin can read the refresh token from `sessionStorage`, or use the session while the page is open. There is no server to hold tokens in an `HttpOnly` cookie, so the app limits the risk instead of removing it:

- A Content Security Policy (set by CloudFront, see [`security-headers.js`](../../infra/dev/functions/security-headers.js)) allows only this site's scripts and styles, and connections only to this site, the Cognito login domain, and the live API. It applies to the deployed site, not to `npm run dev` or `npm run preview`. Do not add `'unsafe-inline'`, `'unsafe-eval'`, or third-party sources without review.
- `sessionStorage` ends with the tab, so a token is not left on disk for later visits the way `localStorage` would leave it.
- Short access tokens, rotation, and revocation limit how long a stolen token is useful. A stolen refresh token can still be used until it is rotated, revoked, or expires.

A compromised dependency would run as the site's own script, which the policy cannot stop.

### Other limits

- Duplicating a tab copies the refresh token. After one copy rotates it, the other is signed out at its next refresh.
- If revocation fails (for example offline), the browser is still signed out, but that token stays valid at Cognito until it expires.
- A closed tab that the browser later reopens can bring its `sessionStorage` back.

## Layout

- `src/auth/`: sign-in, session, and the sign-in page, with their tests.
- `src/api/`: the authenticated call to the API and its status line.
- `src/components/`: locally owned UI components over assistant-ui's unstyled primitives.
- `src/chat/`: the streaming client, the choice of turns to resend, and the in-memory assistant-ui runtime.

The tests run in jsdom, which has no layout engine. Check narrow-screen layout (360px) and color contrast in a real browser.
