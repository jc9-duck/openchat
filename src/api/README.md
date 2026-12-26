# OpenChat API functions

The Lambda functions behind the REST API (F-16, F-17, F-29). Infrastructure: [`infra/dev/api.tf`](../../infra/dev/api.tf) and [`chat.tf`](../../infra/dev/chat.tf); runbook: [`infra/README.md`](../../infra/README.md#base-api-f-16-f-17).

| Route | Authorization | Answer |
| --- | --- | --- |
| `GET /health` | None | `{"status":"ok"}` |
| `GET /me` | Cognito access token | `{"sub":"..."}`, the caller's tenant identifier and nothing else |
| `POST /chat` | Cognito access token | The model's reply, streamed (see [Chat](#chat)) |
| `GET /conversations` | Access and ID token | The caller's saved conversations (see [Saved conversations](#saved-conversations)) |
| `GET`, `PUT`, `DELETE /conversations/{id}` | Access and ID token | Read, save, or delete one |

## Commands

Node.js 22 LTS. Run from `src/api`: `npm ci`, `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`. The build writes one bundled ES module per function to `dist/`, which OpenTofu zips. The chat and conversations functions bundle the AWS SDK clients they use; the others have no dependencies.

## How a request is checked

1. API Gateway's Cognito authorizer checks the token's signature, issuer, and expiry, and, because the method requires the `openid` scope, that it is an access token. Failures are answered with 401 and never reach a function. The authorizer reports some of them, such as a bad signature, as access denied (403 by default), so the API overrides that gateway response to 401.
2. AWS does not document a client ID check for access tokens, so [`claims.ts`](src/claims.ts) requires `client_id` to be this app's client, `token_use` to be `access`, and a `sub`. Otherwise it answers 401.
3. Identity comes only from those claims. Nothing in headers, query, or body names a user.

A locally verified token stays valid until it expires (15 minutes), even if it was revoked at Cognito in the meantime.

Responses carry `Access-Control-Allow-Origin` from the API's stage variable, never from the request. Functions log only fixed codes: never a prompt, a reply, a token, a claim, or an error message from AWS.

## Chat

Request body, and nothing else is accepted (no model, system prompt, or token limit):

```json
{ "messages": [{ "role": "user", "content": "Hello" }] }
```

Turns start and end with the user and alternate. At most 20 messages, 4,000 characters for a user message, 8,000 for an assistant one, and 32 KB in all. Nothing is stored: the browser resends recent turns, so a user could alter earlier "assistant" text. That affects only their own chat.

Success is status 200 with `application/x-ndjson`, one JSON object per line:

| Line | Meaning |
| --- | --- |
| `{"type":"delta","text":"..."}` | The next piece of the reply |
| `{"type":"done","stopReason":"..."}` | The reply finished |
| `{"type":"error","code":"..."}` | It failed partway; the status is already 200 |

A stream with neither `done` nor `error` is broken. A failure before the reply starts is an error status with `{"code":"..."}`:

| Status | Codes |
| --- | --- |
| 400 | `invalid_request` |
| 401 | `unauthorized` (API Gateway's own 401 and 429 carry `message`, not `code`) |
| 429 | `day_limit`, `month_limit`, `throttled` |
| 500, 502 | `failed`, `access_denied`, `broken` |
| 503, 504 | `disabled`, `unavailable`, `timeout` |

Order of work: check the caller, then whether chat is on, then the body; count the chat in DynamoDB ([`usage.ts`](src/chat/usage.ts)); then call Bedrock `ConverseStream` ([`model.ts`](src/chat/model.ts)). If the count cannot be written, the model is not called. Reasoning output is discarded.

**Stop does not stop the model.** Lambda does not interrupt a streaming function when the client disconnects, so generation can continue, and be billed, up to the output limit. A stopped chat also counts toward the cap.

## Saved conversations

Infrastructure: [`conversations.tf`](../../infra/dev/conversations.tf). Design: [ADR 0001](../../docs/adr/0001-zero-data-retention.md). Nothing calls these routes yet; the UI is a later pass.

Send the access token in `Authorization` and the ID token in `X-Id-Token`. The function trades the ID token for credentials limited to that user; its own role can reach no data.

`{id}` is a lowercase UUID that the caller chooses. `PUT` takes only this, with `version` 0 to create and otherwise the version last seen:

```json
{ "version": 0, "messages": [{ "role": "user", "content": "Hello" }] }
```

The first message is the user's. At most 4,000 characters for a user message and 20,000 for an assistant one.

| Success (200) | Body |
| --- | --- |
| List | `{"conversations":[{"id","title","version","state","createdAt","updatedAt"}]}`, newest first. `title` is null if it cannot be decrypted |
| Read | The same fields plus `messages`, in the order saved |
| Save | The same fields without `messages` |
| Delete | `{"id","deleted":true}`, also when there was nothing to delete |

`state` is `saved`, `incomplete` (a first save did not finish: retry with `version` 0, or delete), or `deleting` (delete again).

| Status | `code` |
| --- | --- |
| 400 | `invalid_request` |
| 401 | `unauthorized` |
| 403 | `saving_unavailable` (no key is mapped to this user) |
| 404 | `not_found` |
| 409 | `version_conflict`, `limit_reached`, `delete_incomplete` |
| 500, 502, 503 | `failed`, `integrity_failed`, `delete_incomplete`, `unavailable` |

| Limit (OpenTofu variable) | Default |
| --- | --- |
| `conversation_max_count`, per user | 100 |
| `conversation_max_messages` | 200 |
| `conversation_max_bytes`, per request | 262,144 |
| `conversation_max_versions`, saves of one conversation | 200 |

**Order of a save:** record a new conversation first, so no content is ever unlisted; write the object; then point the entry at that version, only if the entry is unchanged. **Order of a delete:** mark the entry, remove every version, then remove the entry.

## Adding a route

Add the handler in `src/`, its name in [`build.mjs`](build.mjs), and an entry in `local.api_routes` in `api.tf`, which sets the method, authorization, streaming, size, and timeout.
