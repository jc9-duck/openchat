---
description: Deliver one scoped GitHub issue from a dedicated worktree through a PR, stopping at In review
subagent: false
---

Deliver exactly one scoped GitHub issue: $ARGUMENTS

If the argument is empty, ask for a GitHub issue number or URL and stop. Do not create a new issue from this command. If this session has already delivered a different feature, stop and ask for a fresh session.

## 1. Resolve scope

- Accept an issue number (`9`), `#9`, or a full issue URL. Read it with `gh issue view`, including labels, state, and acceptance criteria. Reject pull-request URLs.
- Read the root `AGENTS.md`, plus any approved-plan sections the user supplied. If none were supplied, record that rather than guessing a path.
- If the issue is a `type:idea`, lacks acceptance criteria, is closed, or has ambiguous scope, stop and ask for triage.
- Check for an existing branch or PR for the issue and resume it instead of duplicating it.

## 2. Isolate

- Work from the feature's dedicated worktree, never the primary checkout. If the session is not rooted in one, create it with `git worktree add ../openchat-worktrees/<slug> -b <branch> origin/main` and ask the user to resume the session from there.
- Branch names: `feat/F-XX-short-description`, `fix/...`, `chore/...`, or `docs/...` (use `feat/<issue-number>-...` when there is no planning reference).
- Do not start another feature in this session.

## 3. Implement and verify

- Make the change, update affected documentation, and keep the diff to the issue's scope. Do not touch `.opencode/**`, `opencode.json*`, or AWS-facing infrastructure settings unless the issue is an explicit Jeff-directed administration change.
- Run only checks that actually exist (see `AGENTS.md`) and record the exact commands and outcomes. For a risky change, you may ask the `tester` and `qa` agents for an independent view; both are optional.
- AWS credentials, `tofu plan`, and `tofu apply` belong to Jeff. If the issue needs them, stop and hand that step over.

## 4. Commit, push, open the PR

- Commit with `git commit -F tmp/commit-message.md` (or `-m`), push with `.opencode/scripts/agent-push <branch>`, and open the PR with `gh pr create --title ... --body-file tmp/pr-body.md`. Raw `git push` is denied.
- The PR title identifies the planning reference, for example `F-03: Bootstrap OpenTofu state`. The body has a summary, the verification actually performed, residual limitations, and `Closes #<issue>`.
- Update the issue or Project status with `gh` only when that is part of the issue.

## 5. Stop at In review

Return the PR URL, the verification performed, and residual risks. Do not merge. Agents have no merge path; Jeff merges in the GitHub UI.

For follow-up on the same feature, resume this session and worktree and rebuild state from the issue, branch, and PR.
