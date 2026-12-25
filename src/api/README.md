# OpenChat API functions

The Lambda functions behind the REST API (F-16, F-17). Infrastructure: [`infra/dev/api.tf`](../../infra/dev/api.tf); runbook: [`infra/README.md`](../../infra/README.md#base-api-f-16-f-17).

| Route | Authorization | Answer |
| --- | --- | --- |
| `GET /health` | None | `{"status":"ok"}` |
| `GET /me` | Cognito access token | `{"sub":"..."}`, the caller's tenant identifier and nothing else |

## Commands

Node.js 22 LTS. Run from `src/api`: `npm ci`, `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`. The build writes one bundled ES module per function to `dist/`, which OpenTofu zips. There are no runtime dependencies.

## How a request is checked

1. API Gateway's Cognito authorizer checks the token's signature, issuer, and expiry, and, because the method requires the `openid` scope, that it is an access token. Failures are answered with 401 and never reach a function. The authorizer reports some of them, such as a bad signature, as access denied (403 by default), so the API overrides that gateway response to 401.
2. AWS does not document a client ID check for access tokens, so [`claims.ts`](src/claims.ts) requires `client_id` to be this app's client, `token_use` to be `access`, and a `sub`. Otherwise it answers 401.
3. Identity comes only from those claims. Nothing in headers, query, or body names a user.

A locally verified token stays valid until it expires (15 minutes), even if it was revoked at Cognito in the meantime.

Responses carry `Access-Control-Allow-Origin` from the API's stage variable, never from the request. Functions log only a fixed reason when they refuse a caller.

## Adding a route

Add the handler in `src/`, its name in [`build.mjs`](build.mjs), and an entry in `local.api_routes` in `api.tf`. Routes are `GET`; another method or a streaming integration (F-30) also needs that map extended.
