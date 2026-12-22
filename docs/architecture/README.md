# OpenChat architecture diagrams

This directory contains the two architecture views required by F-60:

| View | Source | Rendered output | Meaning |
| --- | --- | --- | --- |
| Target | [`target.drawio`](target.drawio) | [`target.svg`](target.svg) | Reviewed MVP design — **planned, not deployed** |
| As implemented | [`implemented.drawio`](implemented.drawio) | [`implemented.svg`](implemented.svg) | Repository, planning, and delivery state verified on the recorded date; AWS runtime not deployed |

The editable `.drawio` files and the rendered `.svg` files are committed together. The SVGs are self-contained: AWS icons are embedded in the files, with no AWS/CDN hotlinks and no dependency on the downloadable AWS icon package at render time.

## Target / planned — not deployed

![Target architecture diagram showing a browser and Apple/Google identity providers outside an AWS account boundary; CloudFront and private static S3, Cognito, API Gateway REST, Lambda, DynamoDB metadata, private S3 message storage, two user-specific KMS CMKs, and Bedrock inside the account; and a GitHub Actions OIDC delivery boundary with an IAM deployment role and OpenTofu state. The browser has no AWS credentials and no direct data-plane access.](target.svg)

**Caption: Target / planned — not deployed.** This is the reviewed MVP reference architecture, not an inventory of running infrastructure. Post-MVP documents, image generation, arbitrary tools, native applications, public self-service registration, and RAG are intentionally excluded.

### Text alternative for the target diagram

The diagram is a left-to-right and top-to-bottom description of the planned MVP. Status is written in every boundary and legend entry; color is not required to understand it.

1. **Browser trust boundary (static client only).** A web browser runs the React/Vite single-page application. It receives no AWS credentials and has no direct access to DynamoDB, S3, KMS, or Bedrock. All data access goes through API Gateway and Lambda. Tenant identity comes from a validated Cognito token, never from a browser-supplied user ID.
2. **External identity providers.** Apple (Sign in with Apple, OIDC) and Google (Google Identity, OAuth 2.0/OIDC) are the only federated providers. Cognito uses authorization code flow with PKCE, a public SPA client, managed login, and a pre-sign-up allowlist for exactly two demo identities; there are no application-managed passwords.
3. **AWS account boundary (planned, us-east-1).**
   - The browser loads static assets over HTTPS through CloudFront with AWS WAF rate-based rules. CloudFront reaches a private S3 static-site bucket through Origin Access Control; there is no public S3 website endpoint.
   - The browser signs in through Cognito and calls the API Gateway REST API with a Cognito JWT. The browser never receives AWS credentials.
   - API Gateway uses a Cognito authorizer and Lambda proxy response streaming.
   - On-demand Node.js/TypeScript Lambda functions cover `models-list`, `conversations`, `messages-read`, `chat-stream`, and `auth-pre-signup`, with separate least-privilege execution roles.
   - Lambda reads and writes conversation/message metadata and the server-side user-to-key mapping in on-demand DynamoDB. Partition access begins with the token `sub`. DynamoDB does not hold plaintext message bodies.
   - Lambda reads and writes message body objects in a private S3 bucket. S3 uses SSE-KMS with the caller's assigned user CMK. Two separate KMS customer-managed keys represent demo user 1 and demo user 2, with rotation and audit intent. The mapping is resolved server-side; a KMS key supplied by the browser is never trusted.
   - Lambda invokes Amazon Bedrock through Converse/ConverseStream for a reviewed open-weight model only.
4. **Data trust boundary (private data plane).** DynamoDB, message S3, and the two KMS CMKs are inside this boundary. The browser has no direct network or credential path to it.
5. **CI/CD trust boundary (crosses the account boundary by design).** GitHub Actions is the external OIDC issuer. It assumes a repository/branch/environment-scoped AWS IAM deployment role with short-lived credentials; no long-lived AWS keys are stored in the repository. OpenTofu state is planned as a private, versioned, encrypted S3 backend with state locking. No deployment has occurred.
6. **Legend and attribution.** Solid arrows are runtime request/data flows; dashed arrows are authentication, encryption, or deployment relationships. Every AWS component is planned. The footer credits AWS Architecture Icons and links to this page.

## As implemented / verified current state

![As-implemented diagram showing documentation and community files in the repository, F-60 diagram sources and SVGs, GitHub issue and branch-and-PR delivery state, local draw.io export verification, and a large dashed AWS runtime boundary marked not deployed and not verified.](implemented.svg)

**Caption: As implemented / current verified state.** Last verified **2026-12-22** against repository baseline `main` at commit **`16b92b2`**. F-03 adds OpenTofu configuration and F-05 Phase 3 adds OpenTofu CI checks, each on a feature branch. No AWS account inventory was performed, and no AWS application runtime resource is asserted.

### Text alternative for the implemented diagram

- **Verified repository state.** At the recorded baseline, the repository contains documentation and community files, `.github/CODEOWNERS`, the repository-checks workflow, `.opencode/` delivery configuration, and these diagrams. F-03 adds OpenTofu configuration only: `infra/bootstrap/` (remote-state bucket definition), `infra/dev/` (single development root with no resources), and `infra/README.md` (manual runbook). There is no `src/` or `tests/`, and there are no application build, test, or deployment commands. F-05 Phase 3 adds the `opentofu-checks` workflow, which runs OpenTofu `fmt` and `validate` on pull requests without AWS credentials. After that baseline, F-11 added a local-only web shell in `src/web/` with its own build and test commands; it deploys nothing, so the diagram (infrastructure as implemented) has not been redrawn and still shows the baseline.
- **Verified GitHub/local delivery state.** The public repository is `jc9-duck/openchat`. Issue #3 (F-03) and issue #103 (F-05 Phase 3) scope this work, and GitHub Issues/Project #1 are the documented scope/status source of truth. Work occurs on `chore/F-03-opentofu-state` and `chore/F-05-opentofu-ci` (stacked on it) and follows branch → commit → push → pull request. Only Jeff decides when they merge.
- **AWS runtime: not deployed / not verified.** The diagram explicitly lists CloudFront, Cognito, API Gateway, Lambda, DynamoDB, message S3, KMS CMKs, Bedrock, the GitHub OIDC deployment role, and OpenTofu state as unverified. The target diagram is not evidence of deployment. No `tofu plan` or `tofu apply` has been run. Applying the OpenTofu bootstrap is a manual step, and GitHub OIDC and application resources remain future scoped work.
- **Local authoring environment.** draw.io desktop exported the SVGs and temporary PNG previews used for inspection.
- **Legend/update rule.** Solid borders mean verified present; dashed boundaries mean not deployed or not verified; future AWS resources are intentionally omitted. Update this view in the same PR as any infrastructure change and record the new verified date and commit.

## Editing and exporting

1. Open the `.drawio` source in the draw.io desktop application and edit it there. Keep status labels and legends as text; do not rely on color alone.
2. Keep the AWS icons embedded in the `.drawio` source. Do not replace them with AWS/CDN URLs, and do not commit the downloaded AWS icon package or a standalone icon collection. Store embedded SVGs as `data:image/svg+xml,<percent-encoded SVG>` data URIs. A form such as `data:image/svg+xml%3Bbase64%2C...` is not a valid data URL (the metadata/payload separator comma must be literal), so it renders broken icons in draw.io and browsers; see issue #85.
3. Export the edited source over the matching SVG. On the macOS environment used for F-60, the installed CLI is `/Applications/draw.io.app/Contents/MacOS/draw.io`:

   ```bash
   /Applications/draw.io.app/Contents/MacOS/draw.io --export --format svg \
     --output docs/architecture/target.svg docs/architecture/target.drawio
   /Applications/draw.io.app/Contents/MacOS/draw.io --export --format svg \
     --output docs/architecture/implemented.svg docs/architecture/implemented.drawio
   ```

4. Review the exported SVG and a temporary PNG or other rendered preview for clipped text, overlapping nodes, missing icons, and misleading arrows. Keep temporary exports out of the repository. Confirm every AWS icon renders; an icon that appears only as a placeholder in draw.io or a browser preview is a broken embed, not a valid diagram.
5. Re-export from the committed source and confirm there is no unexpected diff. Source and SVG must change together; do not hand-edit the SVG. Confirm no `%3Bbase64` icon URI remains in either file.

When the implemented architecture changes, update `implemented.drawio` and `implemented.svg` in the same PR as the infrastructure change. Record the date and the `main` commit that was actually inspected. A PR cannot embed its own final commit hash, so use the verified base commit and identify the PR/branch that adds or updates the diagram.

## AWS icon terms and attribution

The diagrams use the **AWS Architecture Icons, release 07312026**, obtained from the official [AWS Architecture Icons page](https://aws.amazon.com/architecture/icons/). The page and terms were reviewed on **2026-12-22**.

The AWS page states that customers and partners may use the toolkits and assets to create architecture diagrams and to include icons in materials such as whitepapers, presentations, data sheets, and posters. The icons remain Amazon Web Services property and are subject to AWS copyright, trademark, and site terms. They are used here only to identify AWS services; their use does not imply AWS endorsement of OpenChat.

Required attribution is included in the target diagram footer and repeated here:

> AWS Architecture Icons © Amazon Web Services, Inc. or its affiliates. Used to identify AWS services; not an endorsement.

The AWS icons are third-party assets and are **not** covered by this repository's MIT license. Only the icons used in the diagrams are embedded in the `.drawio` sources as data URIs. The raw downloadable AWS icon package and temporary exports are not committed.