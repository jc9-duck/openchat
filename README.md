# ConceptChat

<!-- about:start (a copy of docs/about.md, which the main page is built from: edit that file, then copy it here) -->
ConceptChat: the concept of how secure chat should be.

## Security first. Open source. Open weights.

ConceptChat is how a security practitioner thinks an AI chat tool should work. You should know what is kept, who holds the key, and what leaves, and you should be able to read the code that decides it.

- **Zero Data Retention by default:** a new conversation is not saved unless you say so.
- **Per-user encryption:** what you save is encrypted with a key for your account alone.
- **Open-weight models** on Amazon Bedrock, not a closed consumer AI product.
- **No tool or web search runs on its own:** both stay off until you turn them on, and each call waits for your approval.
- **Open source:** inspect it, challenge it, run your own.
- **Bring your own key:** coming soon. Today only whoever runs a copy can set it up, by naming an existing AWS KMS key for a user.

Know the limits. This is not end-to-end encryption: the server reads your messages, and whoever runs a copy could change who has access. Amazon Bedrock processes every message, and AWS may check it automatically for abuse. The models normally run in the same AWS account as the rest of the copy; whoever runs it can have them run in another AWS account for a time, and that account’s logging and retention settings then apply to your messages. Zero Data Retention covers only what this app stores, and some records are still kept.

It is a proof of concept: an individual’s project for learning and demonstration, not a commercial service.

## What you can do

- Chat with replies that stream in. Pick a model, and an effort level where it has one. Stop, copy, or ask for the last reply again.
- Edit an earlier message and send it again. The earlier version stays one click away.
- Compare two models: send one message to both, read the replies side by side, and continue with the one you pick.
- Save the chats you choose, then rename, search, archive, or export them.
- Keep memories you write yourself, set how replies should be written, and group saved chats into projects.
- Use tools and web search, where whoever runs the copy has turned them on.

Saving, memories, instructions and projects need a key set up for your account.

## Who can sign in

Only accounts that whoever runs this copy has approved. There is no public sign-up, and you sign in with Google, so the app has no password for you.

## Your data

- If you turn Zero Data Retention off, the conversation is saved, encrypted with the key for your account.
- If you edit a message, the earlier version and its replies are kept with the chat, and are deleted with it.
- A saved conversation gets a short title: a model reads its first question and answer once. The title is encrypted like the conversation, and you can rename it.
- You can search and archive saved conversations. The search runs in your browser: no search index is made or kept.
- You can export your saved conversations as a Markdown or JSON file. The file is not encrypted.
- A memory, custom instructions (including what you write about yourself), or a project’s name and instructions that you save are kept either way, until you delete them.
- Records that are still kept include your sign-in record (name, email address, and Google picture address), usage details without your messages, request logs, and a short sample of web requests with IP addresses.
- Zero Data Retention does not cover tools or web search. What you approve is sent to the tool’s server or to AWS’s web search service, which have their own retention rules.
- With web search on, website names in your message and in the results may be checked with Cloudflare and domain registries. Your memories and custom instructions are not used while it is on.

[What is and is not kept](https://github.com/jc9-duck/conceptchat/blob/main/docs/data-kept.md)

## Models, cost, and limits

- Only open-weight models, meaning the model itself can be downloaded. That is not always open source: some licenses restrict use.
- Models are found and tested automatically on Amazon Bedrock. Expensive ones are left out, and their licenses and data terms have not been reviewed one by one.
- Everyone shares a limit of 100 chats a day and 2,000 a month (UTC), and each account has a one-time spending budget. Whoever runs this copy can change both. Approving a tool call or search uses one more chat, and so does naming a newly saved conversation. Each message sent while comparing uses two. Searches have their own limits.
- Running your own copy can cost you money, and these limits are not a cap on your AWS bill.
- Models and other third-party parts have their own license terms.

## Before you use it

- Replies can be wrong or made up, even when they sound sure. Check anything that matters.
- Web search results are written by strangers and can be wrong or hostile. A link you can click is one no check found against, which is not the same as safe.
- Keeping two real users’ data apart, saving across two devices, and the spending limits have not been tried live, and many features have no recorded live test.
- These claims have been tested internally, not independently reviewed, and [some are not yet proven](https://github.com/jc9-duck/conceptchat#not-yet-proven). It’s open source, so test it yourself and tell us what you find by [filing a GitHub issue](https://github.com/jc9-duck/conceptchat/issues/new). Found a security flaw? [Report it privately](https://github.com/jc9-duck/conceptchat/security/advisories/new), not in a public issue.
<!-- about:end -->

## Project status

ConceptChat (formerly OpenChat) is a working name.

**Status: proof of concept. Release 1.0.0 is the first.** The code has:

- Google sign-in limited to approved accounts, with streamed chat on [open-weight models](config/README.md) that the app finds and tests on Amazon Bedrock (the newest working NVIDIA Nemotron by default), and editing of earlier messages.
- Comparing two models side by side, and highlighted code in replies.
- Saving conversations by choice, behind a Zero Data Retention switch, with titles, rename, search, archive and export.
- Memories, custom instructions and projects.
- A daily and monthly chat cap, a spending budget for each account, and usage records without content.
- [Tools from approved MCP servers](docs/mcp-tools-design.md) and [web search](docs/web-search-design.md) (AWS's Web Search, outside Zero Data Retention), off unless the deployer turns them on; each call and each query waits for the user's approval.

Since 2027-01-02 the owner's copy, at conceptchat.jeffcooper.dev, has run in a new AWS account, with nothing carried over from the old one. Its `/version.json` reported version 0.61.2 (commit `6460e0e`) that day, before 1.0.0 was deployed. Its model calls go [through another account](#models-through-another-account-temporary) for now. The owner has tried sign-in and chat on it; other live results below were recorded on the old account's copy and have not been repeated. The checks waived for 1.0.0 are in the [release notes](docs/releases/v1.0.0.md#waived-to-release) and on the [v1.0.0 checklist](https://github.com/jc9-duck/conceptchat/issues/273). GitHub Actions checks and scans pull requests; a [deploy pipeline](infra/pipeline/README.md) is built but off until it is set up, and has not been run.

## Not yet proven

These are built, but not shown to work live. None of the live results recorded before 2027-01-02 has been repeated on the copy in the new account.

- **In the new account:** only sign-in and chat have been tried. Comparing two models, highlighted code and the shield button's change (#336) have no recorded live test.
- **Newest features:** editing a message (#60), generated titles and rename (#56), export (#62), search and archive (#61), and saving at first sign-in for invited users (#234, nobody invited yet) are deployed, with no recorded live test of each.
- **Custom instructions and projects (#285, #284),** with the About you box and reply styles (#298) and moving a chat between projects (#297): deployed, with no recorded live test.
- **The side menu (#302)** and its sections opening in place (#315): deployed, with no recorded test of each, and none on a real phone.
- **A user's own KMS key** (`kms_key_arn`, [named by the deployer](infra/README.md#saved-conversations-139)): no live test is recorded.
- **Most of web search's controls:** the owner searched from the app and it worked, but a refusal, Zero Data Retention on and off, both caps, and hostile text in a result are not recorded ([#244](https://github.com/jc9-duck/conceptchat/issues/244)).
- **Parts of the site check (#245, #262):** the owner saw a named piracy site refused and passed sources shown, but not a result dropped, the deployer's block list, or a saved conversation reopened ([#244](https://github.com/jc9-duck/conceptchat/issues/244)).
- **Two real users kept apart:** never tried, for saved conversations, memories, or tools ([#145](https://github.com/jc9-duck/conceptchat/issues/145), [#196](https://github.com/jc9-duck/conceptchat/issues/196), [#209](https://github.com/jc9-duck/conceptchat/issues/209)).
- **Saving across two devices:** not tested ([#196](https://github.com/jc9-duck/conceptchat/issues/196), [web app checks](infra/README.md#check-the-web-app)).
- **Memory:** none of its live checks is recorded ([#209](https://github.com/jc9-duck/conceptchat/issues/209)).
- **Spending budgets and usage records:** their [live checks](infra/README.md#spending-budgets-228) are not recorded, including a refusal when a budget is used up.

The [threat model](docs/threat-model.md#highest-risks) lists the other gaps.

## Try it or deploy your own

**See it first:** [a walkthrough with screenshots](docs/demo.md), made with made-up data and replies.

**Deploy your own:** use a domain you own, or none and the CloudFront address. Follow [Deploy your own copy](infra/README.md#deploy-your-own-copy). You need an AWS account on the **Paid account plan**: the Free plan cannot subscribe to the CloudFront plan the site uses.

**Before you do: it can cost you money, and nothing here stops the bill.** The chat cap counts chats. It is **not a spending cap**. Each account's [budget](infra/README.md#spending-budgets-228) limits its own model and search charges (USD 5, once), but not your other AWS costs, and you can exempt an account. These are estimates from list prices in `us-east-1`, not measurements.

**In normal use, the main cost is inference: the model calls to Amazon Bedrock.** The rest of the infrastructure costs little. A typical chat on the default model is about USD 0.0012 in model charges, and API Gateway and DynamoDB add a few millionths of a dollar each ([cost inventory](docs/cost.md#chat-f-29-f-30)). Two KMS keys are the one fixed charge. Web search, if you turn it on, adds a per-search charge after AWS's free allowance. The daily model check also calls models when nobody is chatting. Heavy abuse of the public API is the exception, where request charges dominate:

- **The worst month at the default chat cap**, for models and the chat function, is about USD 21 for the conversation alone, **USD 33 with memory, USD 43 with tools, and USD 55 with both**, across the 16 models found on 2026-12-28. The check now offers 6 of them, so these are ceilings. A chat with web search is about the size of one with tools: with search on and tool servers off, the worst month is up to about USD 43, and with both on the figures above grow by at most about USD 0.25. A model offered later could cost more, up to about USD 61 under the price limit, which does not count memory settings above the defaults or your own tool servers ([arithmetic](docs/cost.md#worst-month-at-the-cap)). The cap has not been tried live ([#178](https://github.com/jc9-duck/conceptchat/issues/178)).
- **Web searches are billed on top.** AWS gives 5,000 a month free, shared by your whole organization, then charges USD 7 per 1,000. The app caps searches at 50 a day per user and 4,000 a month: USD 0 if the free amount is unused elsewhere, up to USD 28 if it is used up. Searches made outside the app, such as the owner's check, are not counted ([cost](docs/web-search-design.md#cost)).
- **If someone holds the public API at every throttle** for a month, API requests alone are about USD 1,600, plus data transfer, Lambda, and logs ([cost inventory](docs/cost.md#base-api-f-16-f-17)).
- **These figures leave out** the [daily model check](docs/cost.md#model-check-154-162) (up to about USD 9 a month with today's prices), or two KMS keys (USD 2 a month at first, up to USD 6 after two yearly rotations).
- **No budget or alert on spending is created for you.** Set one in AWS Budgets. It only warns.

A first deploy into an empty AWS account was run once, on 2027-01-01, and needed extra runs. The [fixes](https://github.com/jc9-duck/conceptchat/issues/312) have not been tried on an empty account.

Before sign-in, the site shows a [main page](src/web/README.md#main-page-283) with the text at the top of this page. The app says more in a welcome screen after sign-in (**About ConceptChat** in the side menu reopens it).

To run the web app with Node.js 22 LTS (22.13 or later), as below; the [local development guide](docs/local-development.md) has the rest, with troubleshooting:

```sh
cd src/web
npm ci
npm run dev
```

The chat shell requires sign-in, so a local run needs the three [public sign-in settings](src/web/README.md#sign-in-settings) and an approved account, plus `VITE_API_URL` to chat. Without them the app shows that sign-in isn't set up; tests run without them.

Chat is capped at 100 a day and 2,000 a month, which you can [change](infra/README.md#chat-f-29-f-30). Search is capped at 50 a day per user and 4,000 a month ([change](infra/README.md#web-search-241)). See the [cost inventory](docs/cost.md).

## Vision

ConceptChat is an educational artifact, not a commercial competitor. It is intended to demonstrate:

- A polished, desktop-first chat experience that remains usable in mobile browsers.
- Open-weight models served through Amazon Bedrock. The owner approves model families, not single models: a new model in an [approved family](config/README.md#which-models-are-offered) is offered once it passes the rules, costs no more than 10% above the default, and answers a test, **with no review of its license, data terms or suitability** ([#179](https://github.com/jc9-duck/conceptchat/issues/179)). Check a model's terms before you rely on it.
- A serverless AWS architecture that can scale to zero where practical.
- Multi-user isolation with Amazon Cognito and no application-managed passwords.
- A concrete two-user encryption demonstration using separate AWS KMS customer-managed keys.
- Infrastructure as code using open-source tooling.
- A public delivery process using GitHub Projects, issues, pull requests, and AI-assisted Claude Code and OpenCode sessions.
- Small, reviewable, demonstrable feature increments, with decisions, trade-offs, and limitations documented along the way.

The first release is intentionally bounded: responsive text chat for a few approved accounts (two demo identities in the plan, at most 10 since #228), with classic chat behaviors such as stop, copy, and last-response regeneration, and later editing an earlier message (#60). A saved conversation gets a short generated title that its owner can change ([#56](https://github.com/jc9-duck/conceptchat/issues/56)). Tools from approved MCP servers (#150), memory (#165) and web search (#46) were added after that plan. Native applications, arbitrary tools chosen by users, file uploads, RAG, image generation, and public self-service registration are outside the initial MVP.

## Current status

"Deployed" with a date or version below says when a part first reached the owner's copy. The copy now in the new account runs the code of `main` as of version 0.61.2; what was checked live before 2027-01-02 was checked on the old account's copy. Which optional features are set up in the new account (tools, web search, per-user keys, alarm subscription) is not recorded here.

| Area | State |
| --- | --- |
| [Site](infra/README.md#static-frontend-f-12) on CloudFront (Free plan) with WAF, custom domain or CloudFront address | Deployed with a custom domain. The owner confirmed on 2026-12-31 that the site works at its new address. The CloudFront address mode has not been deployed |
| [Sign-in](infra/README.md#sign-in-f-13-f-14-cognito-with-google-approved-users) with Google through Cognito, with an allowlist | Deployed. Sign in with Apple is defined but off |
| [API](src/api/README.md) and [streamed chat](infra/README.md#chat-f-29-f-30) with a [model picker](config/README.md) and a spending cap | Deployed |
| [Saved conversations](infra/README.md#saved-conversations-139), one KMS key per user ([ADR 0001](docs/adr/0001-zero-data-retention.md)) | Deployed on 2026-12-27. The backend was [tested live](infra/README.md#live-smoke-test); the owner confirmed saving works in the [web UI](src/web/README.md#saving-and-zero-data-retention). A second device and a second user have not been tested. A delete now also cleans up after a save that raced it (#180): automated tests only. [Setup for invited users](docs/automatic-user-setup-design.md) (#234) is built (see below); self-service setup is not |
| [Memory](src/web/README.md#memory): things you ask it to remember, signed and encrypted with your key (#165) | Deployed on 2026-12-29 (owner). Its [live checks](infra/README.md#memory-165) are not recorded |
| [Custom instructions](src/web/README.md#custom-instructions): about you, a ready-made reply style and how you want replies written, encrypted with your key (#285, #298) | Deployed on 2026-12-31 (version 0.54.0); About you and reply styles on 2027-01-01 (version 0.54.10). No live test recorded |
| [Projects](docs/projects-design.md): chats grouped under a name, with their own instructions (#284), for accounts that can save | Deployed on 2026-12-31 (version 0.54.0); [moving a chat](docs/projects-design.md#moving-a-chat-297) into or out of one (#297) on 2027-01-01 (version 0.54.10). Automated tests; no live test recorded |
| [Deployed version](infra/README.md#deployed-version-151) shown in the app and at `/version.json` (#151) | Deployed |
| [Daily model check](config/README.md#daily-check) that leaves failing models out of the picker (#154) | Deployed |
| [Discovery of open-weight models](config/README.md#which-models-are-offered), with no hand-picked list (#162, #171), grouped by publisher | Deployed. The check offers 6 models (2027-01-01); Bedrock marks the other 10 of the 16 found on 2026-12-28 Legacy |
| Markdown rendering, copy, last-reply regeneration, and [light and dark mode](src/web/README.md#light-and-dark-257) | Deployed |
| [Syntax highlighting and the language name](src/web/README.md#code-blocks-31) on code blocks in replies (#31) | Deployed on 2027-01-02 (version 0.61.2). Automated tests and local screenshots; no live test recorded |
| [Comparing two models](src/web/README.md#compare-two-models-199) side by side (#199) | Deployed on 2027-01-02 (version 0.61.2). Automated tests only; no live test recorded |
| [Editing a message](src/web/README.md#editing-a-message-60), keeping earlier versions (#60) | Deployed on 2027-01-01 (version 0.59.1). No feature-by-feature test is recorded |
| [Main page](src/web/README.md#main-page-283) for signed-out visitors, with the architecture diagram (#283, #289), built from [docs/about.md](docs/about.md) (#291) | Deployed on 2026-12-31 |
| Keyboard focus, phone layout and target size fixes (#39) | Deployed on 2026-12-31, and those for Rename, Move, export and the privacy button's name on 2027-01-01 (version 0.59.1). Real phone, screen reader, Safari and Edge checks are [not done](https://github.com/jc9-duck/conceptchat/issues/39) |
| [Side menu](src/web/README.md#layout) holding the settings, slid out from the left (#302), with sections opening in place (#315) | Deployed on 2027-01-01 (version 0.59.1). No feature-by-feature test is recorded, and none on a real phone or in Safari |
| [Preflight caching and limits](infra/README.md#base-api-f-16-f-17) on the APIs (#294) | Deployed on 2027-01-01. The cached preflight has not been checked in a browser |
| TLS 1.2 minimum on the APIs (#218) | Deployed on 2026-12-31 and [checked live](https://github.com/jc9-duck/conceptchat/issues/218): TLS 1.2 works and TLS 1.1 is refused |
| Notices behind icons, and a shield button for Zero Data Retention (#263, #272) that only opens its panel and says "ZDR" while on (#336) | Notices and shield deployed on 2026-12-31. The owner says the new screen looks better; each control has not been checked live. The #336 change was deployed on 2027-01-02 (version 0.61.2), with no live test recorded |
| [Deployment email](infra/README.md#deployment-email-269) to the alarm subscribers (#269) | The owner received one on 2026-12-31 |
| [Installs and builds during a deploy run without the AWS session](infra/README.md#deploy-or-update) (#177) | In `deploy.sh`. Sandboxed on macOS only; covered by [tests](tests/infra/isolate.test.mjs), with the sandbox test run only on macOS |
| [Tools from MCP servers](docs/mcp-tools-design.md) with approval of each call (#150), off unless the deployer sets [`tools_enabled`](infra/README.md#tools-gateway-150) | Deployed with the AWS Knowledge server; tool calls made in the app. Saving tool calls has not been tested live. [Live checks](https://github.com/jc9-duck/conceptchat/issues/196) are open |
| [Web search](docs/web-search-design.md) with approval of each query (#46), off unless the deployer sets [`web_search_enabled`](infra/README.md#web-search-241) | Deployed on 2026-12-30 (version 0.48.2) and on in the owner's copy. The owner's `search:check` made one search through the Gateway. The owner also searched from the app while signed in; the other [live checks](https://github.com/jc9-duck/conceptchat/issues/244) are open. The [check of result sites](docs/web-search-design.md#the-check-of-the-sites-245) (#245, deployed 2026-12-30) and [refusing a blocked site](docs/web-search-design.md#refusing-a-blocked-site-262) (#262, deployed 2026-12-31, version 0.50.3) work for the owner: a named piracy site was refused, and sources that passed showed as checked |
| [One-time spending budget per account](infra/README.md#spending-budgets-228) (#228), and up to 10 sign-in accounts | Deployed on 2026-12-31 (version 0.51.0); a refusal and the amount taken have not been checked live |
| [Usage records without content](docs/data-kept.md), with cost per conversation (#254) | Deployed on 2026-12-30 (version 0.50.1). Its [checks](infra/README.md#usage-records-254) are not recorded |
| [Generated conversation titles](https://github.com/jc9-duck/conceptchat/issues/56) and renaming | Deployed on 2027-01-01 (version 0.59.1). No feature-by-feature test is recorded |
| [Search and archive](src/web/README.md#search-and-archive) of saved conversations (#61) | Deployed on 2027-01-01 (version 0.59.1). No feature-by-feature test is recorded |
| [Saving at first sign-in for invited users](infra/README.md#invite-a-user-so-they-can-save-at-once-234) (#234) | Deployed on 2027-01-01 (version 0.59.1) with nobody invited, so not tried with an invited user |
| [Export](src/web/README.md#export) of saved conversations as Markdown or JSON (#62) | Deployed on 2027-01-01 (version 0.59.1). No feature-by-feature test is recorded |
| [Deployment from GitHub Actions](infra/pipeline/README.md) (#4) | Built; not set up or run. Off by default |

To run, revoke access, respond to an incident, or remove a deployment, see the [operations guide](docs/operations.md) (not yet rehearsed, [#40](https://github.com/jc9-duck/conceptchat/issues/40)).

[GitHub Issues](https://github.com/jc9-duck/conceptchat/issues) hold the current scope. The pull request checks are `bash .github/scripts/repository-checks.sh`, the [web](src/web/README.md#commands) and [API](src/api/README.md#commands) commands, and the [OpenTofu checks](infra/README.md#credential-free-checks). [Security scans](docs/security-review.md#scans-in-ci-6) run in CI too.

## Some setup is by hand

Infrastructure as code does not cover everything. Expect to do a few one-time steps in web consoles:

- **Google sign-in:** you create the consent screen and the web OAuth client in Google Cloud. We found no OpenTofu resource for them.
- **Apple sign-in** (optional, paid membership): you create the identifiers and key in the Apple Developer portal.
- **Amazon Bedrock:** depending on the model, you may have to accept a license or AWS Marketplace agreement, or submit a use-case form, before first use. See [model access](https://docs.aws.amazon.com/bedrock/latest/userguide/model-access.html).

This is not a click-by-click guide, because these screens change. Follow each provider's current documentation, and see the [OpenTofu runbook](infra/README.md) for the values ConceptChat needs.

## Architecture

![As-built architecture. The browser loads the app through CloudFront and WAF from a private S3 bucket, signs in with Google through Cognito, loads the user's profile picture from Google, and calls API Gateway. A chat Lambda takes each request from the user's spending budget, counts each chat and each search, records its usage without content, calls Amazon Bedrock, reads the user's memories, custom instructions and projects, and, after the user approves a call, reaches the AWS Knowledge MCP server or the AWS Web Search tool through an AgentCore Gateway, and checks the sites in search results with Cloudflare and domain registries. A conversations Lambda stores saved chats, memories, custom instructions and projects in DynamoDB and S3 under a KMS key for each user, using a role the user's own ID token unlocks. A daily model check decides which models are offered.](docs/architecture/implemented.svg)

This is what the code creates; [current status](#current-status) says what is deployed. A running copy shows its version in the app and at `/version.json`. See [the diagram's text version and source](docs/architecture/README.md).

| Area | Approach |
| --- | --- |
| Web client | React, Vite, TypeScript, and assistant-ui, with locally owned components |
| API and compute | Amazon API Gateway REST API with response streaming to on-demand AWS Lambda functions running Node.js/TypeScript |
| Identity | Cognito user pool with Google federation (Apple optional and off), authorization code flow with PKCE, and an allowlist of at most 10 approved Google accounts |
| Data | Conversations a user chooses to save (DynamoDB entries and versioned, locked private S3 objects) and the memories, custom instructions, and projects they add (DynamoDB) |
| Encryption | A separate KMS key per user, usable only in that user's signed-in session; the deployer can [name a user's own key](infra/README.md#saved-conversations-139) (self-service is not built) |
| Model access | Amazon Bedrock ConverseStream with open-weight models from approved families, each tested before it is offered |
| Tools and web search (off by default) | Amazon Bedrock AgentCore Gateway, in front of approved MCP servers and AWS's Web Search connector; the user approves each call |
| Frontend hosting | Private S3 origin behind CloudFront with Origin Access Control and AWS WAF |
| Infrastructure | OpenTofu with Terraform-compatible HCL |
| Delivery | By hand with `infra/deploy.sh`, which [emails subscribers](infra/README.md#deployment-email-269) when a deploy completes. Optional, off by default and not yet run: [GitHub Actions using OIDC to AWS](infra/pipeline/README.md), with approval before each apply |

Important boundaries:

- The app gives the browser no AWS credentials, and it has no direct access to DynamoDB, S3, KMS, or Bedrock. One accepted exception: a user could trade their own ID token for access to their own saved data ([ADR 0001](docs/adr/0001-zero-data-retention.md)).
- The backend derives tenant identity from a validated Cognito token, never from a browser-supplied user ID.
- Two customer-managed keys demonstrate key separation and auditability; they do not protect against a fully compromised backend and are not presented as a large-scale design.
- Third-party models retain their own licenses; the repository's MIT license does not relicense them.

## What leaves your AWS account

Models run on Amazon Bedrock inside AWS. These send something beyond your own resources:

| What | Goes to | When |
| --- | --- | --- |
| Sign-in | Google (and Apple, if you turn it on) | Signing in |
| The browser's request for the profile picture | Google | Using the app |
| A web search query | AWS's Web Search service. AWS says it is not sent to a third-party search engine or routed outside AWS; how long AWS keeps it is not stated | Search is on and you approve the query |
| The website names in your message and in search results | Cloudflare's filtering DNS, and each domain's registry (RDAP), unless the deployer turns the [checks](docs/web-search-design.md#the-check-of-the-sites-245) off | Web search is on and your message names a site, or a search you approved returns results |
| A tool call's arguments | The tool's server: the AWS Knowledge MCP server, or one the deployer added | Tools are on and you approve the call |

Arguments and queries can include your words. Zero Data Retention covers only what this app stores ([what it still keeps](docs/adr/0001-zero-data-retention.md#consequences)).

### Models through another account (temporary)

Off by default. A new AWS account can start with model limits of zero, so the deployer can set `model_role_arn` to call models through a role in [another AWS account](infra/model-account/README.md) until the limits arrive. While it is set:

- **Billing:** model use is billed to that account. This account's AWS budget does not see it. The app's chat caps and user budgets still apply.
- **Privacy:** prompts are processed in that account, so its Bedrock invocation logging must be off and its data retention mode `none`. The deploy script cannot check them.
- **Setup and undo:** [the steps](infra/model-account/README.md#set-up). To go back, clear the setting, deploy, and destroy the role. No code change.

## Where work is tracked

GitHub is the source of truth for current scope and status:

- [GitHub Issues](https://github.com/jc9-duck/conceptchat/issues) contain scoped features, bugs, chores, and ideas.
- [GitHub Project](https://github.com/users/jc9-duck/projects/1) tracks status, priority, area, size, and milestone.
- Milestones group the work from foundation through the MVP and later capabilities.

Planning references such as `F-01` map to issues; the GitHub issue number is authoritative. Do not treat this README or `AGENTS.md` as a status board.

## Development tooling

Both OpenCode and Claude Code have been used during development. [`AGENTS.md`](AGENTS.md) is the shared guidance for either tool. OpenCode is optional for contributors: use OpenCode, Claude Code, another editor or agent, or no AI agent, and follow the same issue, branch, review, and verification rules.

Agent-related files are split between committed project configuration and local-only files:

| Path | Purpose | Shared or local |
| --- | --- | --- |
| `AGENTS.md` | Shared contributor and agent guidance | Committed/shared |
| `opencode.jsonc` | OpenCode development model and permission policy | Committed/shared |
| `.opencode/` | OpenCode agents, commands, skills, project configuration, and the retained `agent-push` script | Committed/shared |
| `.claude/settings.local.json` | Per-developer Claude Code overrides | Local only; ignored |
| `*.bak` files, including `opencode.jsonc.bak` | Editor or configuration backups | Local only; ignored |

No credentials are stored in the committed agent configuration. Provider authentication remains in each developer's local tool configuration or standard credential chain, outside this repository. Do not add tokens, AWS credentials, account-specific identifiers, or machine-specific paths to these files.

The current OpenCode workflow uses plain `git` and `gh` commands for routine work. `.opencode/scripts/agent-push` is the only retained wrapper because OpenCode denies raw `git push` and the wrapper enforces the single-feature-branch push path. The earlier commit, fetch, issue, PR, and Project-status wrappers were removed because neither the current OpenCode configuration nor its command documentation references them.

## Contributing

Start with an issue and follow the [contributing guide](CONTRIBUTING.md). Work happens on isolated branches with pull requests; agents may open PRs, but nothing merges to `main` without the repository owner's instruction.

Please also review the [Code of Conduct](CODE_OF_CONDUCT.md), [security policy](SECURITY.md), [threat model](docs/threat-model.md), and [security and IAM review](docs/security-review.md).

## License

This repository is licensed under the [MIT License](LICENSE). Models and other third-party components have their own license terms.