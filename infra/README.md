# OpenTofu configuration

**Status:** the remote-state bucket has been bootstrapped. The `dev` root defines the static frontend (F-12), which the owner applied on 2026-12-22. The CloudFront Free plan with WAF was applied the same day. Cognito sign-in (F-13, F-14) has been applied. The browser sign-in and tighter CSP (F-15) were deployed on 2026-12-24. No chat backend exists. The bootstrap steps below are needed only for a new account or a rebuild.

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

[`deploy.sh`](deploy.sh) stops unless `main` is clean and matches `origin/main` and the AWS session works. It then runs `init`, reads the public sign-in settings from the OpenTofu outputs, builds the site with them, runs `plan`, and applies only after you type `yes`. It deletes the saved plan and checks that the site returns 200.

- OpenTofu publishes whatever is in `dist`. If you run `tofu` directly instead of the script, build first and do not rebuild between `plan` and `apply`. A build without the [sign-in settings](../src/web/README.md#sign-in-settings) publishes a site nobody can sign in to, and so does a local `.env.local` pointing elsewhere, so prefer the script.
- On a first Cognito apply there are no outputs yet: the script warns, and you run it a second time.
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

**Security.** The bucket is private (all public access blocked, ACLs disabled). Only this distribution, in this account, may read objects, and non-TLS requests are denied. CloudFront signs every origin request, redirects HTTP to HTTPS, and requires TLS 1.2 or later. Encryption at rest is SSE-S3; a KMS key would add a fixed charge to protect files that are public once served. Successful responses carry HSTS, `nosniff`, `X-Frame-Options: DENY`, a referrer policy, and a CSP that allows only the site's own scripts and styles and connections to itself and the Cognito login domain (F-15). The Free plan does not allow a custom response headers policy, so a CloudFront Function (`dev/functions/security-headers.js`) sets these values. CloudFront does not run it for origin errors (status 400 and above); those get the managed `SecurityHeadersPolicy`, which has no CSP and uses `X-Frame-Options: SAMEORIGIN`. The frontend has three public build-time settings and no secrets. No IAM users, roles, or keys are created.

**Logging.** CloudFront access logs are off: the site is static, and logs would store visitor IP addresses. The trade-off is no request-level record for investigating abuse. CloudTrail event history still records management changes.

**WAF and pricing.** One web ACL with one rate-based rule (500 requests per 5 minutes per IP address), covered by the CloudFront Free plan. It is not a spending cap or a full web-attack rule set. WAF keeps sampled requests, which include visitor IP addresses, for console viewing; WAF logging is not configured.

**Reliability.** S3 and CloudFront are managed services with one origin Region and no failover. The bucket is not versioned because every file can be rebuilt from Git; to roll back, check out the earlier commit, build, and apply.

**Operations.** One root, no modules, no CI deployment yet. Deployment is a manual `plan` and `apply`.

**Performance and sustainability.** Compression, edge caching, and HTTP/3 are on, and nothing runs while idle. `PriceClass_All` uses every edge location; under the flat rate this adds no charge.

## Sign-in (F-13, F-14): Cognito with Google, two approved users

`dev/cognito.tf` defines a user pool (Essentials plan), a public app client, a Google identity provider, and the login domain. `dev/pre-sign-up.tf` defines the sign-up allowlist (F-14). Sign in with Apple is defined but off unless `enable_apple` is `true`; it is deferred (#125).

**Applied:** the owner applied the F-13 resources (pool, app client, Google provider) and then, on 2026-12-24, F-14 (allowlist, login domain, managed login style): 7 added, 1 changed, 0 destroyed, and a second plan showed no changes. It is all off unless `enable_cognito` is `true`.

### Sign-up allowlist (F-14)

Cognito creates a user for any Google account that completes a federated sign-in; admin-only sign-up does not stop it. The pre-sign-up function (`dev/functions/pre-sign-up.mjs`) therefore denies by default. It allows a user only when all of these hold:

- the trigger is a federated sign-up (`PreSignUp_ExternalProvider`);
- the provider is Google (so Apple users are denied, even with `enable_apple`);
- the email is verified;
- the email is one of the one or two addresses in `allowed_sign_in_emails`, compared without regard to case. Aliases such as `name+tag@` and dot variants do not match.

A missing or malformed list denies everyone, and so does a function that fails or cannot be invoked. The function links no accounts and never marks anything confirmed or verified. It logs only `allow` or `deny` and a reason code, never an address or username.

`local.sign_in_allowed` in `cognito.tf` controls the login domain. Do not add a domain or remove the trigger in the console.

**Limits.** The function runs **only when a user is first created**. It does not run on later sign-ins, so changing the list does not affect users who already exist (see [Removing access](#removing-access)), and users created before the trigger existed are not checked. Matching is by email address: whoever controls a listed address as a verified Google account at first sign-in is admitted.

### Prerequisites outside AWS

Both providers need the login host `<prefix>.auth.us-east-1.amazoncognito.com`, where `<prefix>` is your `cognito_domain_prefix` (use your `aws_region` if you changed it). The prefix must be unused by anyone else in the Region, which is only confirmed when the domain is created. If it is taken, change the prefix here and in both consoles.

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

On the owner's Mac, the Google values are loaded from the macOS keychain. **Run this in the same shell before any plan or deploy:**

```bash
source ~/.config/openchat/google-env.sh
```

Otherwise, put these in the ignored `infra/dev/terraform.tfvars`, or export each as `TF_VAR_<name>`. `terraform.tfvars.example` shows the form with placeholders. Never commit real values or paste them into issues, PRs, or chat.

| Variable | Value |
| --- | --- |
| `enable_cognito` | `true` |
| `cognito_domain_prefix` | Your login prefix (not secret) |
| `google_client_id`, `google_client_secret` | From the Google OAuth client |
| `allowed_sign_in_emails` | The one or two Google addresses that may sign in, as `["...", "..."]`. **Personal data:** never in Git, issues, PRs, logs, or chat |
| `enable_apple` | `true` only if you set up Apple; the `apple_*` values are needed only then |
| `apple_services_id`, `apple_team_id`, `apple_key_id` | From Apple Developer |
| `apple_private_key` | Contents of the `.p8` file |

To avoid copying the Apple key into a second file, export it instead: `export TF_VAR_apple_private_key="$(cat /path/to/AuthKey.p8)"`.

Keep these values in place for every later run, including frontend deployments. With `enable_cognito` missing, the plan fails on `prevent_destroy` rather than deleting the pool.

The secrets and the allowed addresses are also **stored in OpenTofu state** (marking them sensitive only hides them from output). Anyone who can read the state bucket can read them, and a saved plan file holds them too. The addresses are also a Lambda environment variable, readable by anyone allowed to view the function configuration.

### Plan and apply

Run these yourself from a checkout of `main`, after merge. Coding agents do not run them.

```bash
export AWS_PROFILE=your-sso-profile
aws sso login
source ~/.config/openchat/google-env.sh
bash infra/deploy.sh   # plans the whole dev root and asks before applying
```

For the first F-14 apply, expect these sign-in changes: 7 resources to add (log group, IAM role and policy, function, invoke permission, login domain, managed login style) and the user pool changed in place to add the trigger. **Stop if the plan replaces or destroys the user pool.**

The session needs rights for `cognito-idp`, `lambda`, `logs`, and creating and passing the function's IAM role, in addition to the frontend rights below.

Run `tofu -chdir=infra/dev plan` again afterwards and expect no changes.

### Test sign-in locally

Use one approved Google account and one that is not on the list. Run from your checkout of `main`, which holds the backend settings. To test a branch, set `web` to that worktree's `src/web`.

```bash
export AWS_PROFILE=your-sso-profile
aws sso login
web=src/web
tofu -chdir=infra/dev init -backend-config=../backend.hcl
{
  echo "VITE_COGNITO_LOGIN_URL=$(tofu -chdir=infra/dev output -raw cognito_hosted_ui_url)"
  echo "VITE_COGNITO_CLIENT_ID=$(tofu -chdir=infra/dev output -raw cognito_app_client_id)"
  echo "VITE_COGNITO_ISSUER=$(tofu -chdir=infra/dev output -raw cognito_issuer_url)"
} > "$web/.env.local"
(cd "$web" && npm ci && npm run dev)
```

`init` run from `main` uses `main`'s configuration; it only reads outputs here. Then, in a private window with developer tools open and **Preserve log** on:

1. Open <http://localhost:5173/>. Only the sign-in page shows.
2. Choose **Sign in with Google** and use the approved account. You land on `/` with the chat shell and your email. The `authorize` request has `code_challenge_method=S256`, `state`, and `nonce`; the `token` request has a `code_verifier`.
3. Reload. You stay signed in.
4. Leave the tab open for 16 minutes. A second `token` request appears and you stay signed in.
5. In developer tools, change the `openchat.auth.refresh-token` value in session storage to `x` and reload. The page says your session has ended.
6. Sign in again, open a second tab, and sign in there. Choose **Sign out** in one tab. You see a `revoke` request, then `/logout`; both tabs show the sign-in page, and a reload stays signed out.
7. Sign in with the unlisted account. The page says the account isn't allowed, with no Cognito error text, and the address is `/`.
8. Open <http://localhost:5173/auth/callback?code=x&state=y>. The page says sign-in didn't complete.

### Test sign-in on the live site

After the change is merged:

```bash
git switch main && git pull
export AWS_PROFILE=your-sso-profile
aws sso login
source ~/.config/openchat/google-env.sh
bash infra/deploy.sh
```

For the first F-15 deployment, expect the `security_headers` CloudFront function to change in place and the site files to be replaced. **Stop if the plan replaces or destroys the user pool or app client.**

1. `curl -sSI https://openchat.jeffcooper.dev/auth/callback` returns 200, and its `content-security-policy` names `script-src 'self'` and your login domain under `connect-src`.
2. Repeat local steps 1 to 8 against <https://openchat.jeffcooper.dev>. The browser console shows no Content Security Policy errors.
3. Send a message and add several lines in the composer; the layout behaves as before.

To back out, revert the change on `main` and run the script again.

Do not paste callback addresses, tokens, user details, or your addresses into issues, PRs, or chat.

**Record (F-15, 2026-12-24, live site):** the owner reported that sign-in, staying signed in after a reload, sign-out, refusal of an unlisted account, and the sign-in page for a signed-out visitor all passed, with no Content Security Policy errors in the console. A header check confirmed the new policy on `/auth/callback`. Token refresh after 15 minutes, an ended session, and sign-out across two tabs have not been tested live.

**Earlier record (F-14, 2026-12-24, hand-built URL):** an approved account received a code and one user was created (`allow`); an unlisted account received `error=invalid_request` naming `PreSignUp`, and no user was created (`deny`, `not_on_allowlist`). An unverified email, a second approved account, and removing a user have not been tested live.

### Removing access

Removing an address from the list does **not** affect a user who already exists. To remove one:

1. Remove the address from `allowed_sign_in_emails` and apply, so the user cannot be created again. The list cannot be empty; to remove everyone, set `local.sign_in_allowed` to `false` instead.
2. In the Cognito console, open the user, choose **Disable user access**, then **Sign out** of all sessions. A disabled user cannot sign in. Sign-out stops their refresh tokens.
3. A service that checks tokens locally still accepts an already-issued access or ID token until it expires (at most 15 minutes).

Prefer disabling to deleting. The user's `sub` will be the tenant identifier, and a deleted user who signs in again gets a new one. If you do delete, finish step 1 first, or the next sign-in recreates the user.

### Public outputs

| Output | Meaning |
| --- | --- |
| `cognito_user_pool_id` | User pool ID |
| `cognito_app_client_id` | App client ID |
| `cognito_issuer_url` | Token issuer, for validating tokens |
| `cognito_hosted_ui_url` | Login domain |
| `cognito_idp_redirect_uri` | The `/oauth2/idpresponse` URL to register with Google and Apple |
| `cognito_callback_urls` | Application callback URLs on the app client |
| `cognito_logout_urls` | Application sign-out return URLs on the app client |

None of these is a secret. All are null while `enable_cognito` is `false`. Read one with `tofu -chdir=infra/dev output cognito_idp_redirect_uri` after an apply; before that, build the redirect URI from your prefix as described under [Prerequisites outside AWS](#prerequisites-outside-aws).

### Callback and sign-out URLs

| Environment | Callback | Sign-out return |
| --- | --- | --- |
| Local development | `http://localhost:5173/auth/callback` | `http://localhost:5173/` |
| Deployed | `https://openchat.jeffcooper.dev/auth/callback` | `https://openchat.jeffcooper.dev/` |

Matching is exact, including the trailing slash. Override with `cognito_callback_urls` and `cognito_logout_urls`. The app handles `/auth/callback` (F-15). The `cloudfront.net` address is not registered, so sign-in works only on the custom domain. Cognito accepts any port on `localhost` callbacks.

### Browser sign-in (F-15)

The app uses the code flow with PKCE (S256), `state`, and `nonce`, rotates refresh tokens through `/oauth2/token`, and on sign-out revokes the refresh token and visits `/logout`. Cognito verifies a PKCE challenge when one is sent but **does not require one**, so this depends on the app. Token storage, refresh, and the XSS trade-off: [web README](../src/web/README.md#authentication).

### Security decisions

- **No local passwords.** The client lists only `Google`, plus `SignInWithApple` when enabled. The `SignUp` API is disabled. The only direct auth flow left on the client is custom auth, which cannot succeed without challenge Lambdas; this avoids Cognito's default of enabling password flows.
- **Public client.** No client secret, code grant only, no implicit grant. Scopes are `openid`, `email`, `profile`.
- **No account linking.** Nothing links users by matching email. Apple sign-up is denied by the allowlist; its private relay behavior belongs to #125.
- **Allowlist function.** Deny by default (see above). Its role may only write to its own log group, which keeps 14 days; only this user pool can invoke it.
- **Tokens.** Access and ID tokens last 15 minutes; a refresh token lasts 7 days from sign-in, rotates on each use (10-second retry window), and can be revoked. A service that checks tokens locally accepts a revoked access token until it expires.
- **Least privilege and secrets.** No identity pool, so the browser gets no AWS credentials. The only IAM resource is the function's role. Identity credentials are sensitive variables, never in Git or frontend configuration.
- **Detection.** CloudTrail records management changes. The allowlist function logs each sign-up decision. No other user activity logging is configured (that needs the Plus plan).
- **Reliability.** The pool has deletion protection and `prevent_destroy`, because each user's `sub` will be the tenant identifier. There is one Region and no replica.

### Rotation and incidents

- **Google secret:** create a new secret in Google, update the local value, apply, then delete the old one.
- **Apple key:** create a new key, update both `apple_key_id` and `apple_private_key`, apply (a changed key ID replaces the provider), check the app client still lists it with a second `plan`, then revoke the old key. To replace the file under the same key ID, use `-replace='aws_cognito_identity_provider.apple[0]'`.
- **Suspected leak:** revoke the credential at Google or Apple first. To stop all sign-ins, set `local.sign_in_allowed` to `false` and apply, which removes the login domain; existing tokens last until they expire or are revoked.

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
node --test tests/infra/pre-sign-up.test.mjs
```

`init` downloads the providers from the registry. `-backend=false` does not contact AWS.

The [`opentofu-checks` workflow](../.github/workflows/opentofu-checks.yml) runs these checks on every pull request to `main`, with OpenTofu 1.13.13 and no AWS credentials. The committed lock files fix the provider version each run installs.
