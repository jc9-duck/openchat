# Security Policy

ConceptChat is a proof of concept and educational artifact. It does not have a production service-level agreement or a supported production release. Security reports are still welcome and will be handled in good faith.

## Reporting a vulnerability

Report it privately with GitHub's
[Report a vulnerability](https://github.com/jc9-duck/conceptchat/security/advisories/new)
form (the repository's **Security** tab). Private vulnerability reporting is
turned on. A check that someone who is not a collaborator can open the form is
not recorded ([#175](https://github.com/jc9-duck/conceptchat/issues/175)). If the
form does not open for you, open an issue that only asks for a private way to
report, with no details.

Do not put details of a suspected vulnerability in a public issue, pull request,
or discussion, and do not include secrets or sensitive data in public reports.

Include as much of the following as is safely available:

- The affected file, component, route, or documented behavior.
- Steps to reproduce or a minimal proof of concept.
- The potential impact and any relevant security boundary, such as tenant isolation.
- Suggested remediation, if known.

Please avoid accessing or modifying data that is not yours, degrading service for
other users, or testing against AWS resources that you do not own. There is no
bug bounty for this project.

## Response expectations

This is a personal open-source project, so response and remediation times are
best-effort rather than guaranteed. The maintainer will acknowledge the report
when practical, investigate, and coordinate disclosure if a fix is appropriate.
Public credit can be given with the reporter's permission.

## Security posture

In the code, and deployed in the owner's copy unless noted. Since 2027-01-02
that copy has run in a new AWS account (version 0.61.2 that day). The owner has
tried sign-in and chat there; the live checks and dates below are from the old
account's copy and have not been repeated.

For now, model calls go through an invoke-only role in a second AWS account
([why and how](infra/model-account/README.md), #334). Prompts and replies are
processed there. That account's Bedrock invocation logging must be off and its
data retention mode `none`; the deploy cannot check either. Both were read on
2027-01-02 and were as required; nothing watches them after that.

- A private S3 origin behind CloudFront with security headers, and an AWS WAF rate limit per IP address (not load tested).
- Google sign-in through Cognito with a deny-by-default allowlist. No application passwords.
- An API that takes identity only from a validated access token, throttling, and a cap on chats.
- A one-time spending budget per account, taken before any model or search call ([runbook](infra/README.md#spending-budgets-228), #228). Deployed on 2026-12-31; a refusal has not been checked live.
- Custom instructions and project instructions encrypted with the user's key and signed, as memories are ([threat model](docs/threat-model.md#custom-instructions)). No live test recorded.
- Saved conversations and memories locked to each user's own KMS key ([ADR 0001](docs/adr/0001-zero-data-retention.md)). Two real users have not been tested.
- Memories signed by the server, so an altered one is not sent to a model ([what signing cannot stop](src/api/README.md#memory)).
- Tools off unless the deployer turns them on, and each call approved by the user ([review](docs/mcp-tools-review.md)). Not independently reviewed.
- Web search off unless the deployer turns it on, each query approved by the user. A source can be clicked only if automated checks found nothing against its site, which does not mean it is safe. A request that names a blocked site is refused; a site named without its domain is not caught. Outside Zero Data Retention, with most live checks still open ([#244](https://github.com/jc9-duck/conceptchat/issues/244), [review](docs/web-search-design.md#threat-review)).
- Logs without prompts, replies, or tokens.
- A usage record of metadata only, never content ([what is kept](docs/data-kept.md)).
- Deployed, with no recorded live test of each: export, conversation titles, search and archive, editing a message, keys for invited users (nobody invited yet), and `Strict-Transport-Security` and `nosniff` on the functions' answers ([review](docs/security-review.md#second-pass-features-added-since-2027-01-01)).
- `Permissions-Policy` and `Cross-Origin-Opener-Policy` on the site, HSTS and `nosniff` on API Gateway's preflight and error answers, and a title request refused for a blocked site (#6). Deployed on 2027-01-02, not checked live.
- No secrets, account identifiers, or OpenTofu state in source control.
- The dependency installs and builds in a deploy run without the deployer's AWS session, and on macOS in a sandbox ([limits](infra/README.md#deploy-or-update), #177). Off macOS the AWS files can still be read.

With the CloudFront address instead of a custom domain, the site accepts TLS 1.0 and later ([why](infra/README.md#choose-your-address)).

The APIs require TLS 1.2 or later. A live check on 2026-12-31 found that TLS 1.2 works and TLS 1.1 is refused ([#218](https://github.com/jc9-duck/conceptchat/issues/218)). The [security and IAM review](docs/security-review.md) lists what was checked from code and what still needs a live check.

CI scans each pull request and `main`, and again weekly: Gitleaks over the history, CodeQL, `npm audit`, dependency review on pull requests, and Checkov on `infra/`, with [accepted findings](docs/security-review.md#scans-in-ci-6) listed one by one. A failing check blocks a merge only once it is made required in the branch protection. [Deployment from GitHub Actions with OIDC](infra/pipeline/README.md) is built, off by default and not yet run.

## Scope note

The two per-user KMS keys demonstrate key separation and an audit trail. Both
are in one account, used through one backend: they do not protect against a
compromised backend or an account administrator, and are not equivalent to
customer-held external keys or separate AWS accounts per user. See the
[threat model](docs/threat-model.md) for what is and is not protected.
