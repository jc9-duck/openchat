# AGENTS.md

Stable guidance for OpenCode sessions working in OpenChat. Keep this file focused on durable project rules, not current feature status.

## Bootstrap status

**OpenChat is being bootstrapped.** At this stage the repository contains documentation, community files, standalone PR-review tooling, and F-09 delivery-agent configuration under `.opencode/`. The application, infrastructure, test framework, and CI/CD workflows do not exist yet.

- Do not invent build, lint, format, typecheck, test, infrastructure, or deployment commands.
- Do not scaffold an application, install a toolchain, or add workflows unless the scoped issue explicitly requires it.
- Add real commands to this file only after the corresponding toolchain exists, and identify the issue that introduced it.
- Until automated checks exist, verification means careful review of the actual changes and an honest report of what was and was not run.

## Project purpose

OpenChat is a public, open-source proof of concept and educational artifact showing how an individual can run a ChatGPT/Claude-style experience without relying on closed consumer AI products. It is not intended to become a commercial competitor.

The planned product is a desktop-first, responsive web chat application using open-weight models through Amazon Bedrock and a serverless AWS architecture. The MVP is limited to text chat for two approved demo identities, with explicit tenant isolation, per-user KMS encryption for stored messages, and a public, reviewable delivery process.

Stable design direction from the approved plan:

- TypeScript end to end; React, Vite, and assistant-ui for the web client.
- API Gateway REST response streaming to on-demand Node.js/TypeScript Lambda functions.
- Cognito with Apple and Google federation; no application-managed passwords.
- DynamoDB for conversation metadata and private S3 objects for message bodies.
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
- The browser must not receive direct access to DynamoDB, S3, KMS, or Bedrock; reads and writes go through the authorized backend.
- Do not log prompts, completions, tokens, or authorization headers by default when application logging is implemented.
- Preserve least-privilege IAM, tenant-isolation checks, and safe error handling in any future implementation. Do not weaken security checks to make work pass.
- Review third-party model licenses separately from this repository's MIT license. Bedrock availability alone does not make a model suitable for the catalog.
- Report vulnerabilities through the process in `SECURITY.md`, not through public issues.

## Repository conventions

- Keep changes limited to the scoped issue. Avoid drive-by refactors, formatting sweeps, or unrelated scaffolding.
- Follow the style of surrounding files. Do not introduce a package manager, framework, linter, test runner, or IaC structure without an issue that authorizes it.
- Planned top-level areas are `src/` for application code, `infra/` for OpenTofu, `config/` for reviewed configuration, `tests/` for tests, `docs/` for documentation and ADRs, `.github/` for repository automation, and `.opencode/` for agent workflows. Some of these directories may not exist until their issues are delivered.
- Keep public documentation accurate about what exists. Label planned behavior clearly and remove that label only when the capability is implemented.
- Do not commit generated files that can be reproduced from source, except where an issue explicitly requires a generated artifact.
- Use descriptive branches such as `chore/F-01-repository-baseline`, `feat/F-XX-short-description`, or `fix/F-XX-short-description`, using the planning reference when one exists.

## Session, branch, and PR workflow

- Use **one fresh OpenCode session per feature** and **one dedicated Git worktree per feature**, with its own branch created from the latest `main`. Do not implement features directly in the primary checkout. Start the session from the feature worktree root so this file is loaded.
- Create each feature worktree from the latest `main`, for example with `git worktree add <path> -b <branch> origin/main`. Keep the worktree and resume the same session for follow-up work on that feature rather than starting a new session or worktree for every prompt.
- Run independent features in parallel only when they use separate worktrees and do not contend for the same files or infrastructure.
- Treat the GitHub issue, branch, worktree, and pull request as durable state. Do not rely on session memory for continuity.
- Work from a GitHub issue with a stated scope. Every change follows the same path: create a feature worktree and branch from `main`, commit on that branch, push, open a PR, and merge through that PR. Never commit or push directly to `main`, including for documentation, chores, or hotfixes.
- After the PR is merged to `main`, remove the feature worktree and delete the local feature branch, for example with `git worktree remove <path>` followed by `git branch -d <branch>` from the primary checkout. Confirm there is no uncommitted or unmerged work before removal; never force-remove a worktree to discard work. Keep the worktree until the PR is merged and follow-up work is complete.
- GitHub `main` protection should require a pull request and block direct pushes, force pushes, and branch deletion. Protection enforces this workflow; it does not replace the requirement to follow it.
- PR titles should identify the planning reference, for example `F-01: Initialize public repository baseline`. PR bodies should include a summary, verification performed, and `Closes #<issue>`.
- Attach test evidence and QA findings to the PR.
- Agents may create branches, commits, pushes, and PRs; comment on issues and PRs; update Project status where permitted; and merge only under the human-in-the-loop rule below.
- **Human-in-the-loop (HITL) merges only.** Agents must never merge autonomously, push directly to `main`, or approve production deployments. An agent may merge a specific PR only when one of these conditions is met:
  - Jeff approves that specific merge through an interactive HITL permission prompt; or
  - Jeff's current prompt explicitly instructs the agent to merge that specific PR.
  Authorization is per-PR and per-action, never standing or inferred from a previous instruction. A general statement, passing checks, or TPM/QA acceptance is not merge authorization. Verify the PR is ready before merging. Without one of these explicit signals, leave the merge to Jeff.
  - `gh pr merge` is an interactive `ask` permission, not an allow. `Allow once` is the only valid HITL response. The project denies `experimental.permission.save`, so `Allow always` is unavailable and saved approvals are ignored. MCP merge tools remain hard-denied, so the only merge path is `gh pr merge <pr>`. HITL approval never authorizes `--admin`, `--auto`, branch-protection bypasses, or direct-main pushes.
- Agents must not bypass branch protection. An agent may configure or strengthen protection only when Jeff explicitly directs that repository-administration work; ordinary feature work must not weaken or remove it.

## Delivery agents and OpenCode workflow

- `.opencode/agents/` defines the TPM, developer, tester, and QA roles. `.opencode/commands/feature.md` and `.opencode/commands/idea.md` provide `/feature <issue>` and `/idea <idea>`.
- Start a feature with `/feature <issue>` in one fresh OpenCode session from its dedicated feature worktree root. Resume the same session for follow-up work; the issue, branch, worktree, and PR remain the durable record.
- `/feature` coordinates implementation, independent test evidence, QA findings, and TPM acceptance evidence. It stops at `In review`; it never merges autonomously and may merge only under the HITL rule above.
- `/idea` creates a lightweight `type:idea` issue and places it in the Project `Idea inbox`. It does not add acceptance criteria, priority, a branch, or committed scope.
- `opencode.jsonc` configures the development-session model and hard delivery guardrails. Amazon Ergo-1.0 is used through OpenCode where that Bedrock model is configured. This is a development-tool choice only and does not admit Ergo to OpenChat's runtime model catalog; catalog admission requires the separate license and suitability review.
- Permission model: read/glob/grep/edit remain governed by the base policy and per-agent rules so built-in read-only agents keep their denials. Root `agents` overrides keep the deny-all title/summary agents shell-denied and preserve explore's read-only external search and plan's plan-directory access. Shell defaults to `ask`; pre-allowed shell work is limited to read-only inspection (`pwd`, `ls`, `cat`, `head`, `tail`, `find`, `grep`, `rg`, `wc`, `file`, `stat`, `which`), routine project-local Git commands, and the GitHub CLI delivery commands. The boundary is the active Location/project worktree, whether that is the primary checkout or one of its registered worktrees: reads and edits inside it run without prompts, access to external directories is interactive, and edits to absolute external paths are hard-denied. Shell path arguments that are absolute, home-relative, parent-traversal, or use common path variables are hard-denied before the guarded Git/GitHub allowlists re-allow their own operations; literal dangerous options of `find`, `rg`, `wc`, and `file` are hard-denied, while quote/escape-split variants remain a residual text-matching limitation. Other shell commands, including system administration, package managers, and arbitrary interpreters, remain interactive; never use them to bypass a denial.
- Agent permission blocks matter: an agent-level `shell *` `ask` rule is evaluated after root allows, so each agent repeats the routine allowlist it needs. The TPM primary mode has the same read-only and routine Git/GitHub allowlist as other primary modes, but its edit-tool access remains limited to `tmp/*`, `gh pr merge` remains `ask`, and its subagent boundaries are unchanged. Developer, tester, and QA retain their role-specific edit boundaries; tester and QA keep their read-oriented Git/GitHub allowlists and keep `gh pr merge` denied.
- Feature pushes go through `.opencode/scripts/agent-push`, which validates the current branch and constructs one explicit non-`main` destination without force or wildcards. The wrapper uses `--no-verify` so repository hooks cannot augment that push; server-side checks remain authoritative. Agent permissions and policies must deny raw pushes, autonomous PR merges, PR reviews/self-approval, and common repository-administration bypasses. A PR merge requires one of the HITL signals above; saved or standing approval is not a substitute.
- Compound shell commands: the scanner evaluates each simple command in a pipeline or list separately, so a pipeline is permitted only when every segment is itself allowed; an unlisted segment remains interactive and a denied segment fails the command. Redirection, tee, and command substitution are hard-denied, as are literal pipe, redirection, and substitution characters in a command resource. These are guardrails, not a complete shell sandbox; quoting, escaping, and indirection can bypass text matching, so GitHub branch protection and Jeff's review remain authoritative.
- Agents must not edit `.opencode/**` or `opencode.json*` during ordinary feature work. Agent-configuration changes require an explicitly scoped, Jeff-directed administration change.
- QA reuses a repository PR-review skill and read-only reviewer agent when they exist rather than maintaining a duplicate review procedure.

## Verification expectations

- Review every changed file against the issue's acceptance criteria and the approved plan before opening a PR.
- Inspect the complete diff and repository status for accidental files, generated state, secrets, or account-specific identifiers.
- Run only commands that actually exist in the repository, and record exactly what was run. Never claim tests, builds, or deployments that did not happen.
- Once a test framework exists, derive tests from acceptance criteria, keep tenant-isolation and security cases explicit, and report failures with evidence rather than hiding them.
- QA review should cover behavior, security, accessibility, regression risk, and PR quality without silently expanding scope.

## Documentation expectations

- Update affected documentation in the same PR as the implementation. A feature is not complete if its public behavior, setup, or operational guidance is stale.
- Record significant architecture decisions as ADRs under `docs/adr/` once that structure is introduced.
- Keep `AGENTS.md` stable: project purpose, sources of truth, security rules, conventions, workflow, and verification expectations. Send changing scope and status to GitHub Issues/Projects.
- Document trade-offs, limitations, and cost implications honestly. Do not present a proof-of-concept control as a production guarantee.