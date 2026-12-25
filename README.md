# OpenChat

OpenChat is a public, open-source reference implementation for running a ChatGPT/Claude-style chat experience without depending on closed consumer AI products.

**Status: proof of concept, UI shell only.** The shell is live at <https://openchat.jeffcooper.dev>. It is a responsive chat layout in [`src/web/`](src/web/README.md) running on labeled demo data. It has no chat backend, message storage, or model connection. A small authenticated API (health and identity, F-16 and F-17) from [`src/api/`](src/api/README.md) and [`infra/`](infra/README.md#base-api-f-16-f-17) is deployed. The site requires Google sign-in (F-15). OpenTofu configuration for remote state and for hosting the static frontend exists under [`infra/`](infra/README.md). The remote-state bucket, the static frontend, and the base API are deployed; no chat backend resources are. The frontend runs on the CloudFront Free plan with AWS WAF. The Cognito user pool and Google provider are deployed (F-13); the two-user sign-up allowlist and login page (F-14) are deployed. Apart from static hosting, the architecture below is planned. GitHub Actions workflows check pull requests (repository hygiene, web and API lint, typecheck, tests and build, and OpenTofu formatting and validity); there are no deployment pipelines.

To run the shell with Node.js 22 LTS (22.13 or later):

```sh
cd src/web
npm ci
npm run dev
```

The chat shell requires sign-in, so a local run needs the three [public sign-in settings](src/web/README.md#sign-in-settings) and an approved account. Without them the app shows that sign-in isn't set up; tests run without them.

The public address is <https://openchat.jeffcooper.dev>. It serves the demo shell only, behind sign-in. See the [cost inventory](docs/cost.md).

## Vision

OpenChat is an educational artifact, not a commercial competitor. It is intended to demonstrate:

- A polished, desktop-first chat experience that remains usable in mobile browsers.
- Open-weight models served through Amazon Bedrock, admitted through an explicit license and suitability review.
- A serverless AWS architecture that can scale to zero where practical.
- Multi-user isolation with Amazon Cognito and no application-managed passwords.
- A concrete two-user encryption demonstration using separate AWS KMS customer-managed keys.
- Infrastructure as code using open-source tooling.
- A public delivery process using GitHub Projects, issues, pull requests, and AI-assisted OpenCode sessions with optional tester and QA review.
- Small, reviewable, demonstrable feature increments, with decisions, trade-offs, and limitations documented along the way.

The first release is intentionally bounded: responsive text chat for two approved demo identities, with classic chat behaviors such as stop, copy, automatic titles, and last-response regeneration. Native applications, arbitrary tools, file uploads, RAG, image generation, and public self-service registration are outside the initial MVP.

## Current status

The repository is in its bootstrap phase:

- The approved product and delivery plan defines the initial architecture and backlog.
- F-01 establishes this README, community files, repository guidance, and baseline ignore rules.
- F-05 adds repository, application (Phase 2), and credential-free OpenTofu (Phase 3) PR checks. Deployment pipelines are delivered by later issues.
- F-11 adds the [web shell](src/web/README.md) with demo data.
- F-12 adds the static frontend infrastructure to the `dev` root; the owner deployed it on 2026-12-22. A follow-up moved it to the CloudFront Free plan with WAF, applied the same day.
- F-13 adds [Cognito configuration](infra/README.md#sign-in-f-13-cognito-with-google-apple-optional) for Google sign-in (Apple is optional and deferred), applied by the owner. F-14 adds the two-user sign-up allowlist and the login domain, also applied.
- F-15 adds [browser sign-in, sign-out, and session restore](src/web/README.md#authentication) and a tighter Content Security Policy. It is deployed.
- F-16 and F-17 add the [base API](infra/README.md#base-api-f-16-f-17): a health route and a Cognito-protected identity route. Deployed and live-tested on 2026-12-25.
- F-03 adds the OpenTofu state bootstrap and `dev` root; see the [OpenTofu runbook](infra/README.md) for the manual steps and credential-free checks. The remote-state bucket has been bootstrapped.
- The automated PR checks are `bash .github/scripts/repository-checks.sh`, the [web application commands](src/web/README.md#commands), and the OpenTofu checks in the [runbook](infra/README.md#credential-free-checks). None deploys anything; do not infer additional commands from the planned architecture.

## Some setup is by hand

Infrastructure as code does not cover everything. Expect to do a few one-time steps in web consoles:

- **Google sign-in:** you create the consent screen and the web OAuth client in Google Cloud. We found no OpenTofu resource for them.
- **Apple sign-in** (optional, paid membership): you create the identifiers and key in the Apple Developer portal.
- **Amazon Bedrock:** depending on the model, you may have to accept a license or AWS Marketplace agreement, or submit a use-case form, before first use. See [model access](https://docs.aws.amazon.com/bedrock/latest/userguide/model-access.html).

This is not a click-by-click guide, because these screens change. Follow each provider's current documentation, and see the [OpenTofu runbook](infra/README.md) for the values OpenChat needs.

## Planned architecture

This is the target design, subject to verification and architecture decision records as implementation proceeds. It is **not** a description of running infrastructure.

![Target architecture diagram: browser and Apple/Google identity providers connect to planned AWS edge and identity services; API Gateway and Lambda reach private DynamoDB, S3 message storage, two demo KMS CMKs, and Bedrock. A GitHub Actions OIDC delivery boundary shows the planned deployment role and OpenTofu state. The browser receives no AWS credentials and has no direct access to DynamoDB, S3, KMS, or Bedrock.](docs/architecture/target.svg)

*Target / planned — not deployed.* The diagram is a reviewed MVP design, not an inventory of running infrastructure. See the [architecture diagrams](docs/architecture/README.md) for editable sources, accessible text alternatives, icon-attribution notes, and the separate verified as-implemented view.

| Area | Planned approach |
| --- | --- |
| Web client | React, Vite, TypeScript, and assistant-ui, with locally owned components |
| API and compute | Amazon API Gateway REST API with response streaming to on-demand AWS Lambda functions running Node.js/TypeScript |
| Identity | Cognito user pool with Apple and Google federation, authorization code flow with PKCE, and an allowlist for two approved demo identities |
| Data | DynamoDB on-demand for conversation metadata; private S3 objects for message bodies |
| Encryption | A separate KMS customer-managed key per demo user for message writes, with key policies and audit evidence |
| Model access | Amazon Bedrock Converse/ConverseStream and a reviewed open-weight model catalog |
| Frontend hosting | Private S3 origin behind CloudFront with Origin Access Control and AWS WAF |
| Infrastructure | OpenTofu with Terraform-compatible HCL |
| Delivery | GitHub Actions using OIDC to AWS; no long-lived AWS access keys |

Important boundaries in the planned design:

- The browser receives no AWS credentials and has no direct access to DynamoDB, S3, KMS, or Bedrock.
- The backend derives tenant identity from a validated Cognito token, never from a browser-supplied user ID.
- Two customer-managed keys demonstrate key separation and auditability; they do not protect against a fully compromised backend and are not presented as a large-scale design.
- Third-party models retain their own licenses; the repository's MIT license does not relicense them.

## Where work is tracked

GitHub is the source of truth for current scope and status:

- [GitHub Issues](https://github.com/jc9-duck/openchat/issues) contain scoped features, bugs, chores, and ideas.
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

Please also review the [Code of Conduct](CODE_OF_CONDUCT.md) and [security policy](SECURITY.md).

## License

This repository is licensed under the [MIT License](LICENSE). Models and other third-party components have their own license terms.