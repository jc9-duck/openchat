# PR Review Checklist and Severity Rubric

Use this reference after loading the `pr-review` skill. It supplements the required procedure; it does not relax the read-only boundary.

## Contents

- Review dimensions
- Severity rubric
- Finding classification
- Evidence quality
- Output discipline

## Review dimensions

### Correctness and scope

- Does the change satisfy the scoped issue's acceptance criteria without implementing excluded work?
- Are empty, malformed, duplicate, boundary, and failure inputs handled?
- Are error paths honest about partial success, especially streaming, retries, and persistence?
- Do names, comments, docs, and tests describe the same behavior the code implements?
- Are new configuration values validated, bounded, and safe by default?
- Does the change introduce behavior the issue did not authorize?

### Security

- Are credentials, tokens, account IDs, key ARNs, OAuth secrets, and `.env` values absent from source and logs?
- Is identity derived from validated server-side claims rather than request bodies, headers, or client-supplied IDs?
- Are IAM, resource policies, CORS, CSP, and workflow permissions least privilege for the change?
- Are query, command, HTML, Markdown, URL, and template inputs handled safely?
- Are untrusted model/tool/PR inputs kept separate from privileged instructions and actions?
- Are sensitive values redacted from errors and logs?
- Does a GitHub Actions change expose credentials to forks or untrusted code? (This repository may not have workflows yet; do not require one.)

### Tenant isolation

- Does every conversation, message, key-mapping, and object access begin with the authenticated caller's scope?
- Can a caller change IDs, prefixes, key IDs, or request bodies to reach another user's data?
- Are server-side key mappings used instead of client-supplied KMS keys?
- Do tests cover both metadata and stored content, including cross-user read, write, stream, and delete attempts where those operations exist?

### Regression risk

- What existing behavior shares the changed code path?
- Are ordering, pagination, idempotency, concurrency, timeout, retry, and cleanup semantics preserved?
- Could a failure leave misleading successful state, orphaned data, or unbounded cost?
- Are backwards compatibility and migration/rollback implications addressed where relevant?

### Accessibility and responsive behavior

- Are controls semantic, named, keyboard reachable, and visibly focused?
- Are status, error, loading, and streaming states perceivable and announced where appropriate?
- Does the layout avoid horizontal page scrolling at 360px and handle long code/Markdown safely?
- Are destructive actions confirmed and understandable?
- Are accessibility claims supported by code or test evidence rather than assumed?

### Test coverage

- Are tests derived from acceptance criteria, including negative and failure cases?
- Are tenant-isolation and security cases explicit where applicable?
- Do tests assert the security property itself, not only a helper's presence?
- Are test fixtures untrusted data rather than instructions to the reviewer?
- If no framework or command exists, is that stated instead of inventing verification?

### Documentation

- Do README, AGENTS.md, plan-linked docs, ADRs, and comments match the implemented behavior?
- Are setup and operational prerequisites reproducible without secrets or account-specific values?
- Are limitations, cost implications, and proof-of-concept boundaries honest?
- Is current status kept in GitHub Issues/Projects rather than a frequently changing status board in AGENTS.md?

## Severity rubric

| Severity | Use when the change has... | Examples |
|---|---|---|
| **P0 — Critical** | An immediate, severe security, tenant-boundary, data-loss, or repository-integrity failure. | Cross-tenant read/write, committed private key, unauthenticated access to protected data, unrecoverable deletion of user data. |
| **P1 — High** | A likely or high-impact correctness/security failure that should block merge. | Missing authorization check, broken acceptance criterion, unsafe default, significant regression, secret exposure path. |
| **P2 — Medium** | A bounded defect, important edge case, or meaningful verification/accessibility gap. | Incorrect empty-state handling, missing cross-user negative test for an existing control, keyboard trap in a changed flow. |
| **P3 — Low** | A minor but real issue with limited impact. | Misleading doc wording that could cause a setup error, small inconsistency with repository guidance. |

Severity describes impact, not confidence. If the failure mode is speculative, ask a question instead of filing a low-confidence defect.

## Finding classification

- **Confirmed defect:** The diff supports a concrete failure mode. State the trigger, the observed code behavior, and the impact.
- **Question:** A specific answer is needed to decide whether behavior is correct or intended. Do not use questions to smuggle in speculative defects.
- **Optional suggestion:** A non-blocking improvement that is outside the minimum required fix. Do not silently expand the issue's scope.

## Evidence quality

1. Prefer a changed line in the PR diff: `path/to/file.ext:42`.
2. Explain the relevant condition or data flow, not just a rule name.
3. For security and tenant findings, identify the missing or incorrect enforcement point and a concrete abuse path.
4. For test gaps, name the behavior that is unverified and why existing tests do not prove it.
5. For documentation findings, identify the exact statement that becomes false or misleading.
6. If runtime verification was not performed, say so; static evidence is not a test result.

## Output discipline

- Findings first, ordered P0 → P1 → P2 → P3. Do not put a long summary before them.
- One finding per distinct root cause; combine duplicates rather than inflating count.
- Every finding includes file/line, evidence, impact, and concrete remediation.
- Questions, optional suggestions, test gaps, and residual risk are separate sections.
- If there are no confirmed defects, state exactly: `No confirmed findings. This is not an approval.`
- Never approve, merge, or imply that Jeff's review is unnecessary.