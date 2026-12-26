# Contributing to OpenChat

Thanks for your interest in OpenChat. This project is a proof of concept and educational artifact, and its scope is intentionally limited. Please read this guide before opening an issue or pull request.

## Current stage

OpenChat is being bootstrapped. The repository has a [web chat](src/web/README.md) with a small [API](src/api/README.md) behind it, and PR checks for repository hygiene, the web application, and OpenTofu formatting and validity. OpenTofu configuration exists under [`infra/`](infra/README.md), the remote-state bucket has been bootstrapped, and the demo shell is hosted at <https://openchat.jeffcooper.dev>. No backend resources are deployed. The repository does not yet contain a backend or deployment workflows. Do not assume a command or directory exists until it is present in the repository.

## Start with an issue

- Use [GitHub Issues](https://github.com/jc9-duck/openchat/issues) for features, bugs, chores, and ideas.
- Check the [GitHub Project](https://github.com/users/jc9-duck/projects/1) and existing issues before starting work.
- For a new idea, provide a short title and the idea or problem; motivation and links are optional. Ideas start in the Idea inbox and are triaged before becoming committed scope.
- For implementation work, wait until the issue has clear acceptance criteria and is ready to be worked on. Comment on the issue to coordinate before investing significant effort.

Security vulnerabilities should be reported privately as described in [SECURITY.md](SECURITY.md), not filed as public issues.

## Branch and worktree workflow

- Work from a scoped issue and create a dedicated branch in its own Git worktree based on the latest `main`. Use one worktree per feature and a session dedicated to it, in Claude Code or OpenCode; do not implement directly in the primary checkout.
- Suggested branch names include the planning reference when available: `feat/F-XX-short-description`, `fix/F-XX-short-description`, or `chore/F-XX-short-description`.
- Coding-agent sessions follow the session and tool handoff rules in [AGENTS.md](AGENTS.md). Keep the worktree for follow-up work, and let only one tool or session edit it at a time.
- After Jeff merges the PR, remove the feature worktree and delete the local feature branch. Never force-remove a worktree containing uncommitted or unmerged work.
- Keep the change focused on the issue. Do not mix unrelated refactoring, dependency upgrades, or scaffolding into the same PR.

## Pull requests

- Open a PR against `main`; do not push directly to `main`.
- Use a title that identifies the issue, such as `F-01: Initialize public repository baseline`.
- In the PR body, include:
  - A concise summary of the change.
  - Verification performed, with exact commands only when they exist and were actually run.
  - Test or QA evidence when available.
  - `Closes #<issue-number>`.
- Update documentation affected by the change in the same PR.
- The `repository-checks` workflow runs `bash .github/scripts/repository-checks.sh` against the PR. Run its no-argument form locally for repository-wide conflict-marker and shell-syntax checks. It does not build, lint, typecheck, test, or validate infrastructure.
- The `application-checks` workflow runs `npm ci`, lint, typecheck, tests, and the production build in `src/web`. Run the [same commands](src/web/README.md#commands) locally with Node.js 22 LTS.
- The `opentofu-checks` workflow runs the [credential-free OpenTofu checks](infra/README.md#credential-free-checks) against the PR. It does not use AWS credentials and does not plan or apply.
- Do not claim tests, builds, or deployments that were not run. The repository, application, and OpenTofu checks are the only automated gates; other verification may still require careful file review and issue-specific evidence.
- Only Jeff, the repository owner, decides when a PR merges. Agents merge only on Jeff's instruction or approval (see [AGENTS.md](AGENTS.md)). Contributors must not merge their own work, and nobody should treat automated review as a substitute for owner review.

## Quality and security expectations

- Follow existing repository style and the stable guidance in [AGENTS.md](AGENTS.md).
- Do not commit secrets, account-specific identifiers, generated credentials, local state, or build output.
- Preserve tenant isolation, least-privilege access, and safe handling of user data in any future application or infrastructure work.
- Be honest about limitations and trade-offs, especially for a proof of concept.

## Code of conduct

Participation in this project is governed by the [Code of Conduct](CODE_OF_CONDUCT.md).

## License

By contributing, you agree that your contributions will be licensed under the repository's [MIT License](LICENSE).