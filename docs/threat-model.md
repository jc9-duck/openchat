# Threat model

What could go wrong with ConceptChat, what stops it, and what does not (#37).

Written on 2026-12-28 and reviewed again on 2026-12-29, from the code and OpenTofu on `main` at commit `793e295`, not from the plan. The rows on links after a tool call were updated with the #197 fix, the rows on private vulnerability reporting with #212, web search was added with #46 (code at `005e2ec`), and the check of result sites with #245. It is a proof of concept's own review, not an independent audit (#168). The IAM review is [separate](security-review.md) (#38). Apart from those readings, nothing was run against AWS to write it: "live" results below come from the repository's records. The usage record rows were added with #254. On 2026-12-31 the rows affected by #221, #222, #223, #226, #229, #231 and #262 were checked against `main` at `ac56ff4`; the other rows were not re-read. Later that day the rows for #180, #177, #228, #269 and #272 were compared with the changes up to `0faac88`. The TLS and projects rows were updated at version 0.54.4. The invocation logging and retention rows were updated on 2026-12-31 for #176, with the account readings made that day. At version 0.54.10 the deployment status was updated; the custom instructions, project and side menu text changed with #298, #297 and #302. No other rows were re-read for it.

The repository is public, so this page leaves out detail that would help someone attack a running copy. Report vulnerabilities as [SECURITY.md](../SECURITY.md) says.

## How to read the tables

| Tested | Meaning |
| --- | --- |
| **Live** | Tried against the deployed app, or read from the deployed account, and recorded. The date is given where the code has changed since |
| **Code** | An automated test covers it. It has not been tried live |
| **No** | Neither. The control is read from code or configuration only |

A test with simulated AWS shows what the code asks for, not what AWS enforces. The checks on the OpenTofu files (`conversations.test.ts`, "infrastructure") only match text.

Deployed is not the same as tested. The [README](../README.md#current-status) records tools, memory and web search as deployed, and version 0.59.1 was deployed on 2027-01-01. That includes editing a message (#60), titles (#56), export (#62), search and archive (#61), invited-user setup (#234, nobody invited), custom instructions (#285), projects (#284), the main page (#283), the TLS 1.2 minimum (#218), the spending budgets (#228), the deployment notice (#269), the delete cleanup (#180), the usage records, the check of result sites, the profile picture (#202) the note that chat cannot save a memory (#206), refusing a blocked site (#262), About you and reply styles (#298), moving a chat between projects (#297), the side menu (#302), and the preflight caching and limits (#294). Since 2027-01-02 the owner's copy has run in a new AWS account (version 0.61.2 that day), where only sign-in and chat are recorded as tried; the live results in this paragraph are from the old account's copy. Unticked items in #145, #178, #196, #209 and #244 are not counted as live. For web search, what is live is the owner's scripted search through the Gateway and one search from the app (weather prompt), both on 2026-12-30, and, on 2026-12-31, one refused request and sources shown as passed. Also on 2026-12-31 the owner reported that a deployment email arrived, and the TLS minimum was checked (#218). Custom instructions (with About you and reply styles), projects, moving a chat, the side menu, editing, titles, export, and search and archive have no recorded live test. The other controls in the tables stay marked **Code**.

## Highest risks

The gaps with the worst outcome if they go wrong, and where each is tracked. The order is a judgement, not a score.

| Gap | Issues |
| --- | --- |
| Isolation between two real users has never been tried, for saved conversations, memories or tools | #145, #196, #209 |
| Script running in the page (injected, or from a bad dependency) could act as the user: read saved data, add memories that steer later chats, and approve tool calls | #6, #178 |
| A compromised chat function could reach the saved data of a user who uses memory | #210, #6 |
| A compromised dependency could change the app that gets deployed; during a deploy it has no sandbox off macOS, and the owner's `npm run` scripts still run dependencies with AWS rights | #6 |
| An unreviewed change can reach `main`, and an agent's limits are partly only instructions. With the deploy pipeline on, a merge reaches a plan job with read access, and an approval deploys it | #7, #4 |
| The shared cap counts chats, not money, and one user can use all of it (each account's money is limited by its budget, #228, unless exempt); the worst month is over the budget (up to about USD 55 with the 16 models found on 2026-12-28); the cap has not been tried live | #160, #36, #178 |
| Web search's controls have mostly not been tried live; queries leave outside Zero Data Retention, web pages can mislead the model, and anyone in the account allowed to call the Gateway can search outside the caps. A clickable source is only "not known bad" | #244 |
| Text from a tool can mislead the model; most tool controls have not been tried live | #197, #196 |
| Memory's tamper and delete controls have not been tried live | #209 |
| Zero Data Retention depends on account settings: invocation logging is checked only at a deploy, and the retention mode is set by hand, not by the project | #176 |

## What is protected

- What people type and what models answer.
- Saved conversations and memories.
- Sessions: access, ID and refresh tokens, and the temporary AWS credentials they unlock.
- Money: every model call is billed.
- What a tool call or web search sends out, and the two signing keys for tool approvals and memories.
- The AWS account, the OpenTofu state (it holds the Google client secret, the allowed addresses and the signing keys), and the code that gets deployed.

## Who is trusted, and where the lines are

| Party | Trusted for | Not trusted for |
| --- | --- | --- |
| A stranger on the internet | Nothing | Everything |
| An approved user (at most 10 people) | Their own chats, saved data and tool approvals, within the caps | Another user's data; unlimited spending |
| Model output, tool results, web search results, and anything pasted into a chat | Nothing | Running code, loading content, choosing actions on their own |
| The browser | Holding its own user's tokens | Naming a user, key, model setting or limit |
| The Lambda functions | Seeing plaintext while handling a request | Reaching saved data without the user's own token |
| The AWS account owner | Everything, in the end: they can change policies and code | |
| A tool server (another organization's, or the deployer's own) | Answering the calls a user approves | Seeing anything else; adding tools; keeping nothing (its own rules apply) |
| AWS, Google, npm and GitHub | Doing what they document | Not checked here |

Lines a request crosses:

- Internet to CloudFront (the site), browser to Cognito and Google (sign-in), browser to API Gateway (the API).
- Browser to `lh3.googleusercontent.com`, for the profile picture.
- Lambda to Bedrock, DynamoDB, S3, KMS and STS.
- With tools on: the chat function to AgentCore Gateway, and the Gateway to a tool server **outside the AWS account**.
- With web search on: the chat function to the same Gateway, and the Gateway to AWS's web search service, **outside this account**. The results are pages written by anyone.
- With web search on: the chat function to Cloudflare's filtering DNS and to domain registries (RDAP), **outside AWS**, with the host names from the user's latest message (#262) and from search results.
- The owner's computer to AWS (deployment), and to a server's address when adding it (`npm run tools:add`).

## Sign-in and the allowlist

| Threat | What stops it today | What does not | Tested |
| --- | --- | --- | --- |
| Any Google user signs in | The pre-sign-up function denies unless the sign-up is from Google with a verified, listed address; a missing list or a failed function denies (`infra/dev/functions/pre-sign-up.mjs`, `tests/infra/pre-sign-up.test.mjs`) | It runs only when a user is created. Removing an address does not remove an existing user ([Removing access](../infra/README.md#removing-access)) | **Live** for one allowed and one unlisted account. Unverified email and removal: Code or No |
| Password sign-up or guessing | No local passwords: the app client offers only Google, and the SignUp API is off (`cognito.tf`) | Cognito cannot block federated sign-up by itself, so the function above is the control | **No** for the settings |
| A stolen authorization code or forged callback | PKCE (S256), `state` and `nonce`; exact callback addresses (`session.ts`, `auth.test.tsx`) | Cognito accepts PKCE but does not require it. `localhost` callbacks stay registered on the live app client for development | **Live** sign-in; the refusals are Code |
| An approved user's Google account is taken over | Google's own protection | The app adds no second factor and no sign-in alert | **No** |
| A removed or signed-out user keeps working | 15-minute access and ID tokens, rotating 7-day refresh token, revocation at sign-out (`cognito.tf`, `session.ts`) | An issued token stays valid until it expires, up to 15 minutes | Sign-out **Live**; refresh, ended session and two tabs are Code (#178) |

## The APIs

| Threat | What stops it today | What does not | Tested |
| --- | --- | --- | --- |
| Calling without a valid token | Cognito authorizer on every route but `/health` and preflight (`api.tf`, `conversations.tf`) | `/health` and preflight are open by design | **Live** on 2026-12-25 (missing, malformed, expired, bad signature); not recorded for `/memories`, added since |
| Using the wrong kind of token, or another app's | The route requires a scope, and the code requires an access token for this client (`claims.ts`, `handlers.test.ts`) | | ID token **Live**; another client is Code only |
| Naming another user in a request | Identity comes only from verified claims; unexpected fields are refused (`claims.ts`, `limits.ts`) | | **Code** |
| Another website calling the API in a user's browser | Each API allows one origin; tokens are sent as headers, not cookies (`http.ts`, `api.tf`) | CORS does not limit non-browser clients; tokens do | Foreign origin **Live** on 2026-12-25; `X-Id-Token` on `/chat` is newer |
| A connection with an old TLS version | The APIs require TLS 1.2 or later (`api.tf`, #218) | | **Live** on 2026-12-31: TLS 1.2 works, TLS 1.1 is refused |
| Leaking detail in errors or logs | Fixed codes only; access logs hold no headers, bodies or addresses (`handle.ts`, `api.tf`, `chat.test.ts`) | | Access log **Live**; function logs are Code |
| Flooding the API | Per-method throttles (`api.tf`); chat's burst is 8 (live) and 6 (local) with tools or web search on; preflights on the live API have their own limit, 10 a second (burst 20) for each path (#294) | They are shared by everyone, so heavy traffic can affect real use, and they are [not a spending cap](cost.md#budgets-are-not-a-spending-cap). No WAF on the API (#36, #160) | **No** |

## Chat and its caps (denial of wallet)

| Threat | What stops it today | What does not | Tested |
| --- | --- | --- | --- |
| One account spends without limit | A one-time budget per account, in money, taken in one conditional write before any model or search call; chat is refused if it cannot be read or written; the user ID comes only from the token (`budget.ts`, `budget.test.ts`) | Exempt accounts have no limit. It is an estimate from list prices and leaves out saving, memory, keys and other AWS costs. A new Cognito user (deleted and signed up again) gets a new budget. The chat role can update any user's item, so a compromised function could restore a budget | **Code**; deployed on 2026-12-31, not tried live |
| Title requests used to spend or to inject (#56) | The same budget, cap, record and time limit as a reply; the server picks the model, and cuts the input; the answer is one line of at most 60 characters, shown as text | The exchange is what the browser says, and the model can be told what to write, which affects only that user's own title | **Code** |
| Endless chats | A shared daily and monthly count, taken before the model is called; if counting fails, nothing is called (`usage.ts`, `chat.test.ts`) | One user can use everyone's allowance, within their budget (#160). It counts chats, not money | **Code**; not live (#178) |
| One very expensive chat | 32 KB request (64 KB when continuing a tool reply), 20 messages, output limit set by the server, a price ceiling on offered models that counts memory at its defaults and tool results, 180-second timeout (`limits.ts`, `discovery.ts`, `api.tf`) | The price ceiling does not count memory settings above the defaults, a deployer's own tool definitions, or tokens a model adds itself. A stopped or abandoned reply still counts and may still be billed: [Lambda does not stop a streamed function when the client disconnects](https://docs.aws.amazon.com/lambda/latest/dg/configuration-response-streaming.html) | Limits **Code** |
| Choosing a model or setting the owner did not offer | Only a model and level from the last check; anything else is refused before counting (`handle.ts`, `discovery.test.ts`) | IAM is broader than the offered list: it allows each approved family, less the excluded name parts. It cannot express price (accepted, #179) | **Code** |
| Spending outside the cap | Otherwise only the model check (daily, on the deploy that creates it, or with `--check-models`) and the owner's probe scripts call models (`model-check.tf`, `deploy.sh`, AGENTS.md) | Their cost is not counted, tool tests included. Probes run with the owner's own rights | **No** |
| Models in another account (#334, temporary, off by default) | The role there only streams from the approved families, and trusts only the chat and model check roles; the app asks for it before anything is taken or counted (`model-account.ts`, `infra/model-account`) | The app account's budget does not see that spend. Invocation logging or retention turned on there records prompts, and `deploy.sh` cannot check it | **Code**; not tried live |
| Nobody notices | Alarms on errors, throttles and chat volume; one account budget with email alerts | Alarms reach nobody until someone subscribes. Budgets only warn | Alarm delivery **No** (#178). A deployment notice through the same topic arrived on 2026-12-31 |

A rough ceiling from [cost.md](cost.md#worst-month-at-the-cap), for 2,000 chats that are each the largest: with the 16 models found on 2026-12-28 about **USD 21** a month for the conversation alone, **USD 33** with memory, **USD 43** with tools, and **USD 55** with tools and memory, against a USD 20 account budget that only warns. Any model the price limit would admit stays within about USD 61. Higher memory settings and your own tool servers are not counted, by the limit or by these figures. These are calculations from list prices, not measurements. They rely on the price list being matched correctly, and on a byte of input being at most one token.

## Saved conversations and per-user keys

| Threat | What stops it today | What does not | Tested |
| --- | --- | --- | --- |
| One user reads or changes another's data | Data is reachable only through a role unlocked by the caller's own ID token; its policy and each key policy test the token's `sub` (`conversations.tf`, `conversations.test.ts`) | **Two real users have never been tried** (#145) | **Live** on 2026-12-27 with one user and a made-up second ID |
| One invited user gets another's key (#234) | The trigger tags only a verified Google address that matches one slot, never a mapped `sub`; a slot keeps its first address (`pre-token.mjs`, `conversations.tf`, `pre-token.test.mjs`) | For an unpinned invited user the key policy tests a tag our function sets, not their `sub`. A faulty or altered function could give them another's key, though not their data | Tag check **Live** in a test pool only (2027-01-01); the rest **Code** |
| A forged or swapped token | STS verifies the ID token, and its `sub` must match the access token's (`conversations/handle.ts`, `session.ts`) | | **Live** on 2026-12-27; the code has moved to `session.ts` since |
| A bug in our function reaches data | Its own role cannot read or write saved data | While serving a request it holds the user's token and plaintext. The chat function now does too, for memory ([below](#memory)) | Role **No**; refusals **Live** |
| An administrator reads saved data | Key policies give the account administration but not use; bucket and table refuse writes from anyone but a user session | The administrator can change those policies, the trust policy, or the code, and can delete or disable a key, which destroys access to the data. CloudTrail records changes; nothing alerts on them | Refusals **Live** |
| A stored copy is swapped or rolled back | A hash and version are sealed with the user's key; object versions are locked (`store.ts`) | Someone who can change the table policy could restore an older entry unnoticed | **Code** |
| "Delete" leaves a copy | Every version is removed and re-listed, and the entry is cut to a marker with the ID; no point-in-time recovery. Loading the saved list removes versions stored under a deleted ID (`store.ts`, `conversations.test.ts`) | A save racing a delete can leave an encrypted version until the user next loads the list ([ADR 0001](adr/0001-zero-data-retention.md#consequences)) | Delete **Live**; partial failures and the sweep **Code** (#180) |
| A deleted conversation is saved again by another device or a late save | The marker: its ID is refused from then on (`store.ts`, `conversations.test.ts`) | Conversations deleted before the marker existed have none | **Code** (#214) |
| Deleted or lost by mistake | `prevent_destroy` on keys, bucket and pool; table deletion protection | There is no backup. A lost key makes its data unreadable | **No** |
| An approved user skips the app's limits | Accepted in [ADR 0001](adr/0001-zero-data-retention.md): their own ID token gets credentials for their own data only | Through those credentials the app's size and count limits do not apply, so they can run up storage charges | Own-data limits **Live** |
| Search or archive shows what a conversation is about (#61) | No index: the browser searches what the user can already read, and keeps it in memory only. The archive mark is inside the encrypted field (`store.ts`, `conversations.test.ts`) | Searching message text puts every saved conversation's text in the tab until the list closes, as an export does. Someone with table access could put back an older encrypted field of the same version, which could undo an archive or a rename | **Code** |
| Text in an exported file acts when the file is opened (#62) | The Markdown export puts everything a conversation holds inside code, with hidden characters written out (`export.ts`, `export.test.tsx`) | The file is not encrypted, and deleting a conversation does not remove a copy already downloaded | **Code** |
| Removing a user leaves their data | Removing access stops sign-in ([Removing access](../infra/README.md#removing-access)) | Their saved conversations and memories stay, encrypted, until deleted | **No** |

### What the two keys do and do not show

There is one KMS key per user, for saved conversations and memories. This demonstrates separate keys, separate key policies and an audit trail of their use. It is **not** separation between two parties:

- Both keys are in the same account, under the same administrator, used through the same role and the same function.
- What keeps the users apart is the `sub` condition that AWS checks on their data and, for mapped users, on their key. For an invited user who is not [pinned](../infra/README.md#invite-a-user-so-they-can-save-at-once-234), the key's condition is a tag our sign-in function sets (#234). An administrator can rewrite either.
- A compromised backend can use the tokens of people while they use it, until those tokens expire. That includes the chat function (#210).
- The server sees plaintext. This is not end-to-end encryption.
- A user may name a key in their own account, which they can disable. A key from another account has not been tried.

## Zero Data Retention

With the toggle on, this app does not store the conversation: no messages, titles or tool calls. **It still stores any [memory](#memory) the user adds**, and an approved tool call still sends its arguments to the tool's server, and an approved search its query to AWS's web search service.

| Threat | What stops it today | What does not | Tested |
| --- | --- | --- | --- |
| The app writes content anyway | The chat role has no access of its own to saved data and only reads memories; the browser calls no save route (`chat.tf`, `memory/chat.ts`, `saving.test.tsx`) | | **Code** (#196) |
| Content lands in the usage record (#254) | The record takes a fixed set of fields; the only one from the browser is a conversation ID in UUID form (`audit/record.ts`, `limits.ts`, `audit.test.ts`) | A change could add a field; tests cover today's | **Code** |
| Content lands in logs | Fixed codes only; no error messages from Bedrock are logged | A change could add a log line; tests cover only today's paths | **Code** (#178) |
| Invocation logging keeps prompts and replies | No invocation logging is configured by this project. `deploy.sh` applies nothing if it is on in the deployment Region, or if it cannot tell (`deploy.sh`, `deploy-logging.test.mjs`) | Nothing watches it between deploys; a plain `tofu apply` does not check; another copy or tool in the account can turn it on | **Code**. Off when read on 2026-12-31 in `us-east-1`, `us-east-2` and `us-west-2`; other Regions not checked |
| Bedrock keeps content for abuse detection | AWS's [abuse detection page](https://docs.aws.amazon.com/bedrock/latest/userguide/abuse-detection.html) names none of the families in `config/models.json`, and exempts the gpt-oss models by name (read 2026-12-31); adding a family includes reading it | The project does not set or check the retention mode. The owner's account was set to `none` in `us-east-1` on 2026-12-31, by hand; another copy's may be `inherit`, where each model's default applies, and AWS's list can change. A new model in an approved family is not checked against it: the owner chose to accept new models' data terms without per-model review (#179). AWS may store and review suspected child sexual abuse material whatever the setting (#176) | **No** |
| Saving is turned on by someone who only meant to read about it | Only the switch turns saving on for a conversation not yet saved; the shield only opens the panel (#336). The button is lit and says "ZDR" while on, and is amber and says "Saved" while off (`DockButtons.tsx`, `notices.test.tsx`, `saving.test.tsx`) | An opened saved conversation is off, and what is then written in it is stored until deleted | **Code** |
| People read more into the name | The app and ADR say what is still kept: sign-in record, request metadata, firewall request samples, chat counts, usage records ([the list](data-kept.md), linked from the switch in the shield panel), memories (also said at the switch, #220), and what a tool server or web search keeps (said in the tool menu and search panel, and on every approval); the ADR also lists the search counts, which hold the user's ID for 7 days; the ADR also names CloudTrail key use | The browser still holds the conversation while the tab is open | **No** |

## Usage records

One record per reply and a running total per user, without content, written by the chat function (#254, [what is kept](data-kept.md)). The deployer can turn new records off with `usage_audit_mode = "strict"`.

| Threat | What stops it today | What does not | Tested |
| --- | --- | --- | --- |
| A user avoids being recorded, or understates cost | The server makes the user ID, reply ID and cost; the record is written before the call, and nothing is called if it fails; only the deployer sets the mode (`handle.ts`, `audit.test.ts`) | The conversation ID and the ZDR flag are the browser's word. Credentials traded from the user's own token cannot call Bedrock, but the owner's probes and the model check are not recorded | **Code** |
| A cost reads lower than the bill | A reply without token counts stays at the most it could cost | It is an estimate from list prices: Gateway, key, storage and memory costs are not in it | **Code** |
| Someone reads who used what | Only account principals with access to the table; no API route reads it | The owner and administrators can. It is not encrypted with the user's key | **No** |
| A compromised chat function alters records | Its role has only `UpdateItem` on the table, and nothing in `strict` mode (`chat.tf`) | It could overwrite or read back an item whose key it knows, or add false ones. Nothing detects it; there is no backup | **No** |

## Model discovery

| Threat | What stops it today | What does not | Tested |
| --- | --- | --- | --- |
| An unsuitable or costly model is offered | Approved families, exclusions (also denied in IAM), a price ceiling, a [new model may cost at most 10% more than the default](../config/README.md#a-new-model-must-not-cost-much-more-than-the-default), and it must answer (`config/models.json`, `discovery.test.ts`, `models.test.ts`) | **Accepted by the owner (2027-01-01, #179):** new models arrive with no review of license, data retention terms or suitability, and today's others are accepted without review. Repeated new defaults can raise the price bar in steps, up to the ceiling | **Code** |
| Bad or missing data from AWS ends chat or widens the list | If Bedrock or the price list cannot be read, or no model at all qualifies, the last list is kept, less any whose price was read or stored over the ceiling. A found model with no price keeps its [last known one](../config/README.md#a-price-missing-from-the-list) for 2 checks and is dropped at the 3rd. Nothing is added without passing | For those 2 checks the real price is unknown and may be over the ceiling. The 3rd-check drop does not apply to the kept list if no candidate at all qualifies. A price that cannot be read may be over the ceiling for as long as that lasts | **Code** |
| A rule is tightened but the old list stays | Chat's IAM policy changes at once for a removed family (`chat.tf`) | A lower price ceiling applies at once from stored prices. Other changes wait for the daily check unless deployed with `--check-models` (#185) | **No** |
| The stored list is tampered with | Only the check's role and account administrators can write it | | **No** |

## The web app, including model output

| Threat | What stops it today | What does not | Tested |
| --- | --- | --- | --- |
| Model output runs script or loads content | No raw HTML, no images, only `http`, `https` and `mailto` links; highlighted code is `span` elements and text, never HTML (`Markdown.tsx`, `polish.test.tsx`, `avatar.test.tsx`, `highlight.test.tsx`) | | **Code** (#178) |
| Model output misleads the reader | Links open in a new tab and show their address on hover; in some replies they are written out instead ([tools](#tools), [memory](#memory)) | A reply can still contain a convincing false link, fake instructions or harmful code. A link's address can carry text from the chat if clicked | **No** |
| Injected script steals a session | Strict Content Security Policy; access and ID tokens in memory only (`security-headers.js`, `session.ts`) | The refresh token is in `sessionStorage`. Script running in the page could read it and act as the user: saved data, memories and tool approvals included. Error responses from CloudFront lack the policy | Policy **Live** on 2026-12-24, before #202 changed it; no test (#178) |
| The site is framed, downgraded or its files read directly | Frame and transport headers; private bucket behind CloudFront (`frontend.tf`) | On the CloudFront address, TLS 1.0 is accepted | Custom domain **Live**. The other mode never deployed |
| The profile picture opens a way out, or leaks who is visiting (#202) | Used only if `https` on `lh3.googleusercontent.com`, loaded with no referrer, held in memory (`session.ts`, `Avatar.tsx`, `auth.test.tsx`) | **The policy was loosened**: `img-src` now allows that host, so only the renderer keeps replies from loading images from it. Google sees the address and time of each visit. Cognito stores the picture's address | **Code** |
| A copied error report gives away content or identity (#233) | A record holds only fixed words, a status and a request ID in one shape; kept in tab memory, never sent (`diagnostics/log.ts`, `diagnostics.test.tsx`) | Times and codes show when the app was used. A change could add a field; tests cover today's paths | **Code** |
| A malicious dependency in the app or a function | Locked versions; CI installs from the lock files; `npm audit`, dependency review and CodeQL in CI, and monthly Dependabot updates (#6) | Finds known advisories and common code mistakes, not a malicious package with no advisory. The checks block a merge only once required | **No**; `npm audit` was clean in `src/api` and `src/web` on 2026-12-31, after updating a lint-only package with moderate advisories ([#279](https://github.com/jc9-duck/conceptchat/issues/279)). This is a result for that day only |

## Deployment and development

| Threat | What stops it today | What does not | Tested |
| --- | --- | --- | --- |
| Unreviewed code reaches `main` | A pull request is required, also for administrators; force pushes and deletion are blocked | No approval is required, and only the application checks are required to pass (#7) | Settings **Live**, read 2026-12-29 |
| A coding agent merges, deploys or reads secrets | Rules in [AGENTS.md](../AGENTS.md); OpenCode also has permission rules | For Claude Code these are instructions, not technical limits, on a computer that also deploys | **No** |
| The wrong or a modified checkout is deployed | `deploy.sh` requires a clean, current `main` and shows the plan before applying | `--yes` skips the reading; the check is only as good as the reading. OpenTofu override files in `infra/dev` stop the script and the web build reads no `.env` file, but other ignored files, such as `terraform.tfvars` and `config/tools.local.json`, are used | **Code**; the ignored-file handling is tested against pretend tools, the clean-checkout checks are not |
| A dependency runs with the owner's AWS rights during a deploy | `deploy.sh` installs and builds through [`isolate.sh`](../infra/isolate.sh) (#177): none of the shell's variables, and on macOS a sandbox that cannot read the AWS, SSH and `~/.config` files, the keychain or `infra/`, and writes only the build's own folders | Off macOS the AWS files can still be read. It can use the network, read other files, and change what gets deployed. The owner's scripts in `src/api` run those packages with AWS rights, with no sandbox. Apple has deprecated `sandbox-exec` | **Code**; the sandbox test runs only on macOS, so not in CI |
| A pull request from a fork reaches secrets | Workflows get read-only access and no AWS credentials, and every action is pinned to a commit (`.github/workflows`). The deploy workflow has no pull request trigger, and its roles trust only `deploy.yml` on `main` in two environments | | **Code** for the workflow and trust template; not live |
| Someone else assumes a deploy role (#4) | Exact claims: repository and owner IDs, `main`, the environment, the workflow file. An email on each use or refusal | Anyone who can merge to `main`, or holds the owner's GitHub session, is trusted. The alert needs a CloudTrail trail | **Code**; never run |
| A merged or approved change misuses the deploy role | A reviewer approves the saved plan; the role cannot touch keys, tables, buckets, sign-in, trust policies or itself, and role policies stay under a boundary | Changed code or web files can still act as a signed-in user and reach **their** saved data; the read-only plan job runs before approval and reads the state ([details](../infra/pipeline/README.md#what-a-misused-pipeline-could-still-do)) | **Code**: policy intent only, not IAM |
| Public workflow logs name the account | Command output goes to the private state bucket; the log gets resource addresses, with private-looking keys hidden | A new kind of address key would need the same rule | **Code**, against pretend tools |
| A build dependency reaches AWS from the pipeline | Builds run in a job with no AWS token; no `npm` in the jobs that have one | It can still change what ships | **Code** |
| Secrets get into Git | Ignore rules; GitHub secret scanning and push protection are on; Gitleaks scans the history in CI (#6) | Both know only recognisable secrets, not an account ID or address | **No** |
| State or saved plans expose secrets | Private, encrypted, versioned state bucket; `deploy.sh` creates its plan readable by the deployer's account only, and removes it | Anyone allowed to read that bucket reads the secrets, including both signing keys. The keys are also in function settings | **No** |
| A finder cannot report privately | GitHub private vulnerability reporting is turned on, and `SECURITY.md` points to it | A check that someone who is not a collaborator can open the report form is not recorded (#175) | Setting **Live**, read 2026-12-29; the form is **No** |

## Tools

Off unless the deployer sets `tools_enabled` (#150). A user turns a server on for one conversation, and **each call waits for their approval**. The committed list has one server, AWS's public documentation server, with two read-only tools. The [design](mcp-tools-design.md) and the [threat review](mcp-tools-review.md) have more; neither is an independent review.

The chat function calls an AgentCore Gateway with its IAM role. The Gateway's own role trusts only AgentCore for this account and Gateway name, holds no server credentials, and has no permissions unless [web search](#web-search) is on (`tools.tf`).

| Threat | What stops it today | What does not | Tested |
| --- | --- | --- | --- |
| A server or tool that was not approved is called | A list in `config/`, checked when the model asks and again before running (`chat-tools.ts`, `tool-loop.ts`, `tool-loop.test.ts`); the chat role may call only this Gateway | **The Gateway offers every tool a server has** (#197). IAM cannot allow one tool and not another, and anyone in the account allowed to call the Gateway can call them all, outside the chat cap | **Code** |
| A call runs without approval, or the browser forges a call or result | The server signs the half-finished reply (HMAC over user, model, servers, history and calls, valid 10 minutes) and checks it before counting or running anything (`approval.ts`) | The same approval can be replayed within 10 minutes. That is tolerable only for read-only tools, and costs a chat each time. Anyone who can read the function's settings or the state can sign one | Approved calls **Live** on 2026-12-28; refusal, altered, expired and another user are **Code** (#196) |
| **Prompt injection**: a result or pasted text tells the model to call a tool or send data out | A result reaches the model only as a tool result; every later call needs its own approval; results are plain text; links in every reply from the first tool call on are written out (`history.ts`, `Markdown.tsx`, `tools.test.tsx`, `tool-saving.test.tsx`) | The answer can still be misled. A conversation saved before tool calls were saved holds no record of them, so its links can be clicked | **Code** (#196) |
| Data leaves through a call's arguments | Off by default, with a notice naming the server in the tool menu and on each approval; full arguments shown; 2 KB limit; control, formatting and blank characters refused, and variation selectors other than an emoji's; the reader is limited to two AWS sites | A user may approve without reading. Arguments can include memories. The server applies its own rules, and the AWS server's terms are not recorded (#197) | **Code** (#196) |
| A server changes what its tool does, or sends too much | Names, descriptions and schemas are pinned in the repository; only text is used; chat reads at most 64 KB and keeps at most 8 KB a result | Its behavior and results can still change. Timeouts and the 64 KB limit are not tested (#197). What the Gateway keeps of a call is not known | Gateway, target and both tools **Live** on 2026-12-28; limits **Code** |
| Loops run up cost | At most 5 calls a reply, counted from the signed steps; each continuation counts against the cap (`tool-steps.ts`, `tool-loop.test.ts`) | A new message starts a new count. The worst month goes from about USD 21 to 43, or 33 to 55 with memory | **Code** (#196) |
| A deployer's own server is unsafe | `config/tools.local.json`, added with `npm run tools:add`, which uses no AWS credentials and strips control and formatting characters from what it writes | Its tools are offered to **every** user. The file is ignored by Git, so it is deployed unreviewed from a "clean" checkout. Nothing enforces that its tools only read (#197) | **No** for the deployed path |
| One user uses another's approval or data | The signature includes the user's `sub`; no user credential or data reaches a tool | Never tried with two users (#145) | **Code** |
| Arguments or results end up in logs | The chat function logs a fixed code only; Gateway log delivery and debug messages are not configured | A later change could turn either on | **Code** (#196) |
| Saved tool records are used as proof | Saved only with Zero Data Retention off, and never while waiting; shape and size checked; shown as plain text; not sent to a model again (`format.ts`, `tool-saving.test.tsx`) | They come from the browser, so a user can write what they like into their own | **Code** (#196) |

## Web search

Off unless the deployer sets `web_search_enabled` (#241, #242). The chat function then accepts it from a user who turns it on, and **each search waits for their approval**. The web app has a switch for it (#243), off for every new or opened conversation. It is **not covered by Zero Data Retention**: AWS does not say how long it keeps a query. The [design](web-search-design.md#threat-review) has the full review.

| Threat | What stops it today | What does not | Tested |
| --- | --- | --- | --- |
| The query carries private words to the search service | A notice in the web search panel (#263), an amber globe while search is on, and a line on each approval that the query leaves Zero Data Retention; each query is shown exactly and approved; 200 characters; hidden characters refused; **no memory is read while search is on** (`handle.ts`, `web-search.ts`, `store.ts`, `web-search.test.ts`, `search.test.tsx`) | A user may approve without reading. Earlier replies may already contain memory text | **Code** |
| **A web page tells the model what to do** | Results reach the model only as a tool result, after a fixed warning, with snippet lines quoted; every further search or tool call needs approval; no page is fetched | The answer can be wrong or slanted, and injected text in a reply is resent by later turns | **Code** |
| A made-up, hostile or look-alike source | The source list is built by code from the results; only `http` and `https` with no user name; addresses as the URL parser writes them (`xn--`); hidden characters stripped. The screen shows the site first, as the browser reads it, isolated from the title's text direction (`Sources.tsx`) | A look-alike in the same alphabet still has to be noticed by the reader. The model can attribute a claim to the wrong source | **Code** |
| **A link carries data out, or leads somewhere hostile** | A source can be clicked only if its site passed every check, and no link in a reply made with search on or after a call; images are never loaded; the Content Security Policy is unchanged (`Sources.tsx`, `Markdown.tsx`, `search.test.tsx`) | A user can copy an address by hand. A reopened reply that made no call and follows none has clickable links | **Code** |
| **A result leads to a malware, phishing, adult or new site** | Before the model or the user sees it, the chat function drops a result whose site Cloudflare's filter blocks (Cloudflare does not promise to block [piracy](web-search-design.md#piracy)) or that was registered under 30 days ago. A source is clickable only if both checks passed; a failure or time-out leaves it "Not checked" (`domain-check.ts`, `web-search.ts`, `domain-check.test.ts`) | **A pass means "not known bad".** Unlisted and hijacked sites, pages on shared hosts, redirects and later changes get through | **Code** |
| **Host names go to third parties** | Host names from results and from the user's latest message only, never a name the model wrote or a path; nothing logged but fixed codes | Cloudflare and the registries learn which sites a search returned or a message named. A message's names go before any approval. Their own retention applies | **Code** |
| **A request names a blocked site** | With search on, the chat function refuses it before any model call or search; a model's query that names a listed domain is not offered (`blocked.ts`, `handle.ts`, `blocked.test.ts`, `web-search.test.ts`) | A site named without its domain, or disguised, is not caught; asking the model to decline is not a control | **Live** for one named piracy site on 2026-12-31; the deployer's list and a model's query are **Code** (#244) |
| A browser marks a source checked | `checked` is signed with the rest, and is never saved: the saved format refuses it | A user can change what their own tab shows | **Code** |
| A source is lost or swapped | Sources are part of the signed state; snippets are cut, never addresses; a result dropped for room is dropped from the model's text too | The browser holds what is saved, so a user can edit their own saved sources | **Code** |
| Cost or abuse | 50 searches a day per user and 4,000 a month, counted before sending, replays included; 5 calls a reply; the chat cap (`usage.ts`) | **Anyone in the account allowed to call the Gateway can search outside the caps** | **Code** |
| Queries or results in logs | Fixed codes only; no AWS error text passed on; no Gateway log delivery | A later change could turn logging on | **Code** |
| Snippets are kept, against AWS's terms | The saved format refuses a search with any result text or snippet (`format.ts`) | The model's answer can quote a page, and is saved as usual | **Code** |
| Another Gateway tool used to search | Chat calls only the tools in its own list, and only the ones its switches turn on | IAM cannot allow one tool and not another on a Gateway | **Code** |

## Custom instructions

Text the user writes about themselves (#298) and about how to be answered, and a ready-made reply style, sent to the model with each message (#285). Encrypted and signed as memories are ([details](../src/api/README.md#custom-instructions)), and **stored even with Zero Data Retention on**. The chat function receives the ID token when they are in use, as for memory, so the narrowing below (#210) applies to them too.

| Threat | What stops it today | What does not | Tested |
| --- | --- | --- | --- |
| A model, tool result or pasted text changes them | Only `/instructions` writes, on the user's action; chat only reads | | **Code** |
| A record written or altered with the user's own credentials reaches a model | The signature covers owner, date and encrypted text | A deleted or older copy put back is accepted | **Code** |
| A stolen session saves instructions that steer every later chat | They show in the panel and the side menu's **Instructions** button | Nothing prevents it | **Code** |
| One user reads or changes another's | The same `sub` conditions as saved conversations | Not tried live, or with two users (#145) | **Code** |
| They override the app's own rules | The app's notes about memory and search follow them; web search does not read them; approvals and limits are enforced by the server, not the model | A model may follow them over a note in the system prompt | **Code** |
| They leave through a tool call or a link | The model is told not to; links are not clickable in replies given them with a tool on | A reply with no tool on has ordinary links | **Code** |

## Memory

Notes the user writes, sent to the model with each message (#165). Each is encrypted with the user's key and signed by the server ([details](../src/api/README.md#memory)). **They are stored even with Zero Data Retention on.**

The chat function now receives the ID token when a user has memory in use. It narrows its own session to reading that table and decrypting with that user's key (`memory/chat.ts`). A chat in a [project](#projects) does the same.

| Threat | What stops it today | What does not | Tested |
| --- | --- | --- | --- |
| A model, tool result or pasted text creates a memory | Only the `/memories` routes write, on the user's action; chat only reads; "remember..." opens the form and saves nothing | A model may still claim to have remembered | **Code** (#209) |
| A record written or altered with the user's own credentials reaches a model | The signature covers owner, ID, dates and encrypted text; a record that fails is not decrypted or sent (`sign.ts`, `memory.test.ts`) | **A deleted or older copy put back is accepted, and a removed record is not noticed** | **Code** (#209) |
| A stolen session adds a memory that steers every later chat | It shows in the panel and the count; 20 memories of 500 characters by default; control, formatting and blank characters refused on save, except line breaks, tabs and joiners | Nothing prevents it. It stays until someone notices and deletes it | **Code** |
| One user reads or changes another's | The same `sub` conditions as saved conversations (`conversations.tf`) | Not tried live for memory, or with two users (#145, #209) | **Code** |
| A compromised chat function reaches more than memories | Its own role has no access to saved data | **The narrowing is its own code's.** With the ID token it could ask for the full data role (#210) | **No** |
| Memories leave through a tool call or a link | The model is told not to; the approval warns; links are written out in replies given memories while a tool was on, in any reopened one, and in every reply from the first tool call on | A live reply with no tool on, in a conversation that has made no tool call, has ordinary links | **Code** |
| "Delete" leaves a copy | One item per memory, no versions or point-in-time recovery, so delete removes it (`store.ts`) | CloudTrail keeps the record that the key was used | **Code** (#209) |

## Projects

A named group of chats with instructions (#284), each encrypted with the user's key and signed by the server, as a memory is. **Names and instructions are stored even with Zero Data Retention on.** The [design](projects-design.md#threats) has the table of threats. In short: the browser sends only a project's ID; instructions are not read while web search is on; the same isolation by `sub` applies; and the same limits as memory apply (a deleted or older record put back is accepted, and the chat function's read-only session is its own code's choice, #210). Which chats share a project is a random ID in the table that the account can read. A saved chat can be [moved](projects-design.md#moving-a-chat-297) between the user's own projects (#297), which changes what later messages are told; a moved chat's links are written out when reopened, and another open tab keeps the old project until then. Projects were deployed on 2026-12-31 and moving on 2027-01-01; neither has been tried signed in.

## Open follow-ups

| Issue | What |
| --- | --- |
| #145 | Test isolation with two real users. **The largest untested claim** |
| #6 | Secret, dependency, code and infrastructure scanning |
| #7 | Finish protecting `main` |
| #36, #160 | Abuse and spending controls |
| #175 | Check that a non-collaborator can open the private report form |
| #176 | Check the Bedrock settings Zero Data Retention depends on |
| #178 | Run the checks only tested in code |
| #196 | The owner's live checks for tools |
| #197 | Gaps left after tools: server terms, untested paths |
| #209 | Memory's live checks |
| #210 | Decide on the chat function's reach for memory |
| #244 | Web search's live checks |

## Keeping this current

Update it in the pull request that changes a control. Review it again before a tool that changes anything, a server that needs a sign-in, or a third tool server is added.
