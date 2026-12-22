# Security Policy

OpenChat is a proof of concept and educational artifact. It does not have a production service-level agreement or a supported production release. Security reports are still welcome and will be handled in good faith.

## Reporting a vulnerability

Please report suspected vulnerabilities privately using
[GitHub private vulnerability reporting](https://github.com/jc9-duck/openchat/security/advisories/new).
Do not open a public issue, pull request, or discussion for a suspected
vulnerability, and do not include secrets or sensitive data in public reports.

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

## Security posture during bootstrap

The application is not yet implemented. OpenTofu configuration exists under `infra/`, and the remote-state bucket has been bootstrapped, but no application resources have been deployed. The repository's
current security baseline is limited to documentation, ignore rules, review
practices, and lightweight PR checks for whitespace errors, conflict markers,
and shell syntax. Planned controls are not yet operating controls.

As implementation proceeds, the project intends to use:

- GitHub OIDC to AWS rather than long-lived AWS access keys.
- No secrets, credentials, account-specific identifiers, or Terraform/OpenTofu
  state in source control.
- Cognito-derived identity and server-side authorization rather than browser-supplied user identifiers.
- No direct browser access to DynamoDB, S3, KMS, or Bedrock.
- Least-privilege IAM, private storage, per-user KMS encryption for message bodies,
  redacted logging, and tenant-isolation tests.
- Dependency, secret, and infrastructure scanning in CI once the corresponding
  workflows are introduced.

## Scope note

The planned two-customer-managed-key design demonstrates key separation,
auditability, and blast-radius reduction. It does not protect against a fully
compromised backend and must not be represented as equivalent to customer-held
external keys or separate AWS accounts per user.