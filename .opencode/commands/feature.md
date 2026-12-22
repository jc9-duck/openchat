---
description: Deliver one scoped GitHub issue through TPM, developer, tester, and QA handoffs with evidence and HITL-gated merge
agent: tpm
subagent: false
---

Deliver exactly one scoped GitHub issue: $ARGUMENTS

If the argument is empty, ask for a GitHub issue number or URL and stop. Do not create a new issue from this command.

This command runs in the current session. That session must be the one fresh OpenCode session for this feature. Do not start a new session for each handoff or follow-up. If this session has already delivered a different feature, stop and ask the user to start a fresh session.

## 1. Resolve scope and guidance

- Accept an issue number (`9`), `#9`, or a full issue URL. If given a planning reference such as `F-09`, write it to `tmp/issue-query.md` and run `.opencode/scripts/agent-issue-search tmp/issue-query.md`; use it only when exactly one issue matches. Delete the scratch file afterward.
- Read the issue with `gh issue view`, including its title, body, labels, milestone, state, and acceptance criteria. Reject pull-request URLs.
- Read the root `AGENTS.md`. Read the approved plan sections supplied by the user when available; if no plan is supplied, record that limitation rather than guessing a local path or inventing scope.
- If the issue is a `type:idea`, lacks acceptance criteria, is closed, or has ambiguous scope, stop and ask for triage. Do not turn an idea into committed scope from `/feature`.
- Read any existing branch, PR, comments, and checks for the issue. If work already exists, resume it instead of creating a duplicate branch or PR.

## 2. Establish isolation and durable state

- Confirm the repository from `gh repo view --json nameWithOwner`; do not assume another repository.
- Fetch `origin` with `.opencode/scripts/agent-fetch`. Create one branch from the latest `origin/main`, using `feat/F-XX-short-description`, `fix/...`, `chore/...`, or `docs/...` as appropriate. If there is no planning reference, use `feat/<issue-number>-short-description`.
- Always create or reuse the feature's dedicated worktree; never implement in the primary checkout. If the current checkout is already this feature's dedicated worktree, reuse it. Otherwise create `../openchat-worktrees/<issue>-<slug>` with `git worktree add <path> -b <branch> origin/main` (or reuse the existing worktree for this branch) and run all work from that worktree root. Do not switch the primary checkout to the feature branch.
- If the session is not already rooted at that worktree, stop after creating or locating it and ask the user to resume this same session from the worktree root (for example, `opencode --session <session-id>` from that directory). If the branch exists but its worktree does not, create it with `git worktree add <path> <branch>` before resuming. Do not implement in the primary checkout.
- Do not start another feature in this session. Parallel features require separate user-requested sessions and worktrees with no shared files or infrastructure.
- Move the issue's Project item to `In progress` when it is currently in `Backlog` or `Ready` and Project tooling is available. Run `.opencode/scripts/agent-project-status <issue-url> in-progress`; the wrapper fixes the OpenChat owner/Project and resolves the Project, field, option, and item IDs.
- Keep the issue, branch, worktree, and PR as the durable record. On follow-up, resume this same session and worktree and reconstruct state from those artifacts rather than relying on memory.

## 3. Coordinate implementation

Delegate to the `developer` subagent with a complete scope packet:

- Issue number, URL, acceptance criteria, and non-goals.
- Branch/worktree and base `main` commit.
- Relevant `AGENTS.md` and approved-plan constraints.
- Documentation and test expectations.
- Required evidence: branch, commits, PR URL, changed files, exact commands and outcomes, documentation updates, and limitations.

The developer implements, updates docs/tests, writes the commit message to `tmp/commit-message.md` and commits with `.opencode/scripts/agent-commit tmp/commit-message.md`, pushes through `.opencode/scripts/agent-push <branch>` (raw `git push` is denied by policy), and opens a PR titled `<F-XX>: <issue title>` by writing `tmp/pr-title.md` and `tmp/pr-body.md` and running `.opencode/scripts/agent-pr-create tmp/pr-title.md tmp/pr-body.md` with a summary, verification, and `Closes #<issue>`. The developer must not merge autonomously or approve; a merge requires the HITL rule. Delete the scratch files after use.

If the developer reports missing or ambiguous scope, resolve it with the user before proceeding. If the developer returns without a PR, send the work back.

## 4. Coordinate independent test evidence

Delegate to the `tester` subagent with the issue, acceptance criteria, PR/branch, and developer evidence. Require:

- Checks derived independently from acceptance criteria, including negative, security, and tenant-isolation cases where applicable.
- Exact commands actually run and outcomes.
- Failures with file/line references, expected versus actual behavior, and reproduction steps.
- Retest evidence after fixes.
- A clear statement of checks that could not run because the repository has no toolchain yet.

Attach the tester's evidence block to the PR by writing `tmp/tester-evidence.md` and running `.opencode/scripts/agent-pr-comment <pr> tmp/tester-evidence.md`; delete the scratch file afterward. If the tester finds failures, return them to the developer with the evidence, then retest after the fix.

## 5. Coordinate QA findings

Delegate to the `qa` subagent with the issue, acceptance criteria, PR, and test evidence. Require review of behavior, security, accessibility, regression risk, test coverage, documentation, and PR quality.

If the repository provides the `pr-review` skill and `pr-reviewer` subagent, QA uses that read-only path rather than a duplicate review checklist. Attach the resulting QA report by writing `tmp/qa-report.md` and running `.opencode/scripts/agent-pr-comment <pr> tmp/qa-report.md`; delete the scratch file afterward. Return confirmed findings to the developer, then request a focused re-review after fixes.

## 6. TPM acceptance and handoff to Jeff

Before recommending acceptance:

- Review the complete diff and repository status for accidental files, generated state, secrets, and account-specific identifiers.
- Confirm ordinary feature diffs contain no `.opencode/**`, `opencode.json`, or `opencode.jsonc` changes. If they do and the issue is not an explicitly Jeff-directed agent-configuration administration change, stop and escalate instead of recommending acceptance.
- Confirm every acceptance criterion is verified, or explicitly mark it unverified/not applicable with a reason. Do not claim unrun tests, builds, or deployments.
- Confirm test evidence and QA findings are attached to the PR, and affected documentation is updated in the same PR.
- Confirm the PR body contains a summary, verification performed, and `Closes #<issue>`.

Then:

1. Move the Project item to `In review` with `.opencode/scripts/agent-project-status <issue-url> in-review` and the issue planning status to `In review` when tooling permits. Do not mark `Done`.
2. Add a PR comment headed `## TPM acceptance evidence` by writing `tmp/tpm-acceptance.md` and running `.opencode/scripts/agent-pr-comment <pr> tmp/tpm-acceptance.md`; delete the scratch file afterward. Include:
   - Acceptance-criteria checklist and evidence links.
   - Implementation/branch/PR summary.
   - Test evidence summary.
   - QA findings and their resolution status.
   - Residual risks and anything not verified.
   - `TPM recommends Jeff review. Merge only under the AGENTS.md HITL rule; otherwise only Jeff merges.`
3. Return the PR URL, exact verification performed, residual risks, and the default next step: Jeff reviews. If Jeff's current prompt explicitly instructs the agent to merge that specific PR, or Jeff approves that specific merge through the interactive permission prompt, the TPM may verify readiness and run `gh pr merge <pr>`. Never use `--admin`, `--auto`, a saved/standing approval, an MCP merge tool, or an inferred instruction.

## 7. Follow-up work

For later prompts on the same feature, resume this same session and worktree. Read the issue, branch, worktree, PR, comments, and checks first, continue the existing handoff, and keep all new evidence on the same PR. Start a fresh session and worktree only for a different feature.
