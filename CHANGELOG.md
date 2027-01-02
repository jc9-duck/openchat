# Changelog

Notable changes in each release of ConceptChat. Versions are computed from Git history ([how](infra/README.md#deployed-version-151)); how a release is made is in [releasing](docs/releases/README.md).

## [1.0.0] - 2027-01-02

The first release. Everything before it was `0.y.z`. What is proven to work live and what is not is in the [release notes](docs/releases/v1.0.0.md).

### Added

- Streamed chat with open-weight models on Amazon Bedrock, found and tested by the app, with a model and effort picker and the newest working NVIDIA Nemotron by default.
- Google sign-in through Cognito, limited to an allowlist. Sign in with Apple is defined and off.
- Invited users can save conversations and use memory at their first sign-in.
- Saving conversations by choice, behind a Zero Data Retention switch, under a KMS key for each user.
- Comparing two models side by side on one message, then continuing with the reply you pick.
- Titles for saved conversations, which you can rename.
- Search of saved conversations in the browser, and archiving and restoring them.
- Export of saved conversations as Markdown or JSON.
- Memories you write yourself.
- Custom instructions, with an About you box and reply styles.
- Projects that group chats, each with its own instructions; a saved chat can be moved into, between or out of them.
- Tools from approved MCP servers and web search, both off by default, each call approved by the user; checks on the sites in search results.
- Markdown replies with highlighted code, copy, regenerate, light and dark mode.
- Editing an earlier message and resending it, keeping the earlier version and what followed.
- A side menu for conversations, projects, memory, instructions and the account, closable on a computer and slid away on a phone.
- A main page for signed-out visitors, with the architecture diagram and its text from [docs/about.md](docs/about.md).
- A daily and monthly chat cap, a one-time spending budget for each account, and usage records without content.
- A daily check of which models work and are within the price limit.
- Web app dependencies updated: highlight.js 11.13.0 (code language rules) and Vite 8.4.6.
- OpenTofu for all the AWS infrastructure it creates, a deploy script, a deployment email, and a guide to operating and removing a copy.
- A [local development guide](docs/local-development.md).
- A temporary, off-by-default setting to [call models through a role in another AWS account](infra/model-account/README.md) while a new account has no model limits.
- An optional [deploy pipeline](infra/pipeline/README.md) from GitHub Actions with OIDC, off by default and not yet run.

### Security

- The APIs require TLS 1.2 or later.
- Answers from the API's functions carry HSTS and `nosniff` headers.
- A deploy applies nothing if Bedrock model invocation logging is on in its Region, or if that cannot be checked.
- Dependency installs and builds during a deploy run without the deployer's AWS session.
- CI scans for secrets, code problems, dependencies and infrastructure settings.
- `Permissions-Policy` and `Cross-Origin-Opener-Policy` on the site, HSTS and `nosniff` on API Gateway's preflight and error answers, and a title request naming a blocked site is refused.
- A [threat model](docs/threat-model.md) and a [security and IAM review](docs/security-review.md).

### Fixed

- The shield button only opens its panel, so looking at it can no longer turn Zero Data Retention off; it says "ZDR" while on.
- Preflight requests have their own, higher request limit, and browsers are told to reuse their answers.
- A deleted conversation stays deleted, including when a save races the delete.
- Moderate dependency audit warnings.
- Problems found on a first deploy into an empty account.
- Keyboard focus, phone layout, and target sizes found in an accessibility check.
