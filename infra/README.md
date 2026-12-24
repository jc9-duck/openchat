# OpenTofu configuration

**Status:** the remote-state bucket has been bootstrapped. The `dev` root defines the static frontend (F-12), which the owner applied on 2026-12-22. The CloudFront Free plan with WAF was applied the same day. No backend resources are deployed. The Cognito configuration (F-13) exists in code and **has not been applied**. The bootstrap steps below are needed only for a new account or a rebuild.

| Directory | Purpose | State key |
| --- | --- | --- |
| `bootstrap/` | One-time creation of the remote-state bucket | `bootstrap/terraform.tfstate` |
| `dev/` | The single development root configuration (static frontend, Cognito) | `dev/terraform.tfstate` |

## State design

- One private S3 bucket with versioning, SSE-S3 encryption (SSE-C blocked), all public access blocked, ACLs disabled (`BucketOwnerEnforced`), and a policy that denies non-TLS requests.
- Locking uses S3 native lock files (`use_lockfile`), which create `<key>.tflock` objects. There is no DynamoDB lock table.
- Environments are separated by state key. A future environment needs its own root configuration and key. Keys share one bucket, so they are not an IAM boundary unless policies scope access by key.
- State can contain sensitive values. Treat read access to the bucket as sensitive.
- Not included: access logging, a customer-managed KMS key, cross-region replication, and expiry of old object versions.

## Prerequisites

- OpenTofu 1.10 or later (below 2.0). Terraform is not supported.
- AWS CLI v2 with an IAM Identity Center (SSO) profile that can create and configure an S3 bucket.
- A globally unique bucket name that you choose.

These steps are run manually by the repository owner. Coding agents do not run them (see [AGENTS.md](../AGENTS.md)).

## One-time bootstrap and state migration

Run from a checkout of `main`, not from a feature worktree that will be removed: until step 4 succeeds, the only copy of the bootstrap state is a local file.

1. Sign in and generate a unique bucket name. Replace the profile name.

   ```bash
   export AWS_PROFILE=your-sso-profile
   aws sso login
   aws sts get-caller-identity   # confirm this is the intended account
   export TF_VAR_state_bucket_name="openchat-tfstate-$(openssl rand -hex 4)"
   ```

2. Write the local backend settings with the same name.

   ```bash
   printf 'bucket = "%s"\nregion = "us-east-1"\n' "$TF_VAR_state_bucket_name" > infra/backend.hcl
   ```

3. Create the bucket using local state. Review the plan before applying it.

   ```bash
   cd infra/bootstrap
   tofu init
   tofu plan -out=bootstrap.tfplan
   tofu apply bootstrap.tfplan
   ```

4. Migrate the bootstrap state into the bucket. Answer `yes` when asked to copy the existing state.

   ```bash
   cp backend.tf.example backend.tf
   tofu init -migrate-state -backend-config=../backend.hcl
   tofu state list   # expect the aws_s3_bucket* resources
   tofu plan         # expect no changes
   ```

5. Only after both checks in step 4 pass, remove the leftover local files.

   ```bash
   rm -f terraform.tfstate terraform.tfstate.backup bootstrap.tfplan
   ```

6. Initialize the development root.

   ```bash
   cd ../dev
   tofu init -backend-config=../backend.hcl
   ```

   Planning this root also needs the inputs in [Static frontend](#static-frontend-f-12).

Each directory has a committed `.terraform.lock.hcl` that fixes the provider build. Commit any change to it through a pull request.

## Using a new checkout

Recreate the two ignored files (`infra/backend.hcl`, and `infra/bootstrap/backend.tf` if you need the bootstrap root), then run `tofu init -backend-config=../backend.hcl`. The bootstrap root also needs `TF_VAR_state_bucket_name` set to the existing bucket name. Do not repeat the bootstrap: without `backend.tf`, the bootstrap root starts from empty local state and tries to create a bucket that already exists.

## Static frontend (F-12)

`dev/frontend.tf` defines a private S3 bucket, a CloudFront distribution that reads it through Origin Access Control, a WAF web ACL with one rate-based rule, a CloudFront Free plan subscription covering both, an ACM certificate in `us-east-1` validated by DNS, and Route 53 A and AAAA alias records for `openchat.jeffcooper.dev`. It uploads `src/web/dist` as S3 objects, so OpenTofu is the deployment mechanism; there is no `aws s3 sync` step. Costs: [docs/cost.md](../docs/cost.md).

### What you must supply

| Input | How | Notes |
| --- | --- | --- |
| `hosted_zone_id` | `infra/dev/terraform.tfvars` (copy `terraform.tfvars.example`) or `TF_VAR_hosted_zone_id` | ID of the existing public `jeffcooper.dev` zone. The plan fails if it is a different zone |
| `infra/backend.hcl` | Existing ignored file | Recreate it in a new checkout (see above) |
| AWS session | `aws sso login` | Needs rights to manage S3, CloudFront, ACM, WAF, Route 53 records, and `pricingplanmanager` subscriptions |
| Plan eligibility | Check the account before applying | Not on the AWS Free Tier plan, and fewer than 3 Free plans in use |
| A fresh build | `npm ci && npm run build` in `src/web` | Node.js 22 LTS |

The bucket name is generated and the account ID is read at plan time, so neither goes in Git. `aws_region` (default `us-east-1`) and `site_domain_name` (default `openchat.jeffcooper.dev`) can be overridden.

Before the first apply, check that the zone has no existing `openchat` record, and that any CAA record on `jeffcooper.dev` allows Amazon to issue certificates.

### Deploy or update

Run this yourself from a checkout of `main`. Coding agents do not run it.

```bash
export AWS_PROFILE=your-sso-profile
aws sso login
bash infra/deploy.sh
```

[`deploy.sh`](deploy.sh) stops unless `main` is clean and matches `origin/main` and the AWS session works. It then builds the site, runs `init` and `plan`, and applies only after you type `yes`. It deletes the saved plan and checks that the site returns 200.

- OpenTofu publishes whatever is in `dist`. If you run `tofu` directly instead of the script, build first and do not rebuild between `plan` and `apply`.
- The first apply waits for certificate validation and for the distribution to deploy, which takes several minutes.
- HTML is served with `no-cache`, so updates need no invalidation. Files under `assets/` are cached for a year under content-hashed names.
- An update removes the previous hashed files. A tab left open keeps working from what it already loaded; if the app later splits code into lazy chunks, revisit this.
- Paths whose last segment has no dot are served `index.html` (`dev/functions/spa-rewrite.js`). A client route containing a dot in its last segment would need a change there.

### Free plan apply record

Applied on 2026-12-22 by a coding agent, at the owner's explicit request. The first `apply` created the web ACL and function, then failed with `ResponseHeadersPolicyInUse`: OpenTofu tried to delete the old response headers policy before the distribution stopped using it. It was finished with a targeted apply of `aws_cloudfront_distribution.site`, then a normal `plan` and `apply`.

Afterwards the subscription was `ACTIVE` with the distribution and web ACL, and a further `plan` showed no changes. The home page and a client route returned 200 with the security headers, the JavaScript file returned 200, HTTP returned 301, and a missing asset and direct S3 access returned 403. The rate limit was not load tested.

### If the subscription fails

A failed apply can leave the web ACL attached and billed (see [docs/cost.md](../docs/cost.md)). Do not leave it that way. Either fix the cause and apply again promptly, or back out: check out the commit before this change, build, `plan`, and `apply`, which detaches and deletes the web ACL. Check the plan shows the web ACL being destroyed. Backing out has not been tested; if OpenTofu tries to delete a resource the distribution still uses, apply the distribution change first with `-target=aws_cloudfront_distribution.site`, then plan and apply again.

While a distribution is on a plan, AWS refuses to remove or replace its web ACL or delete the distribution. Cancel the plan first (a Free plan cancels immediately); renaming the web ACL counts as replacing it.

### Checks after an apply

On 2026-12-22 the owner ran `tofu plan` (17 to add, 0 to change, 0 to destroy) and `tofu apply`. Afterwards:

- The home page returned 200 with the security headers and `no-cache` (owner and agent), and rendered in the owner's browser.
- A client route returned 200, HTTP returned 301 to HTTPS, and a missing asset returned 403.
- The JavaScript file was served with Brotli compression and immutable caching, and a second request was a CloudFront cache hit.

- Without credentials, reading `index.html` from the bucket and listing the bucket both returned 403, and all four Block Public Access settings were on.

**Not yet verified:** an update deployment. The browser console was not reported.

A Mac that looked the name up before the record existed may keep failing to resolve it for a while; flushing the DNS cache is `sudo dscacheutil -flushcache; sudo killall -HUP mDNSResponder`.

```bash
curl -sSI https://openchat.jeffcooper.dev/          # 200, security headers, cache-control: no-cache
curl -sSI https://openchat.jeffcooper.dev/some/route # 200, the same HTML
curl -sSI http://openchat.jeffcooper.dev/           # 301 to https
curl -sSI "https://$(tofu -chdir=infra/dev output -raw site_bucket_name).s3.amazonaws.com/index.html"  # 403
```

Also load the site in a browser and confirm the console shows no errors.

### Design decisions

**Security.** The bucket is private (all public access blocked, ACLs disabled). Only this distribution, in this account, may read objects, and non-TLS requests are denied. CloudFront signs every origin request, redirects HTTP to HTTPS, and requires TLS 1.2 or later. Encryption at rest is SSE-S3; a KMS key would add a fixed charge to protect files that are public once served. Successful responses carry HSTS, `nosniff`, `X-Frame-Options: DENY`, a referrer policy, and a narrow CSP (`frame-ancestors`, `base-uri`, `object-src`). The Free plan does not allow a custom response headers policy, so a CloudFront Function (`dev/functions/security-headers.js`) sets these values. CloudFront does not run it for origin errors (status 400 and above); those get the managed `SecurityHeadersPolicy`, which has no CSP and uses `X-Frame-Options: SAMEORIGIN`. A full CSP is deferred until it can be tested against the app. The frontend has no runtime configuration and no secrets. No IAM users, roles, or keys are created.

**Logging.** CloudFront access logs are off: the site is static, and logs would store visitor IP addresses. The trade-off is no request-level record for investigating abuse. CloudTrail event history still records management changes.

**WAF and pricing.** One web ACL with one rate-based rule (500 requests per 5 minutes per IP address), covered by the CloudFront Free plan. It is not a spending cap or a full web-attack rule set. WAF keeps sampled requests, which include visitor IP addresses, for console viewing; WAF logging is not configured.

**Reliability.** S3 and CloudFront are managed services with one origin Region and no failover. The bucket is not versioned because every file can be rebuilt from Git; to roll back, check out the earlier commit, build, and apply.

**Operations.** One root, no modules, no CI deployment yet. Deployment is a manual `plan` and `apply`.

**Performance and sustainability.** Compression, edge caching, and HTTP/3 are on, and nothing runs while idle. `PriceClass_All` uses every edge location; under the flat rate this adds no charge.

## Sign-in (F-13): Cognito with Google (Apple optional)

`dev/cognito.tf` defines a user pool (Essentials plan), a public app client, and a Google identity provider. Sign in with Apple is also defined, but off unless `enable_apple` is `true`; it has been deferred because it needs a paid membership. **None of it has been applied.** It is off unless `enable_cognito` is `true`, so a frontend deployment needs no identity credentials.

> **No real sign-ins until F-14.** Cognito creates a user for any Google or Apple account that completes a federated sign-in; admin-only sign-up does not stop it. So the login domain and its managed login style are not created: `local.sign_in_allowed` in `cognito.tf` is `false`. F-14 adds the two-identity pre-sign-up allowlist and sets it to `true` in the same change. Do not change it on its own, and do not add the domain in the console.

With `enable_cognito = true`, an apply creates the pool, the app client, and both providers. No one can sign in, because there is no authorization endpoint. You can wait and apply once with F-14.

### Prerequisites outside AWS

Both providers need the login host `<prefix>.auth.us-east-1.amazoncognito.com`, where `<prefix>` is your `cognito_domain_prefix` (use your `aws_region` if you changed it). The prefix must be unused by anyone else in the Region, which is only confirmed when F-14 creates the domain. If it is taken, change the prefix here and in both consoles.

**Google Cloud** (Google Auth Platform):

1. Configure the consent screen with audience **External**. Do not rely on its test user list to restrict access: Google [exempts apps that request only name, email, and profile](https://support.google.com/cloud/answer/15549945) from it. Access is restricted by the F-14 allowlist.
2. Create an OAuth client of type **Web application**.
3. Authorized JavaScript origin: `https://<login host>`. Authorized redirect URI: `https://<login host>/oauth2/idpresponse`.
4. Keep the client ID and client secret.

**Apple Developer** (optional; only with `enable_apple = true`, and needs a paid Apple Developer Program membership):

1. Create an App ID with **Sign in with Apple** enabled.
2. Create a Services ID. Configure Sign in with Apple on it with the domain `<login host>` and the return URL `https://<login host>/oauth2/idpresponse`.
3. Create a key with Sign in with Apple enabled and download the `.p8` file (possible only once).
4. Keep the Services ID, Team ID, Key ID, and the file.

### Local values

Put these in the ignored `infra/dev/terraform.tfvars`, or export each as `TF_VAR_<name>`. `terraform.tfvars.example` shows the form with placeholders. Never commit real values or paste them into issues, PRs, or chat.

| Variable | Value |
| --- | --- |
| `enable_cognito` | `true` |
| `cognito_domain_prefix` | Your login prefix (not secret) |
| `google_client_id`, `google_client_secret` | From the Google OAuth client |
| `enable_apple` | `true` only if you set up Apple; the `apple_*` values are needed only then |
| `apple_services_id`, `apple_team_id`, `apple_key_id` | From Apple Developer |
| `apple_private_key` | Contents of the `.p8` file |

To avoid copying the Apple key into a second file, export it instead: `export TF_VAR_apple_private_key="$(cat /path/to/AuthKey.p8)"`.

Keep these values in place for every later run, including frontend deployments. With `enable_cognito` missing, the plan fails on `prevent_destroy` rather than deleting the pool.

The secrets are also **stored in OpenTofu state** (marking them sensitive only hides them from output). Anyone who can read the state bucket can read them, and a saved plan file holds them too.

### Plan and apply

Run these yourself from a checkout of `main`, after merge. Coding agents do not run them.

```bash
export AWS_PROFILE=your-sso-profile
aws sso login
bash infra/deploy.sh   # plans the whole dev root and asks before applying
```

The session needs `cognito-idp` rights to create and manage the pool, app client, and identity providers, in addition to the frontend rights below. The configuration creates no IAM roles or users.

Run `tofu -chdir=infra/dev plan` again afterwards and expect no changes. The provider-added `provider_details` keys are ignored, based on the AWS API's documented responses; this has not been checked against a real pool.

### Public outputs

| Output | Meaning |
| --- | --- |
| `cognito_user_pool_id` | User pool ID |
| `cognito_app_client_id` | App client ID |
| `cognito_issuer_url` | Token issuer, for validating tokens |
| `cognito_hosted_ui_url` | Login domain (does not resolve until F-14) |
| `cognito_idp_redirect_uri` | The `/oauth2/idpresponse` URL to register with Google and Apple (does not resolve until F-14) |
| `cognito_callback_urls` | Application callback URLs on the app client |
| `cognito_logout_urls` | Application sign-out return URLs on the app client |

None of these is a secret. All are null while `enable_cognito` is `false`. Read one with `tofu -chdir=infra/dev output cognito_idp_redirect_uri` after an apply; before that, build the redirect URI from your prefix as described under [Prerequisites outside AWS](#prerequisites-outside-aws).

### Callback and sign-out URLs

| Environment | Callback | Sign-out return |
| --- | --- | --- |
| Local development | `http://localhost:5173/auth/callback` | `http://localhost:5173/` |
| Deployed | `https://openchat.jeffcooper.dev/auth/callback` | `https://openchat.jeffcooper.dev/` |

Matching is exact, including the trailing slash. Override with `cognito_callback_urls` and `cognito_logout_urls`. `/auth/callback` is reserved for F-15; nothing handles it yet.

### Requirements for F-15

- Authorization code flow with PKCE: always send `code_challenge_method=S256`. Cognito verifies a challenge when one is sent but **does not require one**.
- Send and check `state` and `nonce`.
- Refresh through `/oauth2/token` and store the new refresh token each time (rotation).
- On sign-out, revoke the refresh token, then redirect to `/logout` to clear the login cookie.
- Decide and document where tokens are stored, including the XSS risk.

### Security decisions

- **No local passwords.** The client lists only `Google`, plus `SignInWithApple` when enabled. The `SignUp` API is disabled. The only direct auth flow left on the client is custom auth, which cannot succeed without challenge Lambdas; this avoids Cognito's default of enabling password flows.
- **Public client.** No client secret, code grant only, no implicit grant. Scopes are `openid`, `email`, `profile`.
- **No account linking.** A person using both Google and Apple gets two users. Nothing links them by email, and Apple's private relay address is not a stable public email.
- **Tokens.** Access and ID tokens last 15 minutes; a refresh token lasts 7 days from sign-in, rotates on each use (10-second retry window), and can be revoked. A service that checks tokens locally accepts a revoked access token until it expires.
- **Least privilege and secrets.** No identity pool, so the browser gets no AWS credentials. No IAM resources. Identity credentials are sensitive variables, never in Git or frontend configuration.
- **Detection.** CloudTrail records management changes. No user activity logging is configured (that needs the Plus plan).
- **Reliability.** The pool has deletion protection and `prevent_destroy`, because each user's `sub` will be the tenant identifier. There is one Region and no replica.

### Rotation and incidents

- **Google secret:** create a new secret in Google, update the local value, apply, then delete the old one.
- **Apple key:** create a new key, update both `apple_key_id` and `apple_private_key`, apply (a changed key ID replaces the provider), check the app client still lists it with a second `plan`, then revoke the old key. To replace the file under the same key ID, use `-replace='aws_cognito_identity_provider.apple[0]'`.
- **Suspected leak:** revoke the credential at Google or Apple first. To stop sign-ins once F-14 is live, set `local.sign_in_allowed` to `false` and apply, which removes the login domain; existing tokens last until they expire or are revoked.

## Recovery

- Stale lock: confirm no other run is active, then `tofu force-unlock LOCK_ID` using the ID from the error message.
- Damaged or deleted state: restore an earlier object version of the state key in S3. Back up the current object first.
- The bucket has `prevent_destroy`. Removing it is a deliberate manual change, made only after every state stored in it is retired or moved.

## Credential-free checks

```bash
tofu fmt -check -recursive infra
tofu -chdir=infra/dev init -backend=false
tofu -chdir=infra/dev validate
tofu -chdir=infra/bootstrap init -backend=false
tofu -chdir=infra/bootstrap validate
```

`init` downloads the AWS provider from the registry. `-backend=false` does not contact AWS.

The [`opentofu-checks` workflow](../.github/workflows/opentofu-checks.yml) runs these checks on every pull request to `main`, with OpenTofu 1.13.13 and no AWS credentials. The committed lock files fix the provider version each run installs.
