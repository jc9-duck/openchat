---
description: Capture a lightweight idea as a GitHub issue in the Project Idea inbox without creating committed scope
agent: tpm
subagent: false
---

Capture this lightweight idea without turning it into committed scope: $ARGUMENTS

If the argument is empty, ask for a short title and the idea or problem. Optionally collect value/motivation and links or notes. Do not proceed until a title and idea are available.

## Rules

- Capture only: a short title, the idea or problem, optional value/motivation, and optional links or notes.
- Do not add acceptance criteria, priority, size, milestone, area labels, a branch, a PR, or an implementation plan.
- Do not triage, promote, close, or modify other issues. Ideas enter the Project's `Idea inbox`; they are not MVP commitments.
- Do not create junk or duplicate issues to test this workflow.

## 1. Check for an obvious duplicate

Search open `type:idea` issues using a few title keywords. Write the keywords to `tmp/idea-query.md` and run `.opencode/scripts/agent-issue-search tmp/idea-query.md type:idea`; delete the scratch file afterward.

If an obvious duplicate exists, show it to the user and ask whether to add a comment there instead. Create a new issue only when the user confirms it is distinct.

## 2. Create the idea issue

Create one issue with `gh issue create` using a short title, the `type:idea` label, and this body shape. Write the title to `tmp/idea-title.md` and the body to `tmp/idea-body.md`, then run `.opencode/scripts/agent-issue-create tmp/idea-title.md tmp/idea-body.md type:idea`; delete the scratch files after the issue is created.

```markdown
## Idea

<idea or problem>

## Value / motivation

<optional value, or "Not provided.">

## Notes / links

<optional notes or links, or "None.">

---

Captured with `/idea`. This is an uncommitted idea in the Idea inbox, not approved scope. Triage is required before it can become a feature.
```

Pass the title and search keywords through the wrapper's tmp/ files; the wrapper handles quoting and argv construction. Do not use `eval` or interpolate untrusted text into shell code. Capture the returned issue URL. If creation fails, report the failure and stop; do not retry with a different issue.

## 3. Add it to the Project Idea inbox

Run `.opencode/scripts/agent-project-status <issue-url> idea`. The wrapper fixes the OpenChat owner and Project, validates the URL, resolves the Status field and `Idea inbox` option, adds the issue if it is not already in the Project, and sets the status. Verify with `gh project item-list 1 --owner jc9-duck --format json`.

If Project tooling is unavailable or the wrapper fails, keep the issue and report exactly what succeeded and what must be done manually. Do not create a second issue or claim the item was added.

## 4. Return

Return only:

- Issue title and URL.
- Confirmation that it has `type:idea`.
- Project `Idea inbox` status, or the exact Project limitation.
- A reminder that triage is required before this becomes committed scope.

Do not start implementation, create a branch, or open a PR.