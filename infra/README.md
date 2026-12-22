# OpenTofu configuration

**Status:** the remote-state bucket has been bootstrapped. The `dev` root defines the static frontend (F-12), which the owner applied on 2026-12-22. The CloudFront Free plan with WAF was applied the same day. No backend resources are deployed. The bootstrap steps below are needed only for a new account or a rebuild.

| Directory | Purpose | State key |
| --- | --- | --- |
| `bootstrap/` | One-time creation of the remote-state bucket | `bootstrap/terraform.tfstate` |
| `dev/` | The single development root configuration (static frontend) | `dev/terraform.tfstate` |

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
