# AGENTS.md

Stable guidance for coding-agent sessions working in OpenChat, whether they use Claude Code or OpenCode. Unless a rule is labeled as specific to one tool, it applies to both. Keep this file focused on durable project rules, not current feature status.

## Bootstrap status

**OpenChat is being bootstrapped.** At this stage the repository contains documentation, community files, standalone PR-review tooling, F-09 delivery-agent configuration under `.opencode/`, GitHub Actions workflows for repository checks and OpenTofu checks, and the F-03 OpenTofu configuration under `infra/` (remote-state bootstrap, and a `dev` root holding the F-12 static frontend and the F-13 Cognito configuration), and the F-11 web shell under `src/web/` (React, Vite, TypeScript, assistant-ui, with Vitest tests), with F-15 browser sign-in in `src/web/src/auth/` (`oauth4webapi`), and the F-16/F-17 API functions under `src/api/` with their OpenTofu configuration (applied by the owner and live-tested on 2026-12-25). The F-29/F-30 streaming chat (one model from `config/model.json`, no saved history, a DynamoDB usage cap) is in the code under `src/api/`, `src/web/src/chat/`, and `infra/dev/chat.tf`; the owner deployed it and chatted on the live site on 2026-12-26. The #139 backend for opt-in saved conversations (`src/api/src/conversations/`, `infra/dev/conversations.tf`) is in the code and not yet applied; it has no UI. Jeff has bootstrapped the remote-state bucket; the static frontend is deployed at `openchat.jeffcooper.dev` (F-12), and apart from that API and Cognito sign-in no backend resources are deployed. It runs on the CloudFront Free plan with WAF. The owner has applied the F-13 Cognito user pool, app client, and Google provider. The owner has also applied the F-14 sign-up allowlist and login domain.

- Do not invent build, lint, format, typecheck, test, infrastructure, or deployment commands. The implemented commands are:
  - Repository checks (F-05): `bash .github/scripts/repository-checks.sh` (optionally with `<base-sha> <head-sha>`). Not an application build or test suite.
  - Web application (F-11), run from `src/web` with Node.js 22 LTS (22.13 or later): `npm ci`, `npm run dev`, `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`, `npm run preview`. The `application-checks` workflow (F-05 Phase 2) runs `npm ci`, lint, typecheck, test, and build on pull requests to `main`. There is no formatter or format check yet.
  - API functions (F-16), run from `src/api` with Node.js 22 LTS: `npm ci`, `npm run lint`, `npm run typecheck`, `npm test`, `npm run build`. The `application-checks` workflow runs them. `tests/live/api-smoke.sh`, `tests/live/chat-stream.sh`, and `tests/live/conversations-smoke.sh` call the deployed API and are for the owner; the second makes a billed model call.
  - Pre-sign-up allowlist tests (F-14): `node --test tests/infra/pre-sign-up.test.mjs`. The `opentofu-checks` workflow runs them.
  - OpenTofu 1.10 or later (F-03), credential-free: `tofu fmt -check -recursive infra`, and `tofu -chdir=<dir> init -backend=false` followed by `tofu -chdir=<dir> validate` for `infra/bootstrap` and `infra/dev`. The `opentofu-checks` workflow (F-05 Phase 3) runs them on pull requests to `main`.
- Do not install a toolchain or add workflows unless the scoped issue explicitly requires it. Do not install anything globally.
- Add real commands to this file only after the corresponding toolchain exists, and identify the issue that introduced it.
- The only deployment command is `bash infra/deploy.sh` (F-12). The repository owner runs it; agents do not (see Agent safety rules). Verify only with what exists, and report honestly what was and was not run.

## Project purpose

OpenChat is a public, open-source proof of concept and educational artifact showing how an individual can run a ChatGPT/Claude-style experience without relying on closed consumer AI products. It is not intended to become a commercial competitor.

The planned product is a desktop-first, responsive web chat application using open-weight models through Amazon Bedrock and a serverless AWS architecture. The MVP is limited to text chat for two approved demo identities, with explicit tenant isolation, conversations stored only when a user chooses, per-user KMS encryption for them, and a public, reviewable delivery process.

Stable design direction from the approved plan:

- TypeScript end to end; React, Vite, and assistant-ui for the web client.
- API Gateway REST response streaming to on-demand Node.js/TypeScript Lambda functions.
- Cognito with Google federation (Apple deferred until there is a paid membership); no application-managed passwords.
- For saved conversations only: DynamoDB entries and one versioned S3 object each ([ADR 0001](docs/adr/0001-zero-data-retention.md)).
- OpenTofu for infrastructure; GitHub Actions with OIDC to AWS for delivery.
- A curated model catalog limited to reviewed open-weight models.

These are planned capabilities, not claims that the corresponding files or resources already exist. Do not add architecture, services, or deployment paths that are not supported by the approved plan, a merged ADR, or a scoped issue.

## Sources of truth

1. **The scoped GitHub issue** defines the work, acceptance criteria, and boundaries for the current session.
2. **GitHub Issues and the [GitHub Project](https://github.com/users/jc9-duck/projects/1)** define current scope, priority, and status. Read them before starting work. Do not use this file as a frequently changing status board.
3. **The approved product and delivery plan**, when provided with the task, defines baseline architecture and backlog decisions. Changes to approved direction require Jeff's review.
4. **Merged documentation and ADRs** record implemented architecture and later decisions once those documents exist.
5. **The code and tests in the repository** describe what is actually implemented, which may be less than the plan.

If these sources conflict, stop and clarify rather than silently choosing a broader scope. Issue numbers, not planning references such as `F-01`, are authoritative for a task.

## Security rules

- Never commit secrets, credentials, tokens, private keys, AWS access keys, OAuth client secrets, `.env` files with real values, Terraform/OpenTofu state, or account-specific identifiers.
- Keep generated state, local configuration, dependency directories, build output, and coverage output out of commits.
- Use GitHub OIDC for AWS authentication when CI/CD is introduced. Do not add long-lived AWS access keys to source or repository secrets.
- Do not put AWS credentials, KMS key identifiers, OAuth secrets, or model-provider secrets in frontend code. Runtime frontend configuration must contain public settings only.
- Never trust a user ID, KMS key, or tenant identifier supplied by a browser. Derive identity from a validated Cognito token and resolve key mappings server-side.
- The browser must not receive direct access to DynamoDB, S3, KMS, or Bedrock; reads and writes go through the authorized backend. The one accepted exception is in ADR 0001: a user's own ID token can unlock that user's saved data.
- Saved conversations: the chat route never writes content; the conversations function's own role gets no data or key access (only the user's token unlocks it); never log titles, messages, or tokens.
- Do not log prompts, completions, tokens, or authorization headers. The chat function logs fixed codes only; never log an error object or message from Bedrock, which can quote the request.
- Every model call must pass the usage cap (`src/api/src/chat/usage.ts`) first, and the model is chosen only on the server, from `config/model.json`.
- Browser auth (F-15): keep access and ID tokens in memory and only the refresh token in `sessionStorage`; keep PKCE S256, `state`, and `nonce`; never show provider error text; do not loosen the site's Content Security Policy without review. See `src/web/README.md`.
- Preserve least-privilege IAM, tenant-isolation checks, and safe error handling in any future implementation. Do not weaken security checks to make work pass.
- Review third-party model licenses separately from this repository's MIT license. Bedrock availability alone does not make a model suitable for the catalog.
- Report vulnerabilities through the process in `SECURITY.md`, not through public issues.

## Well-Architected expectations

Apply the [AWS Well-Architected Framework](https://docs.aws.amazon.com/wellarchitected/latest/framework/welcome.html) proportionately to AWS-facing changes. This is engineering guidance for a proof of concept. It is **not** a certification, and no full AWS Well-Architected Tool review has been performed.

| Pillar | Expectation here |
| --- | --- |
| Operational excellence | Infrastructure as code, reviewed through PRs, with repeatable steps and documented manual ones |
| Security | See below |
| Reliability | Managed serverless services, explicit timeouts and error handling, protection against accidental deletion of state, data, and keys, and a stated recovery path |
| Performance efficiency | Managed services and on-demand capacity; cache static assets; measure before tuning |
| Cost optimization | No always-on resources; record new cost drivers in [`docs/cost.md`](docs/cost.md) before deployment |
| Sustainability | Scale to zero, keep only needed data and logs, and do not add idle environments |

**Security Pillar.** Every future AWS change must address, or say why it does not apply:

- Identity: least-privilege IAM, no long-lived access keys, GitHub OIDC for CI.
- Data: encryption in transit and at rest, S3 Block Public Access, private origins only, explicit KMS key policies.
- Tenant isolation: identity from validated tokens only, with tests.
- Edge and application: TLS, security response headers, input validation, safe errors.
- Detection: an explicit log retention period and an audit trail, without logging prompts, completions, or tokens.
- Recovery: how to revoke access, rotate secrets, and respond to an incident or leaked value.

In the PR for an AWS-facing change, record the security and reliability decisions and any new cost driver.

## Repository conventions

- Keep changes limited to the scoped issue. Avoid drive-by refactors, formatting sweeps, or unrelated scaffolding.
- Follow the style of surrounding files. Do not introduce a package manager, framework, linter, test runner, or IaC structure without an issue that authorizes it.
- Planned top-level areas are `src/` for application code, `infra/` for OpenTofu, `config/` for reviewed configuration, `tests/` for tests, `docs/` for documentation and ADRs, `.github/` for repository automation, and `.opencode/` for agent workflows. Some of these directories may not exist until their issues are delivered.
- Keep public documentation accurate about what exists. Label planned behavior clearly and remove that label only when the capability is implemented.
- Do not commit generated files that can be reproduced from source, except where an issue explicitly requires a generated artifact.
- Use descriptive branches such as `chore/F-01-repository-baseline`, `feat/F-XX-short-description`, or `fix/F-XX-short-description`, using the planning reference when one exists.

## Session, branch, and PR workflow

These rules apply to Claude Code and OpenCode alike.

- Use **one dedicated Git worktree and branch per feature**, created from the latest `main`. Do not implement features directly in the primary checkout.
- Use a session dedicated to that one feature. Start it fresh, from the feature worktree root, and resume it for follow-up work in the same tool rather than starting a new one for every prompt. Read this file before doing anything else; do not assume the tool loaded it automatically.
- Create each feature worktree from the latest `main`, for example with `git fetch origin` followed by `git worktree add <path> -b <branch> origin/main`. Keep the worktree for follow-up work on that feature.
- Run independent features in parallel only when they use separate worktrees and do not contend for the same files or infrastructure.
- Treat the GitHub issue, branch, worktree, pull request, and handoff comments as durable state. Do not rely on session memory for continuity.
- Work from a GitHub issue with a stated scope. Every change follows the same path: create a feature worktree and branch from `main`, commit on that branch, push, open a PR, and merge through that PR. Never commit or push directly to `main`, including for documentation, chores, or hotfixes.
- After the PR is merged to `main`, remove the feature worktree and delete the local feature branch, for example with `git worktree remove <path>` followed by `git branch -d <branch>` from the primary checkout. Confirm there is no uncommitted or unmerged work before removal; never force-remove a worktree to discard work. Keep the worktree until the PR is merged and follow-up work is complete.
- GitHub `main` protection should require a pull request and block direct pushes, force pushes, and branch deletion. Protection enforces this workflow; it does not replace the requirement to follow it.
- PR titles should identify the planning reference, for example `F-01: Initialize public repository baseline`. PR bodies should include a summary, verification performed, and `Closes #<issue>`.
- Put the verification actually performed in the PR description. Independent tester or QA output is optional and, when used, is attached to the PR.
- Agents may create branches, commits, pushes, and PRs, and comment on issues and PRs. **Agents never merge without Jeff's instruction.** An agent may merge a PR only when Jeff tells it to, or when it asks to merge and Jeff says yes. That approval covers the PR in question, not later ones. Before merging, confirm the PR is mergeable and its checks pass, and report if not. Without that approval, do not merge by any route, including `gh pr merge`, `gh api` writes or GraphQL, GitHub MCP merge tools, or auto-merge. Local merges pushed to `main` are never allowed. Passing checks or an agent's recommendation is not merge authorization. Agents also do not approve production deployments.
- Agents must not bypass branch protection. An agent may configure or strengthen protection only when Jeff explicitly directs that repository-administration work; ordinary feature work must not weaken or remove it.

## Agent safety rules

These rules apply to Claude Code and OpenCode alike, in addition to the security rules above.

- **Push.** Push only the current feature branch, by name, to the matching branch on `origin`. Never push `main`, force-push, push multiple refs or wildcards, or delete remote branches.
- **AWS.** Ordinary sessions must not receive AWS credentials and must not run AWS or deployment commands, including `tofu` or `terraform` plan, apply, or destroy. Jeff runs AWS SSO, `tofu plan`, and `tofu apply` manually. Only credential-free `tofu fmt`, `tofu validate`, and `tofu init -backend=false` are allowed, and only once an `infra/` toolchain exists. Do not start a session from an environment that holds AWS credentials.
- **Credentials and secrets.** Do not read, copy, print, or modify anything under `~/.ssh` or `~/.aws`, GitHub CLI credentials or tokens, keychains, `.netrc` or Git credential files, `.env` files (`.env.example` is fine), private keys, or OpenTofu state and `*.tfvars` (`*.tfvars.example` is fine).
- **Host and other projects.** Stay inside the active worktree and the session's scratch directory, apart from the Git operations that create or remove feature worktrees. Do not read or change unrelated projects or other host files without Jeff's explicit approval. Do not use `sudo`, install packages globally, or change shell profiles, global Git configuration, or OS settings.
- **Tool configuration.** Do not edit `.opencode/**`, `opencode.json*`, `.claude/**`, or other agent permission settings during ordinary feature work. Changing permissions requires an explicitly scoped, Jeff-directed administration change.

## Tool handoff

Claude Code and OpenCode may be used alternately on the same feature.

- The issue, branch, pull request, and handoff comment are the durable state. A tool's chat history, memory, and task list do not carry over.
- **Only one tool or session edits a worktree at a time.** Finish or stop the current session before another one starts editing.
- Before switching tools, post a comment on the issue or PR recording: completed work, verification performed (exact commands and results), remaining work, and blockers. State any uncommitted or unpushed changes and where the worktree is.
- The incoming tool reads the issue, PR, and handoff comment, then inspects the actual state before editing: `git status`, uncommitted changes, the diff from `origin/main`, and recent commits. If the comment and the repository disagree, trust the repository for what exists, and ask Jeff if the intent is unclear.

## How the rules are enforced

- **`opencode.jsonc` permissions apply only to OpenCode.** Claude Code does not read that file and is not technically constrained by it, including its denies for AWS, secrets, pushes, and merges.
- This repository has no Claude Code settings. Claude Code must therefore follow the equivalent safety rules in this file by instruction, unless separate Claude Code settings are added. A command that Claude Code's own permission mode would allow is not thereby permitted by these rules.
- GitHub branch protection and Jeff's review remain authoritative for both tools.

## OpenCode-specific workflow and permissions

Everything in this section describes OpenCode only.

Permissions live in `opencode.jsonc` as one small shared policy (issue #88). They are a **guardrail, not a complete shell sandbox**: matching is text-based, so an arbitrary interpreter, script, or obfuscated command can evade it.

- **Agents.** The Build agent does the work: read, edit, search, local Git, commits, feature-branch push, and issue/PR/Project updates. Plan stays read-only (edits denied, writes not allowlisted). `.opencode/agents/` also defines optional `tester` and `qa` reviewers (review-oriented, no GitHub or Git writes) and the standalone `pr-reviewer`. There is no required multi-agent handoff.
- **Commands.** `/feature <issue>` delivers one scoped issue from a dedicated worktree through a PR and stops at `In review`. `/idea <idea>` files a lightweight `type:idea` issue in the Project `Idea inbox`.
- **Boundary.** Routine reads, edits, searches, and local Git inside the active worktree run without prompts. The approved scratch directory (`/tmp/openchat/`) and planning-artifact directory (`~/.opencode/plan`) are also allowed; shell commands that name an absolute or `~` path still ask, apart from the exceptions below. The sibling worktrees directory is readable (see **Sibling worktrees**). All other access outside the worktree is interactive: reads and edits both prompt. The edit deny rules in `opencode.jsonc` are a backstop; in live testing the prompt came first, so do not rely on a silent deny. Unlisted shell commands ask.
- **Always denied.** Anything under `~/.ssh` or `~/.aws`, GitHub CLI credentials, keychains, `.env` files (not `.env.example`), private keys, and OpenTofu state or `*.tfvars`; `sudo`, global package installs, shell-profile changes, and OS configuration commands; and `opencode service get` in any form that can print the server password or stored tokens (bare, `env`, `password`, or with flags); compound shell composition (`;`, `&`, `|`, redirection, command substitution). Put long text in files under `tmp/` and use `git commit -F` and `gh ... --body-file`.
- **Routine reads.** Read-only Git and GitHub inspection and a few text utilities run without prompts in every agent. Options that write or run other programs (`--output`, `--ext-diff`, `--textconv`, `--exec`, `cat-file --filters`) stay denied or ask.
- **OpenCode API.** Only these diagnostic reads are allowed: `opencode api get` for `/api/info`, `/api/session`, `/api/session/*`, `/api/permission/request`, `/api/permission/saved`, `/api/agent*`, and `/api/worktree`, plus `opencode service status` and `opencode service get`. There is no `opencode api get *`, because other routes expose credentials (`/api/credential`) and arbitrary files (`/api/fs/read/*`). Extra arguments, flags such as `--server`, quoting, and `..` or `%` in the route ask. The `/api/session/*` routes can show transcripts from any local session, including other projects.
- **Sibling worktrees.** Agents may read and list `/Volumes/T7/DEV/openchat-worktrees`, and run `ls` and `git -C <worktree> status|diff|log|rev-parse` there. Other shell commands that name an absolute path still ask: text rules cannot tell which paths such a command will read or write. Edit-tool writes to a sibling are denied. **Limitation:** a shell command whose working directory is set to a sibling is matched on its text alone, so a relative command that Build allows (for example `rm <file>`) runs there without a prompt. Do not point a shell working directory at another worktree to change it.
- **Stale worktrees.** A worktree carries the `opencode.jsonc` of its own branch, so an old one may prompt or allow differently from `main`. Do not reuse it for new work.
- **Build and test.** Build runs `npm ci`, `npm run lint|typecheck|build`, `npm test` (set the shell working directory to `src/web`), the repository checks, and `tofu -chdir=infra/<bootstrap|dev> init -backend=false|validate` without prompts. These execute repository code, and `npm ci` runs package install scripts, outside what these rules can inspect.
- **Discarding work.** In Build, forms that can lose uncommitted or unmerged work ask: `git restore` (except `--staged`), `git checkout` of paths or with `-f`/`-B`, `git switch` with `-f`/`-C`/`--discard-changes`, forced branch deletion or move, `git stash drop|clear`, forced `git rm` or `git worktree remove`, `git reset --hard`, and recursive `rm`.
- **Push.** In OpenCode, raw `git push` is denied. Push a feature branch with `.opencode/scripts/agent-push <branch>`, which refuses `main`, force, wildcards, and multiple refspecs. A direct push command is not offered because wildcard rules cannot count arguments, so they cannot reliably tell one refspec from two. The wrapper uses `--no-verify`; server-side checks remain authoritative.
- **AWS and merges.** AWS, deployment, and `tofu plan/apply/destroy` commands are denied, as are `gh pr merge`, `gh api` writes and GraphQL, and GitHub MCP merge tools; no approval prompt exists for them. So even with Jeff's instruction, OpenCode cannot merge; Jeff merges in the GitHub UI or uses a tool that can. Permissions cannot remove credentials already in the environment of the process that launched OpenCode. AWS MCP tools are covered separately, below.
- **AWS MCP.** These rules match tools from an MCP server named `aws-mcp` only. The repository does not configure that server or supply credentials for it.
  - Allowed without a prompt, because they only read: `search_documentation`, `read_documentation`, `list_regions`, `get_regional_availability`, `retrieve_skill`, and `get_tasks` (each prefixed `aws-mcp_aws___`).
  - `run_script` asks: it runs arbitrary boto3 code, so its tool name cannot show whether a call reads or writes. Allowing it without a prompt would first require the server to use a read-only IAM role, so that AWS itself refuses writes.
  - `get_presigned_url` asks: it can create S3 `PUT` URLs, which permit uploads.
  - Any other or newly added `aws-mcp` tool asks. `explore` is denied all of them. Running OpenCode with `--auto` approves the tools that ask.
  - These permissions do not technically constrain Claude Code, which follows the AWS rule under "Agent safety rules" by instruction.
- **Wrappers.** Use plain `git commit` and `gh` commands. `agent-push` is the only remaining wrapper; the obsolete commit, fetch, issue, PR, and Project-status wrappers from the earlier workflow have been removed because they are no longer required or allowlisted.
- **Configuration changes.** Edits to `.opencode/**` and `opencode.json*` prompt.
- `opencode.jsonc` also sets the development-session model (Amazon Ergo-1.0 through Bedrock where configured). This is a development-tool choice only and does not admit Ergo to OpenChat's runtime model catalog; catalog admission requires the separate license and suitability review.

## Verification expectations

- Review every changed file against the issue's acceptance criteria and the approved plan before opening a PR.
- Inspect the complete diff and repository status for accidental files, generated state, secrets, or account-specific identifiers.
- Run only commands that actually exist in the repository, and record exactly what was run. Never claim tests, builds, or deployments that did not happen.
- Once a test framework exists, derive tests from acceptance criteria, keep tenant-isolation and security cases explicit, and report failures with evidence rather than hiding them.
- Optional QA review should cover behavior, security, accessibility, regression risk, and PR quality without silently expanding scope.

## Documentation expectations

- Update affected documentation in the same PR as the implementation. A feature is not complete if its public behavior, setup, or operational guidance is stale.
- Record significant architecture decisions as ADRs under `docs/adr/` once that structure is introduced.
- Keep `AGENTS.md` stable: project purpose, sources of truth, security rules, conventions, workflow, and verification expectations. Send changing scope and status to GitHub Issues/Projects.
- Document trade-offs, limitations, and cost implications honestly. Do not present a proof-of-concept control as a production guarantee.