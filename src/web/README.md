# OpenChat web shell

A React, Vite, and TypeScript chat layout built on [assistant-ui](https://github.com/assistant-ui/assistant-ui) primitives (F-11). It runs on local demo data only: there is no backend, sign-in, or model, and nothing is stored. The demo shell is hosted at <https://openchat.jeffcooper.dev>; [`infra/`](../../infra/README.md#static-frontend-f-12) publishes the `npm run build` output.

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

## Layout

- `src/components/`: locally owned UI components over assistant-ui's unstyled primitives.
- `src/demo/`: fixtures and the in-memory assistant-ui runtime. Replace these when a backend exists.

The tests run in jsdom, which has no layout engine. Check narrow-screen layout (360px) and color contrast in a real browser.
