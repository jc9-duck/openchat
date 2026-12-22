# AGENTS.md

Stable guidance for OpenCode sessions working in OpenChat. Keep this file focused on durable project rules, not current feature status.

## Bootstrap status

**OpenChat is being bootstrapped.** At this stage the repository contains documentation, community files, standalone PR-review tooling, F-09 delivery-agent configuration under `.opencode/`, and a lightweight GitHub Actions repository-check workflow. The application, infrastructure, test framework, and application/infrastructure toolchains do not exist yet.

- Do not invent build, lint, format, typecheck, test, infrastructure, or deployment commands. The only implemented automated check command is `bash .github/scripts/repository-checks.sh` (optionally with `<base-sha> <head-sha>`), introduced by F-05; it is not an application build or test suite.
- Do not scaffold an application, install a toolchain, or add workflows unless the scoped issue explicitly requires it. F-05 Phase 1 is limited to repository checks; Phase 2 application gates and Phase 3 OpenTofu gates remain future work.
- Add real commands to this file only after the corresponding toolchain exists, and identify the issue that introduced it.
- Beyond the lightweight repository checks, verification means careful review of the actual changes and an honest report of what was and was not run.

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
- Put the verification actually performed in the PR description. Independent tester or QA output is optional and, when used, is attached to the PR.
- Agents may create branches, commits, pushes, and PRs, and comment on issues and PRs. **Agents never merge.** For the Solo MVP, Jeff merges each PR in the GitHub UI. There is no agent merge path: `gh pr merge`, `gh api` writes and GraphQL, and GitHub MCP merge tools are denied, and no approval prompt exists for them. Passing checks or an agent's recommendation is not merge authorization. Agents also do not push directly to `main` or approve production deployments.
- Agents must not bypass branch protection. An agent may configure or strengthen protection only when Jeff explicitly directs that repository-administration work; ordinary feature work must not weaken or remove it.

## OpenCode workflow and permissions

Permissions live in `opencode.jsonc` as one small shared policy (issue #88). They are a **guardrail, not a complete shell sandbox**: matching is text-based, so an arbitrary interpreter, script, or obfuscated command can evade it. GitHub branch protection and Jeff's review remain authoritative.

- **Agents.** The Build agent does the work: read, edit, search, local Git, commits, feature-branch push, and issue/PR/Project updates. Plan stays read-only (edits denied, writes not allowlisted). `.opencode/agents/` also defines optional `tester` and `qa` reviewers (review-oriented, no GitHub or Git writes) and the standalone `pr-reviewer`. There is no required multi-agent handoff.
- **Commands.** `/feature <issue>` delivers one scoped issue from a dedicated worktree through a PR and stops at `In review`. `/idea <idea>` files a lightweight `type:idea` issue in the Project `Idea inbox`.
- **Boundary.** Routine reads, edits, searches, and local Git inside the active worktree run without prompts. The approved scratch directory (`/tmp/openchat/`) and planning-artifact directory (`~/.opencode/plan`) are also allowed; shell commands that name an absolute or `~` path still ask. All other access outside the worktree is interactive: reads and edits both prompt. The edit deny rules in `opencode.jsonc` are a backstop; in live testing the prompt came first, so do not rely on a silent deny. Unlisted shell commands ask.
- **Always denied.** Anything under `~/.ssh` or `~/.aws`, GitHub CLI credentials, keychains, `.env` files (not `.env.example`), private keys, and OpenTofu state or `*.tfvars`; `sudo`, global package installs, shell-profile changes, and OS configuration commands; and compound shell composition (`;`, `&`, `|`, redirection, command substitution). Put long text in files under `tmp/` and use `git commit -F` and `gh ... --body-file`.
- **Push.** Raw `git push` is denied. Push a feature branch with `.opencode/scripts/agent-push <branch>`, which refuses `main`, force, wildcards, and multiple refspecs. A direct push command is not offered because wildcard rules cannot count arguments, so they cannot reliably tell one refspec from two. The wrapper uses `--no-verify`; server-side checks remain authoritative.
- **AWS.** Ordinary Build sessions must not receive AWS credentials and must not run AWS, deployment, or `tofu plan/apply/destroy` commands; those are denied. Jeff runs AWS SSO and `tofu plan`/`tofu apply` manually. Only credential-free `tofu fmt`, `tofu validate`, and `tofu init -backend=false` are allowed, and only once an `infra/` toolchain exists. Permissions cannot remove credentials already in the environment of the process that launched OpenCode.
- **Merges.** Agents never merge (see above). Jeff merges in the GitHub UI.
- **Wrappers.** The other `.opencode/scripts/agent-*` wrappers from the earlier workflow are no longer required or allowlisted and may be removed later. Use plain `git commit` and `gh` commands. `agent-push` is the only wrapper in the routine path.
- **Configuration changes.** Edits to `.opencode/**` and `opencode.json*` prompt, and agents must not make them during ordinary feature work. Changing permissions requires an explicitly scoped, Jeff-directed administration change.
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