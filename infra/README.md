# OpenTofu configuration

**Status of the owner's deployment:** since 2027-01-02 the site has run in a new AWS account; `/version.json` reported version 0.61.2 that day. The owner has tried sign-in and chat there. Model calls temporarily go through a role in [another account](model-account/README.md) (#334). The dated records below were made on the old account's copy unless they say otherwise, and have not been repeated. Applied does not mean tested. A new copy starts at [Deploy your own copy](#deploy-your-own-copy). Moving a copy to another account in your organization: [account move](../docs/account-move.md). Running, revoking, incidents, and teardown: [operations guide](../docs/operations.md).

| Directory | Purpose | State key |
| --- | --- | --- |
| `bootstrap/` | One-time creation of the remote-state bucket | `bootstrap/terraform.tfstate` |
| `dev/` | The single development root configuration (static frontend, Cognito, API, chat, saved conversations and memory, model check, tools) | `dev/terraform.tfstate` |
| [`pipeline/`](pipeline/README.md) | Optional: the roles GitHub Actions deploys with, and the alert on their use (#4) | `pipeline/terraform.tfstate` |
| [`model-account/`](model-account/README.md) | Temporary, off unless you apply it: a role in **another account** to call models through (#334) | Local file in the folder, ignored |
| [`tag-test/`](tag-test/README.md) | Temporary test for #234, off unless you apply it. Not part of `deploy.sh`. Remove it once answered | Local file outside the checkout |

## Deploy your own copy

Nothing here is tied to the original owner's domain or AWS account. Work from your own fork or clone, on `main`, on macOS or Linux (Windows has not been tried). Run every command from the repository root unless it starts with `cd`. The commands assume `us-east-1`.

**Get ready**

1. [Set up the AWS account](#new-aws-account): a **Paid account plan**, a sign-in for the command line, and a budget.
2. Install the [tools](#prerequisites).
3. Check, before anything is created:
   - [ ] The account is not on the AWS Free account plan, and uses fewer than 3 CloudFront Free plans. An account on the Free plan cannot subscribe, and the deploy would [fail partway](#if-the-subscription-fails) with a billed firewall left behind.
   - [ ] With your own domain: the zone has no record for the hostname, and any CAA record allows Amazon to issue certificates ([details](#choose-your-address)).
   - [ ] For sign-in and chat: no API Gateway [logging role](#account-wide-logging-role) is set for the account yet, and Bedrock [invocation logging](#before-the-first-apply) is off (`deploy.sh` stops if it is on).

**Deploy**

4. Run the [one-time bootstrap](#one-time-bootstrap-and-state-migration).
5. Copy the settings file, then [choose your address](#choose-your-address): your own domain, or the CloudFront address.

   ```bash
   cp infra/dev/terraform.tfvars.example infra/dev/terraform.tfvars
   ```

6. For sign-in and chat, set up [Google and the Cognito values](#sign-in-f-13-f-14-cognito-with-google-approved-users). Without `enable_cognito = true` you get only the static page, which says sign-in isn't set up.
7. Run `bash infra/deploy.sh`, read the plan, and type `yes`. With Cognito on, this first deploy also asks every model, which is billed, and a new address can take [a few minutes to answer](#checks-the-script-makes).
8. With Cognito on, run it **a second time**: the web build needs addresses that exist only after the first apply.
9. Open the address from `tofu -chdir=infra/dev output -raw site_url`, sign in, and pick a model. If none is offered, see [If no model is offered](#if-no-model-is-offered).
10. [Subscribe to the alarms and deployment emails](#alarms-and-notification).
11. To let someone save conversations **or use memory**, [map each user to a key](#map-the-users-to-keys) and deploy again. Two KMS keys are created, and [billed](../docs/cost.md#saved-conversations-139), with Cognito whether or not anyone is mapped.

To deploy from GitHub Actions after that, see the [deploy pipeline](pipeline/README.md).

Tools and web search are off by default: see [Tools Gateway](#tools-gateway-150) and [Web search](#web-search-241) to turn them on.

To take it all down, see [Remove everything](#remove-everything). A first deployment into an empty account was run once, on 2027-01-01, and needed extra runs; the [fixes](https://github.com/jc9-duck/conceptchat/issues/312) have not been tried on an empty account. The account setup steps below are not recorded as tried.

## Choose your address

| | Custom domain (default) | CloudFront address |
| --- | --- | --- |
| `terraform.tfvars` | `site_domain_name` and `hosted_zone_id` | `use_custom_domain = false`, and neither of the two |
| You need | A domain with a public Route 53 hosted zone in the same account. The hostname is the zone's name or inside it | Nothing |
| Created | ACM certificate, DNS validation record, A and AAAA alias records | None of these |
| Address | `https://<site_domain_name>` | `https://<id>.cloudfront.net`, chosen by AWS |
| Lowest TLS version accepted | 1.2 | 1.0: CloudFront [fixes it](https://docs.aws.amazon.com/cloudfront/latest/APIReference/API_ViewerCertificate.html) for its own certificate. Current browsers still use 1.2 or 1.3 |

Cognito's callback and sign-out URLs and the live API's allowed origin follow from the choice, and `http://localhost:5173` is always added for development. You register nothing about the site with Google: it redirects to the Cognito login domain.

`use_custom_domain` defaults to `true` so that a missing value stops the plan instead of moving a live site off its domain. The plan also stops if it is `false` while either value is still set.

With a custom domain, check before the first apply that the zone has no record for that hostname, and that any CAA record allows Amazon to issue certificates.

**Partly tested:** a first deploy on a CloudFront address ran on 2027-01-01 ([account move](../docs/account-move.md), stage 3) and [found problems](https://github.com/jc9-duck/conceptchat/issues/312), since fixed in code; sign-in and chat on it are not recorded as tested. Switching a deployed site from one mode to the other is also untested; the site's address changes, and the plan destroys or creates the certificate and records.

## State design

- One private S3 bucket with versioning, SSE-S3 encryption (SSE-C blocked), all public access blocked, ACLs disabled (`BucketOwnerEnforced`), and a policy that denies non-TLS requests.
- Locking uses S3 native lock files (`use_lockfile`), which create `<key>.tflock` objects. There is no DynamoDB lock table.
- Environments are separated by state key. A future environment needs its own root configuration and key. Keys share one bucket, so they are not an IAM boundary unless policies scope access by key.
- State can contain sensitive values. Treat read access to the bucket as sensitive.
- Not included: access logging, a customer-managed KMS key, cross-region replication, and expiry of old object versions.

## New AWS account

Skip what you already have. These steps follow AWS's documentation as read on 2026-12-29 and have not been tried. Follow the current pages if the screens differ.

**Create it** with [Sign up for AWS (advanced)](https://docs.aws.amazon.com/accounts/latest/reference/getting-started.html), not Sign up for AWS (new). The new experience [does not offer](https://docs.aws.amazon.com/accounts/latest/reference/sign-up-for-aws.html) AWS Marketplace, fine-grained permissions, or a choice of Region, and this guide was not written for it. At "Choose your account plan", pick the **Paid account plan**. AWS says [Free Tier accounts cannot use CloudFront flat-rate plans](https://docs.aws.amazon.com/PricingPlanManager/latest/UserGuide/plans.html), which the site needs. An account already on the Free plan can [upgrade](https://docs.aws.amazon.com/awsaccountbilling/latest/aboutv2/free-tier-plans.html). Whether a Paid account that still has sign-up credits can subscribe has not been tried. On the Paid plan you pay for what the credits do not cover.

**Sign in from the command line** with IAM Identity Center. Do not use the root user for the deploy.

1. Sign in as the root user and turn on multi-factor authentication.
2. In the IAM Identity Center console, choose the Region US East (N. Virginia) and [enable an organization instance](https://docs.aws.amazon.com/singlesignon/latest/userguide/enable-identity-center.html). This also creates an AWS organization. AWS says that for a free tier account this upgrades it to the Paid plan and **its free tier credits expire immediately**.
3. [Add a user](https://docs.aws.amazon.com/singlesignon/latest/userguide/quick-start-default-idc.html) for yourself, create the predefined `AdministratorAccess` permission set, and assign both to your account.
4. Create the CLI profile. The wizard asks for the access portal URL (shown in the Identity Center console), the SSO Region (`us-east-1`), the default Region (`us-east-1`), and a profile name. Use that name wherever this guide says `your-sso-profile`.

   ```bash
   aws configure sso
   ```

**Permissions.** `AdministratorAccess` is what this guide assumes. A narrower set for manual deploys has not been worked out; the optional [pipeline](pipeline/README.md) has its own narrow roles, which cannot create a deployment. The deploy and its checks manage S3, CloudFront, WAF, `pricingplanmanager`, ACM, Route 53, Cognito, Lambda, CloudWatch and its logs, IAM (roles, policies, an OIDC provider), API Gateway, SNS, DynamoDB, KMS, EventBridge Scheduler, Bedrock, and, with tools or web search on, Bedrock AgentCore. This is the identity you deploy with; the app's own roles are much narrower.

**Set a budget.** Nothing here creates one. In the Billing and Cost Management console, choose **Budgets**, then [create](https://docs.aws.amazon.com/cost-management/latest/userguide/budgets-create.html) a monthly cost budget with your email address. It only warns, after a delay, and does not stop spending ([cost inventory](../docs/cost.md#budgets-are-not-a-spending-cap)). If your new user is refused the page, sign in as the root user and [activate IAM access](https://docs.aws.amazon.com/cost-management/latest/userguide/control-access-billing.html) to billing.

## Prerequisites

- Git, `curl`, `openssl`, and Bash.
- Node.js 22 LTS (22.13 or later, below 23), with npm.
- OpenTofu 1.10 or later (below 2.0). Terraform is not supported.
- AWS CLI v2, with an [IAM Identity Center profile](#new-aws-account).
- A globally unique bucket name that you choose (step 1 below generates one).
- For sign-in: a Google account that can create an OAuth client.
  Apple sign-in is optional, off by default, and needs a paid Apple Developer Program membership ([provider setup](#sign-in-f-13-f-14-cognito-with-google-approved-users)).
- For chat: model licenses you accept. The models keep their own license terms, which the repository's MIT license does not replace. New models in an [approved family](../config/README.md#which-models-are-offered) are offered **without a review of their license or data terms**, so check the terms yourself. Some models also need a license or AWS Marketplace agreement, or a use-case form, in your account before first use ([model access](https://docs.aws.amazon.com/bedrock/latest/userguide/model-access.html)).

These steps are run manually by the person who owns the AWS account. Coding agents do not run them (see [AGENTS.md](../AGENTS.md)).

## One-time bootstrap and state migration

Run from a checkout of `main`, not from a feature worktree that will be removed: until step 4 succeeds, the only copy of the bootstrap state is a local file.

1. Sign in and generate a unique bucket name. Replace the profile name.

   ```bash
   export AWS_PROFILE=your-sso-profile
   aws sso login
   aws sts get-caller-identity   # confirm this is the intended account
   export TF_VAR_state_bucket_name="openchat-tfstate-$(openssl rand -hex 4)"
   export TF_VAR_owner_tag="your-name"   # optional; the Owner tag, default "openchat"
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
   cd ../..
   tofu -chdir=infra/dev init -backend-config=../backend.hcl
   ```

   You are back at the repository root. Planning this root also needs the inputs in [Static frontend](#static-frontend-f-12).

Each directory has a committed `.terraform.lock.hcl` that fixes the provider build. Commit any change to it through a pull request.

## Using a new checkout

Recreate the two ignored files (`infra/backend.hcl`, and `infra/bootstrap/backend.tf` if you need the bootstrap root), then run `tofu init -backend-config=../backend.hcl`. The bootstrap root also needs `TF_VAR_state_bucket_name` set to the existing bucket name. Do not repeat the bootstrap: without `backend.tf`, the bootstrap root starts from empty local state and tries to create a bucket that already exists.

## Static frontend (F-12)

`dev/frontend.tf` defines a private S3 bucket, a CloudFront distribution that reads it through Origin Access Control, a WAF web ACL with one rate-based rule, a CloudFront Free plan subscription covering both (and, [if you ask](#cover-the-hosted-zone-with-the-plan-310), your hosted zone), and, with a [custom domain](#choose-your-address), an ACM certificate in `us-east-1` validated by DNS and Route 53 A and AAAA alias records. It uploads `src/web/dist` as S3 objects, so OpenTofu is the deployment mechanism; there is no `aws s3 sync` step. Costs: [docs/cost.md](../docs/cost.md).

### What you must supply

| Input | How | Notes |
| --- | --- | --- |
| `site_domain_name`, `hosted_zone_id`, or `use_custom_domain = false` | `infra/dev/terraform.tfvars` (copy `terraform.tfvars.example`) or `TF_VAR_*` | See [Choose your address](#choose-your-address). The plan fails if the zone does not contain the hostname, or is private |
| `infra/backend.hcl` | Existing ignored file | Recreate it in a new checkout (see above) |
| AWS session | `aws sso login` | Needs rights to manage S3, CloudFront, ACM, WAF, Route 53 records, and `pricingplanmanager` subscriptions |
| Plan eligibility | Check the account before applying | Not on the AWS Free account plan ([new accounts](#new-aws-account)), and fewer than 3 Free plans in use |
| A fresh build | `npm ci && npm run build` in `src/web` | Node.js 22 LTS |

The bucket name is generated and the account ID is read at plan time, so neither goes in Git. `aws_region` (default `us-east-1`) and `owner_tag` (the `Owner` tag, default `openchat`) can be overridden.

### Deploy or update

Run this yourself from a checkout of `main`. Coding agents do not run it.

```bash
export AWS_PROFILE=your-sso-profile
aws sso login
bash infra/deploy.sh
```

[`deploy.sh`](deploy.sh) stops unless `main` is clean and matches `origin/main` and the AWS session works. It then runs `init`, reads the public sign-in settings from the OpenTofu outputs, builds the site with them, runs `plan`, [checks that Bedrock invocation logging is off](#before-the-first-apply), and applies only after you type `yes`. The saved plan holds secrets, so the script creates it readable by your account only (a volume that ignores file ownership does not enforce that). It deletes the saved plan, checks that the site returns 200, and checks that `/version.json` [matches the deployed commit](#deployed-version-151). A run that applied changes and got that far then sends a [deployment email](#deployment-email-269).

**Two kinds of ignored file get special handling** (#38), because Git's checks do not see them:

- An OpenTofu override file in `infra/dev` (`override.tf`, `*_override.tf`, and their `.json` and `.tofu` forms) stops the script before it runs OpenTofu. Move it out of the folder.
- The web build reads no `.env` file. The script passes every setting itself, so your `src/web/.env.local` for local development can stay where it is.

Other ignored files are still used, for example `terraform.tfvars` and `config/tools.local.json`.

**The installs and builds do not get your AWS session** (#177). They run third-party code, so `deploy.sh` runs each through [`isolate.sh`](isolate.sh), which passes none of your shell's variables and gives it an empty home directory.

- On macOS a [sandbox](build-sandbox.sb) also stops that code reading `~/.aws`, `~/.ssh`, `~/.config`, the keychain and `infra/`, or writing anywhere but `node_modules`, `dist`, and the TypeScript build file.
- **On Linux there is no sandbox**, and it says so: the code can still read the AWS files on disk.
- Packages are downloaded again on every deploy, and `~/.npmrc` and proxy variables are not read. A registry or proxy set there does not apply.
- It can still use the network and read your other files. `npm ci` and `npm run` commands you run yourself are not sandboxed.

- OpenTofu publishes whatever is in `dist`. If you run `tofu` directly instead of the script, build first and do not rebuild between `plan` and `apply`. A build without the [sign-in settings](../src/web/README.md#sign-in-settings) publishes a site nobody can sign in to, and so does a local `.env.local` pointing elsewhere, so prefer the script.
- On a first Cognito apply there are no outputs yet: the script warns, and you run it a second time.
- The first apply waits for certificate validation and for the distribution to deploy, which takes several minutes.
- HTML is served with `no-cache`, so updates need no invalidation. Files under `assets/` are cached for a year under content-hashed names.
- An update removes the previous hashed files. A tab left open keeps working from what it already loaded; if the app later splits code into lazy chunks, revisit this.
- Paths whose last segment has no dot are served `index.html` (`dev/functions/spa-rewrite.js`). A client route containing a dot in its last segment would need a change there.

#### Checks the script makes

After the apply, in this order:

1. The [model check](#model-check-154-162), when this run asks for it. It goes first so that a check below that fails cannot skip it (#312).
2. The site answers 200 and its `/version.json` matches ([below](#deployed-version-151)).
3. The API's `/health` answers 200.

A new API or distribution can refuse requests for a few minutes: on a first deploy into an empty account, `/health` returned 403 (#312). The script asks again every 10 seconds, for up to 600 seconds for the site and for `/health` each. To change that limit: `DEPLOY_HEALTH_WAIT_SECONDS=900 bash infra/deploy.sh`. A check that still fails stops the script; run it again later. Waiting adds no charge of its own beyond the requests.

### Deployed version (#151)

The app shows `v<major>.<minor>.<patch> · <short commit>`, signed in or out, with the commit date on hover. It is the version **deployed**, not the latest one merged: merging deploys nothing, so the two differ until you run `deploy.sh`.

- [`version.mjs`](version.mjs) computes the number from the first-parent commits since the commit in [`version-baseline`](version-baseline). On `main` that is one for each merged pull request, so nobody edits a version file. A deploy after several merges can move up by several.
- **The rule (#251).** A new feature raises `<minor>` and resets `<patch>`, once per feature. Everything else (later parts of a feature, fixes, docs, tests, chores) raises `<patch>`, which is the default. To mark a feature, see [Version numbers](../CONTRIBUTING.md#version-numbers).
- `<major>` is 0 until a merge brings in the line `Release: major` (#42), which only the owner decides to add: see [releasing](../docs/releases/README.md).
- Up to `0.48.0` (commit `2a37bb1`, named in the script) each merge raised `<minor>`. Those numbers are kept, so the version never goes backwards.
- The baseline is the `main` commit just before the merge of the pull request that added versions, which was `0.1.0`. Leave it and the `0.48.0` commit alone: changing either renumbers builds. Moving to `1.0.0` changes neither.
- `deploy.sh` passes the version, commit, and commit date (UTC) to the build and publishes the same three values at `/version.json`, with `Cache-Control: no-store`. The managed cache policy can still hold a file at CloudFront for its 1-second minimum.
- After the apply, or when there is nothing to apply, the script reads the live `/version.json` for about a minute and fails unless it matches. A failure means the site may not be running this commit; anything already applied stays applied. Run the script again, or read the file with `curl -sS "$site/version.json"` (`$site` is set [below](#checks-after-an-apply)).
- A shallow clone deploys with a warning and shows `Unknown version` with the commit, because it can lack the commits that mark a feature. `git fetch --unshallow` fixes it. A build made any other way, including `npm run dev`, CI, and a downloaded copy, shows `Development build`.
- Running `tofu` directly after a plain `npm run build` removes `/version.json` from the site.

The values are public: they name a commit in this repository and nothing about your account. The page gets them at build time, so the Content Security Policy is unchanged. No new cost driver beyond one small S3 object. To roll back, revert on `main` and deploy; the number still goes up, because a revert is another merge.

### Free plan apply record

Applied on 2026-12-22 by a coding agent, at the owner's explicit request. The first `apply` created the web ACL and function, then failed with `ResponseHeadersPolicyInUse`: OpenTofu tried to delete the old response headers policy before the distribution stopped using it. It was finished with a targeted apply of `aws_cloudfront_distribution.site`, then a normal `plan` and `apply`.

Afterwards the subscription was `ACTIVE` with the distribution and web ACL, and a further `plan` showed no changes. The home page and a client route returned 200 with the security headers, the JavaScript file returned 200, HTTP returned 301, and a missing asset and direct S3 access returned 403. The rate limit was not load tested.

### Cover the hosted zone with the plan (#310)

Custom domain only, and off by default. With `attach_zone_to_plan = true` in `terraform.tfvars`, the next deploy adds your `hosted_zone_id` zone to the site's plan. The plan then [covers the zone's standard costs](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/flat-rate-pricing-plan.html): the monthly zone fee, records, and queries. **This has not been applied or tried.**

Before you turn it on, check:

- **The whole zone is attached,** with every record in it, not only the site's.
- AWS requires the zone to be in the same account as the distribution, to cover the site's name, and, on the Free plan, to hold **at most 50 records**.
- Alias queries to CloudFront are unlimited. Other queries, including those for your mail and other records, have an allowance of 1 million a month on the Free plan. Above it, AWS may detach the zone, which returns it to normal billing. The next deploy would try to attach it again.
- Each plan covers at most one apex domain. AWS's pages do not say whether a zone for a **subdomain** (such as one [delegated for an account move](../docs/account-move.md)) is accepted.
- DNSSEC key costs, health checks and DNS query logs are not covered.
- Route 53 [charges a zone when it is created and on the first of each month](https://aws.amazon.com/route53/pricing/), not prorated. AWS's pages do not say that attaching refunds a charge already made.

Run `bash infra/deploy.sh` and read the plan. Expect `aws_pricingplanmanager_subscription.site` to be **updated in place**, adding one ARN to `resource_arns`. In the provider (6.75.0), that calls [`AssociateResourcesToSubscription`](https://docs.aws.amazon.com/PricingPlanManager/latest/UserGuide/getting-started-pricingplanmanager-api.html) and does not cancel or replace the plan. **Answer no if the plan replaces or destroys the subscription, web ACL, distribution, or zone records.**

If AWS refuses the zone, the apply stops with its error. Check that the plan is still active in the CloudFront console (**Manage Plan** on the distribution) before doing anything else; whether a refusal can leave it otherwise is not confirmed. Then set the value back to `false`.

Turning it off again removes only the zone from the plan, and the zone returns to normal billing. AWS does not let an attached zone be deleted. Removing the deployment cancels the plan first.

**If you attached the zone by hand** in the console, set this to `true` before your next deploy. Otherwise the deploy detaches it.

### If the subscription fails

A failed apply can leave the web ACL created, and outside a plan it is billed (see [docs/cost.md](../docs/cost.md)). Do not leave it that way. Fix the cause and run `bash infra/deploy.sh` again promptly: [upgrade from the Free plan](#new-aws-account), or cancel a Free plan you no longer need if you already have 3.

If you cannot fix it soon, remove the web ACL. OpenTofu also destroys everything that depends on it, including the distribution (so the site goes down), and, on the CloudFront address, the app client. Load your settings as for a deploy, then:

```bash
export AWS_PROFILE=your-sso-profile
aws sso login
if [ -f ~/.config/openchat/google-env.sh ]; then source ~/.config/openchat/google-env.sh; fi
tofu -chdir=infra/dev destroy -target=aws_wafv2_web_acl.site
```

Read the list before typing `yes`. **Answer no if it names the user pool, a KMS key, or the conversations bucket or table.** The next deploy creates what was removed. This has not been tried.

While a distribution is on a plan, AWS refuses to remove or replace its web ACL or delete the distribution. Cancel the plan first (a Free plan cancels immediately); renaming the web ACL counts as replacing it.

### Checks after an apply

On 2026-12-22 the owner ran `tofu plan` (17 to add, 0 to change, 0 to destroy) and `tofu apply`. Afterwards:

- The home page returned 200 with the security headers and `no-cache` (owner and agent), and rendered in the owner's browser.
- A client route returned 200, HTTP returned 301 to HTTPS, and a missing asset returned 403.
- The JavaScript file was served with Brotli compression and immutable caching, and a second request was a CloudFront cache hit.

- Without credentials, reading `index.html` from the bucket and listing the bucket both returned 403, and all four Block Public Access settings were on.

The browser console was not reported.

A Mac that looked the name up before the record existed may keep failing to resolve it for a while; flushing the DNS cache is `sudo dscacheutil -flushcache; sudo killall -HUP mDNSResponder`.

The commands in this runbook use `$site` for the site's address. Set it first:

```bash
site="$(tofu -chdir=infra/dev output -raw site_url)"
curl -sSI "$site/"           # 200, security headers, cache-control: no-cache
curl -sSI "$site/some/route" # 200, the same HTML
curl -sSI "http://${site#https://}/" # 301 to https
curl -sSI "https://$(tofu -chdir=infra/dev output -raw site_bucket_name).s3.amazonaws.com/index.html"  # 403
```

Also load the site in a browser and confirm the console shows no errors.

### Design decisions

**Security.** The bucket is private (all public access blocked, ACLs disabled). Only this distribution, in this account, may read objects, and non-TLS requests are denied. CloudFront signs every origin request and redirects HTTP to HTTPS. It requires TLS 1.2 or later with a custom domain; on the CloudFront address the minimum is TLS 1.0 ([why](#choose-your-address)). Encryption at rest is SSE-S3; a KMS key would add a fixed charge to protect files that are public once served. Successful responses carry HSTS, `nosniff`, `X-Frame-Options: DENY`, a referrer policy, and a CSP that allows only the site's own scripts and styles, connections to itself, the Cognito login domain (F-15), and the live API, and images from itself, `data:` URLs, and Google's avatar host `https://lh3.googleusercontent.com` (#202). They also carry a `Permissions-Policy` that turns off camera, microphone, location, payment and USB, and `Cross-Origin-Opener-Policy: same-origin`. The Free plan does not allow a custom response headers policy, so a CloudFront Function (`dev/functions/security-headers.js`) sets these values. CloudFront does not run it for origin errors (status 400 and above); those get the managed `SecurityHeadersPolicy`, which has no CSP and uses `X-Frame-Options: SAMEORIGIN`. The frontend has [public build-time settings](../src/web/README.md#sign-in-settings) and no secrets. No IAM users, roles, or keys are created.

**Logging.** CloudFront access logs are off: the site is static, and logs would store visitor IP addresses. The trade-off is no request-level record for investigating abuse. CloudTrail event history still records management changes.

**WAF and pricing.** One web ACL with one rate-based rule (500 requests per 5 minutes per IP address), covered by the CloudFront Free plan. It is not a spending cap or a full web-attack rule set. WAF keeps sampled requests, which include visitor IP addresses, for console viewing; WAF logging is not configured.

**Reliability.** S3 and CloudFront are managed services with one origin Region and no failover. The bucket is not versioned because every file can be rebuilt from Git; to roll back, check out the earlier commit, build, and apply.

**Operations.** One root, no modules, no CI deployment yet. Deployment is a manual `plan` and `apply`.

**Performance and sustainability.** Compression, edge caching, and HTTP/3 are on, and nothing runs while idle. `PriceClass_All` and no geographic restriction give global access to the site from every edge location; under the flat rate this adds no charge. The setup is sized to keep MVP cost down, and the API runs in one Region ([global access and cost](../docs/cost.md#global-access-and-what-keeps-the-cost-down)).

## Sign-in (F-13, F-14): Cognito with Google, approved users

`dev/cognito.tf` defines a user pool (Essentials plan), a public app client, a Google identity provider, and the login domain. `dev/pre-sign-up.tf` defines the sign-up allowlist (F-14). Sign in with Apple is defined but off unless `enable_apple` is `true`; it is deferred (#125).

**Applied:** the owner applied the F-13 resources (pool, app client, Google provider) and then, on 2026-12-24, F-14 (allowlist, login domain, managed login style): 7 added, 1 changed, 0 destroyed, and a second plan showed no changes. It is all off unless `enable_cognito` is `true`.

### Sign-up allowlist (F-14)

Cognito creates a user for any Google account that completes a federated sign-in; admin-only sign-up does not stop it. The pre-sign-up function (`dev/functions/pre-sign-up.mjs`) therefore denies by default. It allows a user only when all of these hold:

- the trigger is a federated sign-up (`PreSignUp_ExternalProvider`);
- the provider is Google (so Apple users are denied, even with `enable_apple`);
- the email is verified;
- the email is one of the addresses in `allowed_sign_in_emails` (at most 10), compared without regard to case. Aliases such as `name+tag@` and dot variants do not match.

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

Put these in the ignored `infra/dev/terraform.tfvars`, or export each as `TF_VAR_<name>`. `terraform.tfvars.example` shows the form with placeholders. Never commit real values or paste them into issues, PRs, or chat.

The commands in this runbook also load `~/.config/openchat/google-env.sh` if it exists. It is optional: a private file of your own that exports some of these as `TF_VAR_<name>`, for example from a keychain. You do not need one.

| Variable | Value |
| --- | --- |
| `enable_cognito` | `true` |
| `cognito_domain_prefix` | Your login prefix (not secret) |
| `google_client_id`, `google_client_secret` | From the Google OAuth client |
| `allowed_sign_in_emails` | The Google addresses that may sign in, at most 10, as `["...", "..."]`. **Personal data:** never in Git, issues, PRs, logs, or chat |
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
if [ -f ~/.config/openchat/google-env.sh ]; then source ~/.config/openchat/google-env.sh; fi
bash infra/deploy.sh   # plans the whole dev root and asks before applying
```

**Stop if a plan for an existing deployment replaces or destroys the user pool.**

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

1. Open <http://localhost:5173/>. Only the main page shows, with **Sign in with Google** at its top.
2. Choose **Sign in with Google** and use the approved account. You land on `/` with the chat shell and your email. The `authorize` request has `code_challenge_method=S256`, `state`, and `nonce`; the `token` request has a `code_verifier`.
3. Reload. You stay signed in.
4. Leave the tab open for 16 minutes. A second `token` request appears and you stay signed in.
5. In developer tools, change the `openchat.auth.refresh-token` value in session storage to `x` and reload. The page says your session has ended.
6. Sign in again, open a second tab, and sign in there. Choose **Sign out** in one tab. You see a `revoke` request, then `/logout`; both tabs show the main page, and a reload stays signed out.
7. Sign in with the unlisted account. The page says the account isn't allowed, with no Cognito error text, and the address is `/`.
8. Open <http://localhost:5173/auth/callback?code=x&state=y>. The page says sign-in didn't complete.

### Test sign-in on the live site

After the change is merged:

```bash
git switch main && git pull --ff-only
export AWS_PROFILE=your-sso-profile
aws sso login
if [ -f ~/.config/openchat/google-env.sh ]; then source ~/.config/openchat/google-env.sh; fi
bash infra/deploy.sh
```

**Stop if a plan for an existing deployment replaces or destroys the user pool or app client.**

1. `curl -sSI "$site/auth/callback"` ([`$site`](#checks-after-an-apply)) returns 200, and its `content-security-policy` names `script-src 'self'` and your login domain under `connect-src`.
2. Repeat local steps 1 to 8 against your site. The browser console shows no Content Security Policy errors.
3. Send a message and add several lines in the composer; the layout behaves as before.

To back out, revert the change on `main` and run the script again.

Do not paste callback addresses, tokens, user details, or your addresses into issues, PRs, or chat.

**Record (F-15, 2026-12-24, live site):** the owner reported that sign-in, staying signed in after a reload, sign-out, refusal of an unlisted account, and the sign-in page for a signed-out visitor all passed, with no Content Security Policy errors in the console. A header check confirmed the new policy on `/auth/callback`. Token refresh after 15 minutes, an ended session, and sign-out across two tabs have not been tested live.

**Earlier record (F-14, 2026-12-24, hand-built URL):** an approved account received a code and one user was created (`allow`); an unlisted account received `error=invalid_request` naming `PreSignUp`, and no user was created (`deny`, `not_on_allowlist`). An unverified email, a second approved account, and removing a user have not been tested live.

### Removing access

Removing an address from the list does **not** affect a user who already exists. To stop their spending at once, without a deploy, [remove their budget](#spending-budgets-228). To remove one:

1. Remove the address from `allowed_sign_in_emails` (for an [invited](#invite-a-user-so-they-can-save-at-once-234) user, follow **Remove someone** there) and apply, so the user cannot be created again. The list cannot be empty; to remove everyone, set `local.sign_in_allowed` to `false` instead.
2. In the Cognito console, open the user, choose **Disable user access**, then **Sign out** of all sessions. A disabled user cannot sign in. Sign-out stops their refresh tokens.
3. A service that checks tokens locally still accepts an already-issued access or ID token until it expires (at most 15 minutes). AWS credentials the user obtained directly with their ID token last up to an hour, and reach only their own data ([more](../docs/operations.md#revoking-a-user)).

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
| Deployed | `<site_url>/auth/callback` | `<site_url>/` |

Both are derived from the [site's address](#choose-your-address). Matching is exact, including the trailing slash. Setting `cognito_callback_urls` or `cognito_logout_urls` replaces the whole list, localhost included. The app handles `/auth/callback` (F-15). With a custom domain, the `cloudfront.net` address is not registered, so sign-in works only on the domain. Cognito accepts any port on `localhost` callbacks.

### Profile picture (#202)

The Google provider maps `picture` to the Cognito `picture` attribute. It is a standard attribute, so the pool's schema does not change, and the app client sets no `read_attributes` or `write_attributes`, so it keeps Cognito's default access to standard attributes. A mapped attribute must be writable, or federated sign-in fails.

**In the plan for this change**, the only Cognito resource listed is `aws_cognito_identity_provider.google[0]`, **updated in-place** (`attribute_mapping` gains `picture`). The provider replaces this resource only when its name, type, or pool changes. `aws_cloudfront_function.security_headers` is also updated in-place, and the site files change. **Answer no if the user pool or app client is listed at all.** A new pool gives every user a new `sub`, which loses access to saved conversations and memories.

After applying, sign out and in again. The live site's security header allowed the picture's host on 2026-12-31, so the later deploys carried this change. Seeing the picture after sign-in is not recorded.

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

## Base API (F-16, F-17)

`dev/api.tf` defines two Regional REST APIs from one definition: `openchat-dev-web` for the live site and `openchat-dev-local` for `http://localhost:5173`. Each allows only its own browser origin. They share the Lambda functions from [`src/api`](../src/api/README.md): `GET /health` (no authorization), `GET /me` (Cognito access token; returns only `sub`), `GET /models`, [`POST /chat`](#chat-f-29-f-30), [`/conversations`](#saved-conversations-139), and [`/memories`](#memory-165). They exist only with `enable_cognito = true`.

**Applied on 2026-12-25.** See [what was verified](#verified-on-2026-12-25).

### Account-wide logging role

API Gateway writes logs with one IAM role **per account and Region**, set on the account rather than on an API. This stack sets it (`aws_api_gateway_account`) to a role with the AWS managed policy `AmazonAPIGatewayPushToCloudWatchLogs`.

- It applies to **every** REST and WebSocket API in the account in that Region. It turns no logging on for them, but lets them enable it. The policy can write to all log groups there.
- OpenTofu manages it. It has `prevent_destroy`, because destroying it clears the setting for the whole Region and would stop other APIs' logging.
- It replaces whatever is set. Before the first apply, check that nothing is:

  ```bash
  aws apigateway get-account --region us-east-1 --query cloudwatchRoleArn
  ```

  Expect `null`. **If it shows a role, stop** and decide which role should own the setting.
- To tear this stack down without affecting other APIs, first remove `aws_api_gateway_account.main[0]` and the role and attachment from state (`tofu state rm`), then delete the blocks.

### Deploy

From a checkout of `main`, after merge:

```bash
git switch main && git pull --ff-only
export AWS_PROFILE=your-sso-profile
aws sso login
if [ -f ~/.config/openchat/google-env.sh ]; then source ~/.config/openchat/google-env.sh; fi
bash infra/deploy.sh
```

The script builds the functions, plans, and applies only after you type `yes`. `bash infra/deploy.sh --yes` skips that question and applies whatever the plan says, including anything it destroys, so use it only for a change you have already planned or do not need to review. **Run it a second time** after the first API apply: the web build needs the API address, which exists only afterwards. The second plan should change only the site files.

**Stop if a plan for an existing deployment replaces or destroys the user pool or app client.**

To run `tofu plan` directly instead, build first: `(cd src/api && npm ci && npm run build)`.

The session also needs rights for `apigateway`, `cloudwatch` alarms, `sns`, and attaching the managed policy to the new role.

**Check after the first deploy with #312.** The plan should add two `terraform_data.authorizer_no_cache` resources and publish a new deployment of each API. Afterwards this should print `[0]` for each API:

```bash
for id in $(aws apigateway get-rest-apis --region "$region" --query "items[?starts_with(name, 'openchat-dev-')].id" --output text); do
  aws apigateway get-authorizers --region "$region" --rest-api-id "$id" --query 'items[].authorizerResultTtlInSeconds' --output json --no-cli-pager
done
```

`$region` is the Region you deploy to.

### Alarms and notification

| Alarm | Fires when |
| --- | --- |
| `openchat-dev-api-5xx` | The live API returns any server error in 5 minutes |
| `openchat-dev-me-duration` | Identity function p95 duration is 3 seconds or more for 15 minutes |
| `openchat-dev-me-errors` | The identity function fails |
| `openchat-dev-me-throttles` | The identity function is throttled |
| `openchat-dev-chat-errors` | The chat function crashes or reaches its 180-second timeout |
| `openchat-dev-chat-throttles` | The chat function is throttled |
| `openchat-dev-chat-failures` | A chat fails, including partway through a reply (HTTP 200, so not a 5xx) |
| `openchat-dev-chat-duration` | A chat runs for 150 seconds or more |
| `openchat-dev-chat-volume` | 30 or more chat requests in an hour |
| `openchat-dev-conversations-errors` | The saved-conversations function crashes or times out |

There is no API-wide latency alarm: a streamed reply lasts as long as the model writes, so every normal chat would trip it. Health latency is therefore not alarmed. `chat-failures` reads a metric from the `chat_failed:` log line, and `chat-volume` counts calls to the chat function, whichever model they ask for, including refused ones.

They notify the SNS topic `openchat-dev-alarms`, which has no subscriber until you add one, once. This keeps your address out of Git and state:

```bash
aws sns subscribe --region us-east-1 --protocol email \
  --topic-arn "$(tofu -chdir=infra/dev output -raw alarm_topic_arn)" \
  --notification-endpoint 'you@example.com'
```

Then confirm with the link in the email. **Until you do, alarms notify nobody.** Test delivery with `aws cloudwatch set-alarm-state --region us-east-1 --alarm-name openchat-dev-api-5xx --state-value ALARM --state-reason test`; it returns to `OK` by itself. The topic is not encrypted: messages hold alarm names, metric values, and, for [deployment emails](#deployment-email-269), the version, commit and time only.

The local API has no API alarm; the function alarms cover both.

### Deployment email (#269)

`deploy.sh` publishes one short message to the same topic when a deployment completes, so the subscription above covers both. The subject is `ConceptChat deployed v<version>`; the body holds the version, commit and time (UTC), and no account ID, address or email. SNS adds its own footer with an unsubscribe link and the topic's ARN, which includes your account ID, so treat a forwarded notice accordingly.

- Sent only when the run applied a plan and every later check passed. A declined or failed run sends nothing, and neither does a run with nothing to change. If an apply succeeds but a later check fails, running the script again usually finds nothing to change, so that deployment gets no email.
- It uses your own AWS session (`sns:Publish`), so no role or policy changes. A failed publish prints a warning and the deploy still succeeds.
- The topic exists only with `enable_cognito = true`. Without it, or with no confirmed subscriber, nothing is emailed.
- Running `tofu apply` directly sends nothing.

**Set up, once.** Skip this if you already subscribed to the alarms. This prints how many subscriptions are confirmed, without printing any address:

```bash
aws sns get-topic-attributes --region us-east-1 \
  --topic-arn "$(tofu -chdir=infra/dev output -raw alarm_topic_arn)" \
  --query Attributes.SubscriptionsConfirmed --output text
```

If it prints `0`, run the `aws sns subscribe` command [above](#alarms-and-notification) with your address in place of the placeholder, open the message from AWS (check spam), and follow its confirmation link. Then run the check again: it should print `1`. Do not put your address in any file in this repository.

**Record (2026-12-31, owner's deployment):** a deployment email arrived. Its version and commit were not recorded as compared, and no alarm has been test-fired.

**Check after a deploy.** The script ends with `Sending the deployment notice` and `Published.`, and an email arrives within a few minutes whose version and commit match the script's `Version ..., commit ...` line.

### Live tests

Do not paste tokens or your `sub` into issues, PRs, or chat.

1. Health, 401, and CORS on both APIs. When asked for a token, press Enter the first time:

   ```bash
   bash tests/live/api-smoke.sh "$(tofu -chdir=infra/dev output -raw api_url)" "$(tofu -chdir=infra/dev output -raw site_url)"
   bash tests/live/api-smoke.sh "$(tofu -chdir=infra/dev output -raw api_local_url)" http://localhost:5173
   ```

2. **200 in the browser.** Sign in at your site. The page shows **API access verified**, with no CSP or CORS errors in the console.
3. **200 and altered token with curl.** In developer tools, Network tab, reload, open the `me` request, and copy the `Authorization` request header's value. Run the first command in step 1 again and paste it at the hidden prompt. Expect 200, then `PASS altered signature (401)`.
4. **Expired token.** Wait 16 minutes and run it again with the same copied value. Expect 401.
5. **ID token.** In the `token` request's response, copy `id_token` and use it at the prompt. Expect 401.
6. **Local.** Put `VITE_API_URL` from `api_local_url` in `src/web/.env.local` (with the sign-in settings below), run `npm run dev`, and sign in: the page shows **API access verified**.
7. **Logs.** In the `/aws/apigateway/openchat-dev-web` log group, check that entries hold no token, header, or user detail.

A token from another app client is covered only by unit tests: the pool has one client.

A new deployment took about a minute to answer every request with the new behavior, so wait before retesting after a change.

### Verified on 2026-12-25

| Check | Result |
|---|---|
| Health 200, missing and malformed token 401, on both APIs | Passed |
| Preflight 200 and a foreign origin not echoed, on both APIs | Passed |
| Sign in on the live site, then `GET /me` returns only `sub` | Passed |
| Access token 200, ID token 401 | Passed |
| Bad signature 401 | First answered 403; fixed in [#135](https://github.com/jc9-duck/conceptchat/pull/135), then passed with a made-up token |
| Expired access token 401 | Passed, 90 seconds after expiry |
| Live API access log holds no tokens or email addresses | Passed |

Not verified: sign-in from a local dev server, the browser console on the live page, the local API's access log, alarm email delivery, and a token from another app client.

### Security and reliability decisions

- **Identity.** Access tokens only, `client_id` checked in the function, tenant from `sub`. No authorizer result cache and no API cache. Creating an authorizer with 0 still left it at 300 seconds on a first apply (#312), so each new authorizer is then updated to 0 with the AWS CLI, before the API is deployed (`terraform_data.authorizer_no_cache` in `dev/api.tf`). An apply run with `tofu` directly therefore needs the CLI too. This has not been tried on an empty account.
- **Least privilege.** The health and identity roles may only write to their own log groups; the chat role may also invoke the [approved model families](../config/README.md), read the model check's result, update the count table, and, with tools or web search on, call the one Gateway; the model list role may also read the model check's result; the conversations function may only write its logs ([its data access](#saved-conversations-139) comes from the user). Only its routes on these two APIs may invoke each route's function.
- **Throttling.** Per method (every method except `POST /chat`, which is [lower](#settings)): 2 requests a second (burst 10) live, 1 (burst 5) local. Preflight (`OPTIONS`) requests on the live API have their own limit, 10 a second (burst 20) for each path, and tell the browser to reuse the answer for up to 2 hours (`Access-Control-Max-Age`). So a release that changes the allowed methods or headers can take that long to reach an open browser. A new path goes in the preflight limit's list in `api.tf` (it is automatic for a route in `api_routes` or `conversation_urls`). It bounds cost and load for everyone together, so heavy abuse of `/health` or the API can also throttle real use. There is no WAF on the API.
- **Logging.** Access logs hold request ID, time, method, route, status, size, latency, and error type, for 14 days. No addresses, headers, query strings, or bodies. Execution logging and data tracing are off.
- **Endpoints.** The default `execute-api` addresses are public; there is no custom API domain. They require TLS 1.2 or later (#218), rather than AWS's default of 1.0. A change to the policy takes about 15 minutes to take effect ([AWS](https://docs.aws.amazon.com/apigateway/latest/developerguide/apigateway-security-policies.html)); how to check it is in the [security review](../docs/security-review.md#for-the-owner-to-check-live).
- **Recovery.** To roll back, revert on `main` and run `deploy.sh`. To close the API quickly, set all four limits of each API in `api.tf` (`rate_limit`, `burst`, `chat_rate_limit`, `chat_burst`) to 0 and apply; `POST /chat` has its own, so the first two do not close it. Preflights keep answering; they reach no function.

## Chat (F-29, F-30)

`POST /chat` streams the chosen model's reply through both APIs. [`dev/chat.tf`](dev/chat.tf) adds the count table and the chat role's permissions; [`dev/api.tf`](dev/api.tf) adds the route with a `STREAM` integration. No content is saved; the count and the [usage records](#usage-records-254) are. **Applied on 2026-12-26**; see [what was verified](#chat-verified-on-2026-12-26).

### Settings

Set these in `dev/terraform.tfvars` (or `TF_VAR_*`) and apply. No code change is needed.

| Variable | Default | Effect |
| --- | --- | --- |
| `chat_enabled` | `true` | `false` turns chat off |
| `chat_daily_limit` | `100` | Chats per UTC day, everyone together. `0` allows none |
| `chat_monthly_limit` | `2000` | Chats per UTC month. See [cost](../docs/cost.md#chat-f-29-f-30) before raising |
| `chat_max_output_tokens` | `4096` | Longest reply, reasoning included |
| `chat_reserved_concurrency` | `-1` | Most chats at once; `-1` reserves nothing |
| `chat_titles_enabled` | `true` | Name each newly saved conversation with a model (#56). It counts as a chat and comes out of the user's budget |
| `chat_title_model` | `""` | Model ID for titles; empty, or one not offered, means the cheapest offered |
| `chat_title_max_output_tokens` | `256` | Most output tokens for a title, reasoning included. If titles never appear, raise it or name another model |
| `chat_title_max_input_chars` | `1000` | Characters of the first question, and of its answer, given to the title model |
| `chat_title_timeout_seconds` | `10` | Seconds before a title is given up |
| `tester_budget_usd` | `5` | What each user may spend, once ([spending budgets](#spending-budgets-228)) |
| `usage_audit_mode` | `metadata` | `strict` writes no usage record ([what is kept](../docs/data-kept.md)) |
| `usage_audit_retention_days` | `90` | Days a per-reply usage record is kept; applies to new ones |
| `model_role_arn` | blank | Temporary (#334): a role in [another account](model-account/README.md) to call models through. Blank calls them in this account |

Request rate is fixed in `api.tf`: one chat every 10 seconds (burst 3) on the live API and every 20 seconds (burst 2) on the local one. [Comparing two models](../src/web/README.md#compare-two-models-199) sends two at once. A reserved concurrency needs spare account concurrency: check `aws lambda get-account-settings` first.

### Before the first apply

Bedrock model invocation logging can record every prompt and reply, which would break Zero Data Retention. It is off unless someone turned it on, and it covers the whole account in one Region. **`deploy.sh` checks it (#176)** after the plan, in the Region the plan deploys to, and applies nothing if it is on or if it cannot tell. No option overrides this. To look yourself (read-only; use your Region):

```bash
aws bedrock get-model-invocation-logging-configuration --region us-east-1
```

With [`model_role_arn`](model-account/README.md) set (temporary, #334), prompts are processed in another account, which this check does not cover: check that account by hand.

Empty output, or no `loggingConfig`, means off. The identity you deploy with needs `bedrock:GetModelInvocationLoggingConfiguration` ([API](https://docs.aws.amazon.com/bedrock/latest/APIReference/API_GetModelInvocationLoggingConfiguration.html); `AdministratorAccess` includes it).

- **If it is on:** find out who else relies on it, turn it off (Bedrock console, **Settings**, **Model invocation logging**), and deploy again. [Logs already written stay](https://docs.aws.amazon.com/bedrock/latest/userguide/model-invocation-logging.html) until you delete them.
- **If it cannot tell:** read the error above the message, usually an expired session or a missing permission.
- **It checks only at a deploy.** Turning logging on later is not noticed, and the OpenTofu commands below do not check.

The project does not set Bedrock's [data retention mode](https://docs.aws.amazon.com/bedrock/latest/userguide/data-retention.html), which applies to the whole account in a Region and is yours to decide ([#176](https://github.com/jc9-duck/conceptchat/issues/176)). With `inherit`, each model's default applies. With `none`, a model that requires retention is refused, for everything else in the account in that Region too. On 2026-12-31 the owner had it set to `none` for their account in `us-east-1`; 25 models in the app's families each answered a one-line test call there afterwards.

Checked on 2026-12-31 with read-only calls, at the owner's request: in `us-east-1`, `us-east-2` and `us-west-2`, no invocation logging was configured and the account's data retention mode was `inherit`. Other Regions were not checked.

You do not need to test the models first. The first deploy creates the [model check](#model-check-154-162) and runs it, and a model or level that fails is left out, so nothing needs editing.

### Apply

**Stop if a plan for an existing deployment destroys or replaces the user pool, app client, REST APIs, or CloudFront distribution.**

After merge, from `main`: `bash infra/deploy.sh` as [above](#deploy), which also publishes the new site.

To apply the backend alone from a feature branch first, **exclude the site files**. OpenTofu publishes whatever is in `src/web/dist`, so a plain apply from a branch would publish that build to the live site. With `-exclude`, the site, and the CloudFront distribution that depends on it, are left as they are:

```bash
(cd src/api && npm ci && npm run build)
tofu -chdir=infra/dev init -backend-config=../backend.hcl
tofu -chdir=infra/dev plan -exclude=aws_s3_object.assets -exclude=aws_s3_object.pages -out=chat.tfplan
tofu -chdir=infra/dev apply chat.tfplan
rm infra/dev/chat.tfplan   # a saved plan can contain account details
```

A feature worktree has no ignored local files: point `-backend-config` and `-var-file` at the ones in your main checkout.

### Test locally

`npm run dev` talks to the deployed local API, so apply first. Put `VITE_API_URL` from `api_local_url` in `src/web/.env.local` with the [sign-in settings](#test-sign-in-locally), run `npm run dev`, and sign in at <http://localhost:5173/>.

1. Ask for something long, such as "Write 300 words about lighthouses". Text appears in pieces while **Stop** shows. In developer tools, the `chat` request's response grows while it is pending.
2. Ask a follow-up that needs the earlier answer.
3. Send another and press **Stop** partway. The text stays, with "Stopped."
4. **New chat** clears everything.

To see timing without the browser, copy the `Authorization` header value from the `chat` request and run:

```bash
bash tests/live/chat-stream.sh "$(tofu -chdir=infra/dev output -raw api_local_url)" http://localhost:5173
```

Expect `HTTP/2 200`, then `delta` lines whose times spread out, then `done`. If every line has nearly the same time, the reply was buffered: stop and report it.

### Test live

After `deploy.sh`: run [`api-smoke.sh`](#live-tests) on both APIs, repeat the local steps at your site, and run `chat-stream.sh` with `api_url` and [`$site`](#checks-after-an-apply). The console shows no CSP or CORS errors.

- **Cap.** Set `chat_daily_limit` to the number already used today plus one, apply, and send two messages: the second says the daily limit is reached. Restore it. The count is in the `openchat-dev-chat-usage` table.
- **Logs.** `/aws/lambda/openchat-dev-api-chat` holds no prompt, reply, or token.

### Chat verified on 2026-12-26

| Check | Result |
| --- | --- |
| Model available and authorized; Bedrock invocation logging query returned no configuration | Passed (owner) |
| `converse` with `reasoning_effort: none`: correct answer, no reasoning content | Passed (owner) |
| Signed-in chat from `localhost` through the local API, text arriving in pieces | Passed (owner) |
| Signed-in chat on the live site | Passed (owner) |
| `api-smoke.sh` on the live API, without a token, after the site deploy | Passed |
| The same on the local API, after the backend apply | Passed |

Just after the backend apply, one live request (`POST /chat` without a token) answered 403; a retry answered 401. A new deployment still rolling out is the likely cause, but that was not confirmed.

Not verified: **Stop** and **New chat** against the deployed API, the daily and monthly caps, what the chat function's log holds, alarm email delivery, and `chat-stream.sh`.

### Turning chat off, and recovery

Set `chat_enabled = false` and apply; this also stops the model check's calls. To stop chat at once without applying, set the function's reserved concurrency to 0 (`aws lambda put-function-concurrency --function-name openchat-dev-api-chat --reserved-concurrent-executions 0`); the next apply puts it back. To reset a count, delete its item from the table. To stop one person's chats without applying, [remove their budget](#spending-budgets-228).

## Usage records (#254)

[`dev/chat.tf`](dev/chat.tf) adds the table `openchat-dev-usage-audit` and lets the chat role update it, and nothing else; in `strict` mode the role gets nothing. **Deployed on 2026-12-30** (version 0.50.1); the checks below are not recorded. No fixed cost.

After merge, from `main`: `bash infra/deploy.sh`. Read the plan: expect the new table and a new output, changes to the chat role's policy, the chat and model list functions, and the site. Then check, as the owner:

1. In the app, send one message with Zero Data Retention **On**. The shield icon's panel says usage details are recorded, and **What is and is not kept** opens the list.
2. From `src/api`, with your AWS credentials, run the command below. It shows your user ID, one conversation, one reply, a cost above zero, and no "counted at their maximum". The cost matches the one under the reply.

   ```bash
   npm run usage -- "$(tofu -chdir=../../infra/dev output -raw usage_audit_table_name)"
   ```

3. Send a long message and press **Stop** at once. Run it again: the reply is there, either at its real cost or counted at its maximum, never missing.
4. With web search or a tool on, if deployed: approve one call. The conversation shows `search: yes` or `tools: yes`, one reply added, not two.
5. Look at the items in the DynamoDB console: no prompt, reply, title, argument, or query in any of them. The chat function's log holds no `chat_audit` or `chat_failed: audit` line.
6. Optional: set `usage_audit_mode = "strict"`, apply, send a message. The wording changes and no record is added. Set it back.

The user ID is the Cognito `sub`; `aws cognito-idp list-users --user-pool-id "$(tofu -chdir=infra/dev output -raw cognito_user_pool_id)"` shows whose it is.

**Rolling back** to the earlier code leaves the records to expire. To remove the table itself, turn off its deletion protection first.

## Spending budgets (#228)

Every account has a **one-time budget for model calls and web searches**, USD 5 unless you change `tester_budget_usd`. It does not renew. It is given at the account's first chat, and **your own account has one too until you exempt it**. **Applied on 2026-12-31** (version 0.51.0), with the owner's two accounts exempted; the checks below are not recorded. No fixed cost: one on-demand table, `openchat-dev-tester-budget`.

Before each request the server takes the most that request could cost, and gives back what was not used. So requests made at once cannot overspend, and someone with a few cents left can be refused before reaching zero. A refused message says so, and uses none of the shared chat count. If the budget cannot be read or written, chat is refused.

**What a budget does not cover**, so these are on top of it: saved conversations and memories (storage and KMS requests), each KMS key (about USD 1 a month for each user who can save, used or not), Lambda, API Gateway, DynamoDB, logs, tool Gateway calls, and the daily model check. It counts from list prices, so it is an estimate, not your bill. The [shared chat caps](#chat-f-29-f-30) still apply: they and the request rate (one chat every 10 seconds) are for **everyone together**, so one person can use up the day.

### After the first deploy

From `main`: `bash infra/deploy.sh`. Read the plan: expect the new table and output, changes to the policies of the chat and model list roles, those two functions, the pre-sign-up function, and the site. Nothing should be destroyed or replaced. Then, **straight away**, exempt your own account:

```bash
export AWS_PROFILE=your-sso-profile
aws sso login
pool="$(tofu -chdir=infra/dev output -raw cognito_user_pool_id)"
aws cognito-idp list-users --user-pool-id "$pool" --query 'Users[].{email:Attributes[?Name==`email`].Value|[0],sub:Attributes[?Name==`sub`].Value|[0]}' --output table
cd src/api && npm ci
table="$(tofu -chdir=../../infra/dev output -raw tester_budget_table_name)"
npm run budget -- "$table" exempt <your sub>
```

The list shows names and addresses: keep it out of Git, issues, and chat.

### Add a tester

1. Choose one, in the ignored `infra/dev/terraform.tfvars` (10 addresses at most, yours included):
   - **Chat and saving (#234):** add a line to `invited_users` with a slot nobody has had, such as `"user-3" = "<their address>"`. The slot gets a KMS key, about [USD 1 a month](../docs/cost.md). An unused slot such as `user-2` can be given this way, and its key is already billed.
   - **Chat only:** add their address to `allowed_sign_in_emails`. No key, so nothing of theirs is saved, and the app says saving isn't available.
2. `bash infra/deploy.sh`, with your Google values loaded as [above](#plan-and-apply). Expect [the changes of an invite](#invite-a-user-so-they-can-save-at-once-234), and nothing destroyed.
3. Send them the site's address. They sign in with that Google account and get USD 5 at their first message.
4. To give a different amount, take their `sub` from the list above (they appear after their first sign-in) and `set` it.

### Commands

Run from `src/api` with your AWS credentials, `table` as above:

| Command | Effect |
| --- | --- |
| `npm run budget -- "$table" list` | Each user's amount left, granted, and spent. A user appears after their first chat or a command |
| `npm run budget -- "$table" set <sub> 10` | Their whole budget becomes USD 10, including what they have spent |
| `npm run budget -- "$table" add <sub> 5` | Tops up by USD 5. Needs an existing budget |
| `npm run budget -- "$table" remove <sub>` | Nothing left; they are not given a new one. A reply running just then can give back a few unused cents |
| `npm run budget -- "$table" exempt <sub>` | No limit. `set` or `add` ends it |

A user who is deleted in Cognito and signs up again gets a new `sub`, and so a new budget. Disable instead of deleting ([Removing access](#removing-access)).

### Check after the deploy

1. Sign in as yourself, before exempting: the panel behind the **i** icon shows **Spending budget: $5.00 left of $5.00**. Send a message; the figure stays or drops by a cent. After `exempt` and a reload, the line is gone and chat works.
2. Sign in with a tester account (or a second account of yours). It can chat; saving, saved conversations, and memory say they aren't available, and no reply says memory failed.
3. `set <their sub> 0`, then send as them: the message is refused and says the budget is used up. `list` shows USD 0.00 left, and the daily chat count did not go up.
4. `set <their sub> 5`: the next message works.
5. With web search on, approve one search as the tester: `list` shows at least USD 0.007 more spent.
6. The chat function's log holds no `chat_failed: budget` or `chat_budget: not_corrected` line.

**Rolling back** to the earlier code leaves the table in place and unused. To remove it, turn off its deletion protection first.

## Model check (#154, #162)

[`dev/model-check.tf`](dev/model-check.tf): a function that asks each [discovered model](../config/README.md#which-models-are-offered) at each level, an EventBridge Scheduler schedule that runs it once a day, and a table holding the result, which is the app's whole model list (`GET /models`). It exists with Cognito. The rules: [config/README.md](../config/README.md#daily-check). Cost: [docs/cost.md](../docs/cost.md#model-check-154-162). **Not recorded since the hand-picked list was removed (#171):** that the app offers Nemotron 3 Super, and that the log has no `skipped no_price` or `kept no_price`, which mean an approved model was not matched to a price.

`bash infra/deploy.sh --check-models` runs it after the apply, [before the site and API checks](#checks-the-script-makes), and prints a count. Without the flag `deploy.sh` leaves it to the daily run, except on the deploy that creates it (#185). Use the flag after changing `config/models.json`, `chat_max_output_tokens`, or the check's own code. The count looks like `{"check":"done","passed":11,"failed":0,"hidden":0,"added":4}`. A failure there is a warning: the deployment stands. The deploy session needs rights for `scheduler` and `lambda:InvokeFunction`.

| Role | May |
| --- | --- |
| `openchat-dev-model-check` | List Bedrock models, invoke the approved families (excluded name parts denied), read and write the result, write its log |
| `openchat-dev-model-check-schedule` | Invoke that function only; only Scheduler's default group in this account may assume it |
| `openchat-dev-api-models` | Read the result, write its log |

Which levels passed, by name and fixed code, is in the log group `/aws/lambda/openchat-dev-model-check`, kept 14 days. It holds no reply and no AWS error message; for those, run `npm run probe`.

Run it again at any time (billed):

```bash
aws lambda invoke --region us-east-1 --cli-read-timeout 910 \
  --function-name "$(tofu -chdir=infra/dev output -raw model_check_function_arn)" /dev/stdout
```

After the first apply, check that the schedule's next daily run appears in that log group, and that the app shows **Models last checked**.

To rebuild the list from nothing, delete the item `latest` from the `openchat-dev-model-status` table and run the check again (`deploy.sh --check-models`): no model is offered in between. To roll back, revert on `main` and run `deploy.sh`.

### If no model is offered

The deploy prints a count such as `{"check":"done","passed":0,"failed":12,"hidden":0,"added":0}`, or warns that the check did not finish. With `added` at 0 the app has no model to chat with. Find out why:

```bash
export AWS_PROFILE=your-sso-profile
aws logs tail /aws/lambda/openchat-dev-model-check --region us-east-1 --since 1h
```

It shows each model's result as a fixed code, `skipped` lines for models with no price or over the price limit, `held_back` lines for [new models much dearer than the default](../config/README.md#a-new-model-must-not-cost-much-more-than-the-default), `kept no_price 1` or `2` for a model still offered at its [last known price](../config/README.md#a-price-missing-from-the-list), and `discovery_empty` or `discovery_unavailable` if the list could not be read. For AWS's own error text, run the owner's probe, which makes a billed call or two for each model and level:

```bash
(cd src/api && npm ci && AWS_REGION=us-east-1 npm run probe)
```

For `AccessDeniedException`, see [model access](https://docs.aws.amazon.com/bedrock/latest/userguide/model-access.html). Some third-party models are subscribed through AWS Marketplace on first use, which the check's role is not allowed to do and your administrator profile is, so calling them once with the probe may enable them (AWS says this can take up to 15 minutes). Some accounts need extra access from AWS. Then check again:

```bash
bash infra/deploy.sh --check-models
```

Whether a brand new account's Bedrock and Lambda quotas are enough has not been tried.

## Tools Gateway (#150)

`tools_enabled = true` creates an AgentCore Gateway to the MCP servers in [`config/tools.json`](../config/tools.json), and a role with no permissions (unless [web search](#web-search-241) is on). It also gives the chat function permission to call it, a random signing key for approvals, and a larger request burst (web search brings these too). The chat function calls it only for a request that turns a server on, with the **Tools** button, or search on, with the **Web search** switch. The key is in the OpenTofu state. Read the [threat review](../docs/mcp-tools-review.md) first.

1. Add `tools_enabled = true` to `infra/dev/terraform.tfvars`.
2. From an up-to-date `main`, run `bash infra/deploy.sh`. The plan should add one role, one Gateway, and one target for each server, including [your own](../config/README.md#your-own-servers). If the Gateway fails because it cannot assume the new role, run it again.
3. From `src/api`:

   ```bash
   npm ci
   npm run tools:check -- "$(tofu -chdir=../../infra/dev output -raw tools_gateway_url)"
   ```

It lists what the Gateway offers, compares that with the file, and calls the allowed tools with fixed public questions. It exits 1 if a tool is missing, has changed, or fails. It needs `bedrock-agentcore:InvokeGateway` on your own identity.

**Trying it in the app:** run `bash infra/deploy.sh`, pick a model that passed the tool test (the default has), open **Tools**, turn on a server, and ask something it can look up, such as "Search the AWS docs: what is an AgentCore Gateway?". Approve the call and check that a result and an answer appear.

**Adding it to the app's cost and limits:** approvals send one request after another, so the chat burst is 8 (live) and 6 (local) while tools or web search are on. Tool tests add to the daily model check ([cost](../docs/cost.md#chat-f-29-f-30)). Live checks: [#196](https://github.com/jc9-duck/conceptchat/issues/196).

**Turning it off:** set `tools_enabled = false` and apply; the targets, permission and key are removed, and the Gateway and role too unless web search is on. Nothing is stored in them.

**Proven on 2026-12-28:** the owner applied it, ran the check, and made approved tool calls from the app. Saving those calls has not been tested live. The AWS Knowledge server works as a target without authorization, the Gateway offered its 5 tools, and both allowed tools answered. If a target of your own fails to create, read its status reason in the AgentCore console.

## Web search (#241)

`web_search_enabled = true` adds AWS's Web Search connector to the tools Gateway as the target `web-search`, and lets the Gateway's role invoke that one tool. It creates the Gateway and role if `tools_enabled` is off. The chat function then accepts search, with each query approved by the user, and the web app shows a **Web search** switch for models that passed the tool test ([design](../docs/web-search-design.md)). The app and the chat function are updated by the same `deploy.sh`. `web_search_daily_limit_per_user` (50), `web_search_monthly_limit` (4000) and `web_search_results` (5) set the caps and the size of a search; deploy after changing one. `web_search_blocked_domains` lists domains no search returns, and a request that names one is [refused](../docs/web-search-design.md#refusing-a-blocked-site-262) with `web_search_blocked_message`. `web_search_domain_filter` (`family`, `security` or `off`) and `web_search_min_domain_age_days` (30; 0 asks no registry) set the [check of the sites in results](../docs/web-search-design.md#the-check-of-the-sites-245) (#245); read its note on registry terms. `aws_region` must be one AWS offers it in; the default is. Searches: 5,000 a month free, then USD 7 per 1,000 ([cost](../docs/cost.md)).

**Record (2026-12-30, owner's deployment):** the target was applied and `search:check` passed with `InvokeWebSearch` alone ([#241](https://github.com/jc9-duck/conceptchat/issues/241)). The chat function and screen were then deployed (version 0.48.2), and a second plan showed no changes. The owner searched from the app while signed in and it worked; the other [live checks](https://github.com/jc9-duck/conceptchat/issues/244) are open. Blocked domains have not been tried. The [check of the sites in results](#checking-the-site-check-245) was deployed later that day (version 0.50.1, a second plan showed no changes); from the owner's machine `domains:check` passed, and it had not then been seen working from the function. On 2026-12-31 (version 0.50.3, a second plan showed no changes) the owner saw a named piracy site [refused](../docs/web-search-design.md#refusing-a-blocked-site-262) with no search or approval prompt, and passed sources shown without **Not checked**. A dropped result, the minimum-age setting and the deployer's block list are untried ([#244](https://github.com/jc9-duck/conceptchat/issues/244)).

**The first deploy with the chat side (#242)** adds settings to the chat, model list and model check functions and permission for chat to call the Gateway. With `tools_enabled` already on, nothing should be destroyed or replaced. With it off, it also adds the signing key, and models get tools only after a check: use `bash infra/deploy.sh --check-models`.

1. Add `web_search_enabled = true` to `infra/dev/terraform.tfvars`.
2. From an up-to-date `main`:

   ```bash
   export AWS_PROFILE=your-sso-profile
   aws sso login
   if [ -f ~/.config/openchat/google-env.sh ]; then source ~/.config/openchat/google-env.sh; fi
   bash infra/deploy.sh
   ```

   With `tools_enabled` already on, the plan should add one target (`web-search`) and one role policy, and change nothing about the existing Gateway or targets. With it off, it also adds the Gateway and its role. **Answer no if it destroys or replaces anything.**
3. Check, with the same shell (one search, from your free allowance):

   ```bash
   cd src/api
   npm ci
   npm run search:check -- "$(tofu -chdir=../../infra/dev output -raw tools_gateway_url)"
   ```

4. Plan again and expect no changes:

   ```bash
   cd ../..
   tofu -chdir=infra/dev plan
   ```

5. To check blocking: add one domain that the first run returned to `web_search_blocked_domains`, deploy again, and run the check with that domain after the address. It fails if the domain still appears. Then restore your list.

6. In the app (the full list of checks is on [#244](https://github.com/jc9-duck/conceptchat/issues/244)), pick a model that offers **Web search**, press the globe, ask about today's weather somewhere, and check: the panel shows the notice; the query is shown before anything is sent; "Sources" opens to show their sites, and only those without "Not checked" can be clicked; the reply says how old the information is. Then turn Zero Data Retention off, reload, open the saved conversation, and check the query and sources are there and search is off.

Your own identity needs `bedrock-agentcore:InvokeGateway`. If the search is refused for the Gateway's role, see [why one permission is left out](../docs/web-search-design.md#the-gateway-target). If the target fails to create, read its status reason in the AgentCore console. `npm run tools:check` lists the search tool as "not allowed", which is expected.

### Checking the site check (#245)

**From your machine** (no AWS, no search, free). It looks up three harmless test names with the chat function's own code, and fails unless `example.com` passes and Cloudflare's malware and adult test names are blocked:

```bash
cd src/api
npm ci
npm run domains:check
```

Add names to check your own: `npm run domains:check -- example.org`. They are sent to Cloudflare and their registries.

**After a deploy, from Lambda** (two searches from your allowance):

1. In the app, search for something well known, such as "IANA example domain". A `.com` or `.org` source has a clickable address. That shows the function reached Cloudflare and the registry. If every source says **Not checked**, look for `search_check_failed` in the chat function's log.
2. Set `web_search_min_domain_age_days = 100000`, deploy, and search again: the app says how many results were removed, and none with a known age is shown. Restore the value and deploy.

**Turning it off:** set `web_search_enabled = false` and deploy. The target and permission are removed, and the Gateway too if tools are off.

## Saved conversations (#139)

[`dev/conversations.tf`](dev/conversations.tf): one KMS key per user, a versioned S3 bucket with Object Lock (a lifecycle rule removes uploads left unfinished for 7 days, and no saved object), a DynamoDB table, a role that only a signed-in user's ID token can unlock, and one function behind [`/conversations`](../src/api/README.md#saved-conversations). Design and limits of the protection: [ADR 0001](../docs/adr/0001-zero-data-retention.md). Applied by the owner and [tested live](#live-smoke-test) on 2026-12-27. The web app's toggle and list were deployed the same day, and the owner confirmed that saving works. The full [browser check](#check-the-web-app) is not recorded.

### Invite a user so they can save at once (#234)

```hcl
invited_users = {
  "user-3" = "<their Google address>"
}
```

One deploy. The plan should show: a new KMS key and alias (none for a slot that already has a key), a `terraform_data.invited_slot`, new statements in the data role's trust policy, that key's policy and the bucket policy, changed settings on the chat, conversations, pre-sign-up and pre-token functions, and the user pool gaining the pre-token trigger. **Statements for users already mapped by `sub` must not change, and nothing may be destroyed or replaced** (the APIs' deployment resources aside).

Their key is checked against a tag that the [pre-token function](dev/functions/pre-token.mjs) adds to their sign-in token, not against their `sub`. That is [weaker than for a mapped user](../docs/adr/0001-zero-data-retention.md#consequences). Saving needs them to sign in after the deploy; someone already signed in gets the tag within 15 minutes.

**The first deploy after #234, with nobody invited,** adds only the pre-token function, its role, log group and permission, and updates the functions' code and the API deployments. Do that before your first invite, so the permission for Cognito exists before the trigger is attached. Do not do both in one apply: for a few seconds sign-in and token refresh could fail for everyone. The owner's copy has had this deploy (version 0.59.1), with nobody invited.

**Pin a user (optional, restores the `sub` check).** At any later deploy, put their `sub` in **the same slot**, and leave their `invited_users` line:

```hcl
conversation_users = {
  "user-1" = { sub = "<your sub>" }
  "user-3" = { sub = "<their sub>" }
}
```

Check the slot and the `sub` before applying. A `sub` put under another slot gets that slot's key, and what they saved cannot be read until it is moved back. Saving may be refused for up to 15 minutes after the apply, until their token is refreshed.

**Remove someone.** Set their line to `"user-3" = null`, remove their `sub` from `conversation_users` if you pinned them (keep the slot there as `"user-3" = {}`), deploy, then disable them in Cognito ([Removing access](#removing-access)). Do both edits: with a `sub` they keep their key, and with an address and no `sub` they are tagged again. Their key and data stay, and the key bills until you delete it by hand.

**Never delete an `invited_users` line or reuse a slot**, also not one used by a `sub` before. The plan refuses another address in an invited slot. If you mistyped an address **before that person signed in**, run `tofu -chdir=infra/dev state rm 'terraform_data.invited_slot["user-3"]'`, correct it, and deploy.

A bring-your-own-key slot still needs the `sub`. `max_user_keys` (10) limits the slots with a key, removed people included.

### Map the users to keys

**Your own account, and anyone not [invited](#invite-a-user-so-they-can-save-at-once-234), needs a `conversation_users` entry that names their `sub` to be able to save.** Without an invitation, a key is usable only once its slot names one. Sign in on your site, open developer tools, reload, and copy `sub` from the response of the `me` request. Add it to the ignored `infra/dev/terraform.tfvars`:

```hcl
conversation_users = {
  "user-1" = { sub = "<your sub>" }
  "user-2" = {}
}
```

**Without one**, a user can still chat, but nothing of theirs is saved and there is no memory: the API answers `403 saving_unavailable`. In the web app the **Zero Data Retention** switch stays On and is disabled, with "Saving isn't available for this account." beside it, and the Memory button is hidden (#232). If the app could not read the memories for a passing reason, the switch stays usable, and turning it Off then reports the same and turns it back On.

**The second user** gets a key too, which nobody can use. Until mapped they are in that state. After their first sign-in, add their `sub` and deploy again. (They can read it the same way, or find the user in the Cognito console.) [Inviting them](#invite-a-user-so-they-can-save-at-once-234) avoids that second deploy.

**Bring your own key (optional).** Set `kms_key_arn` on a slot to use an existing symmetric key instead of creating one. Its key policy must allow `kms:Encrypt`, `kms:Decrypt`, and `kms:GenerateDataKey` to the role in the `conversations_role_arn` output, with the condition `"cognito-idp.<region>.amazonaws.com/<pool id>:sub": "<their sub>"`. Disabling it stops reads and saves; delete still works. Changing a slot's key does not re-encrypt what was saved, and removing a slot that had a created key fails on `prevent_destroy`. A key in another account has not been tried.

### Deploy

From a checkout of `main`, after merge:

```bash
git switch main && git pull --ff-only
export AWS_PROFILE=your-sso-profile
aws sso login
if [ -f ~/.config/openchat/google-env.sh ]; then source ~/.config/openchat/google-env.sh; fi
bash infra/deploy.sh
```

**Stop if a plan for an existing deployment destroys or replaces the user pool, app client, REST APIs, CloudFront distribution, KMS keys, or conversations bucket.**

The session also needs rights for `kms`, `dynamodb`, and `iam:CreateOpenIDConnectProvider`.

### Live smoke test

Run it from the checkout you deployed from, on both APIs. It asks for your access and ID tokens at hidden prompts: both are in the response of the `token` request in developer tools. Never paste them anywhere else.

```bash
export AWS_PROFILE=your-sso-profile
bash tests/live/conversations-smoke.sh "$(tofu -chdir=infra/dev output -raw api_url)" "$(tofu -chdir=infra/dev output -raw site_url)"
bash tests/live/conversations-smoke.sh "$(tofu -chdir=infra/dev output -raw api_local_url)" http://localhost:5173
```

It saves, lists, reads, updates, and deletes a made-up conversation, and checks that no version is left, that the entry is only a marker with the ID, and that it cannot be saved again. It also tries to get in, and every attempt must be refused:

| Attempt | Expected |
|---|---|
| No token, or only one of the two; tokens swapped | 401 |
| Access or ID token edited to another user, unsigned, or with a bad signature | 401 |
| Access token sent as the ID token; save and delete with a forged ID token | 401, conversation unchanged |
| Edited, unsigned, or badly signed ID token, or an access token, sent straight to AWS STS | `InvalidIdentityToken` |
| Your administrator session reading, writing, or deleting the saved data, or using a user's key | `AccessDenied` |
| Your signed-in session using the other key, or reaching another folder or other entries | `AccessDenied` |

It uses one person's tokens. "Another user" is a made-up ID and the other slot's key, so it does not show that two real users are kept apart.

**Live result, 2026-12-27.** On both APIs, the save, read, delete, administrator and signed-in session checks passed, so the `sub` condition on a key does apply to the call S3 makes. A separate run of forged and swapped tokens was refused except that an access token sent as the ID token got 503, not 401 (nothing was reachable). The token checks were then added to the script, and on the live API it failed the four cases that STS refuses, all with 503. The fix ([#143](https://github.com/jc9-duck/conceptchat/pull/143)) was then deployed and the updated script run again the same day: all 40 checks passed on both APIs. Two real users have not been tested.

If saving fails with `failed`, check the key policy's `sub` condition and report it; do not loosen the policy.

### Check the web app

After publishing the site, check in the browser, with developer tools open on the Network tab:

1. With Zero Data Retention On, chat. There is no request to `/conversations`, and a reload leaves nothing.
2. Turn it Off. The status says **Saved.** only after the `PUT` succeeds. Reload, then open it from **Saved conversations** on this device and on a second one.
3. Turn it On and confirm. It leaves the list on both devices. Repeat with **Delete** in the list.
4. Delete elsewhere ([#214](https://github.com/jc9-duck/conceptchat/issues/214)): save a conversation and open it on two devices. Delete it on one, then send a message on the other. It says **The saved copy was deleted elsewhere**, and the list stays without it.
5. As the second mapped user, the list shows none of the first user's conversations.

### Teardown

Taking the site down permanently deletes every saved conversation. The steps are in [Remove everything](#remove-everything).

## Memory (#165)

It has no switch of its own, but it works only for a user [mapped to a key](#map-the-users-to-keys), after a deploy that updates the API and the site together. Limits, in `terraform.tfvars`:

| Variable | Default | Allowed |
| --- | --- | --- |
| `memory_max_count` | 20 | 1 to 50 |
| `memory_max_chars` | 500 | 1 to 1,000 |

The signing key is created by OpenTofu. Replacing it (`-replace='random_password.memory_signing_key[0]'`) leaves every saved memory listed as not verified, to be deleted and added again. Do that if the state or a function's settings may have leaked.

**Check after deploying.** Deployed on 2026-12-29; these results are not recorded:

1. Add a memory with Zero Data Retention on, then ask about it in a new chat. The button says 1 in use, and the reply uses it.
2. Ask with a few different models, including a Gemma and a Ministral model.
3. Change a memory item's `updatedAt` with that user's own credentials (the table policy refuses an administrator's). The panel shows it as not verified, and a new chat does not use it.
4. Delete it: no item with its `memory#` sort key remains.
5. As the second user, the panel shows none of the first user's memories.

## Custom instructions (#285)

Like [memory](#memory-165), they work only for a user [mapped to a key](#map-the-users-to-keys), after a deploy that updates the API and the site together. The deploy adds the `/instructions` route to both APIs; no table, role, key or function is added. `instruction_max_chars` (default 2,000, 1 to 2,500) limits one set: How to reply and About you together (#298). They are signed with the memory signing key, so replacing it leaves them not verified too: open the panel, check the text, and save.

**Check after deploying.** Not yet done:

1. Save "Answer in French", start a new chat, and ask something. The reply is in French.
2. Switch them off. The next reply is not.
3. With web search on, the button says they are off while searching.
4. As the second user, the panel is empty.

## Projects (#284)

Comes with saved conversations: the same table, function, signing key and user keys, and two more routes (`/projects`). Nothing new is billed while idle.

| Variable | Default | Range |
| --- | --- | --- |
| `project_max_count` | 20 | 1 to 50 |
| `instruction_max_chars` | 2,000 | 1 to 2,500 |

**Check after the deploy** (not yet done): create a project with an instruction that shows in a reply ("answer in French"); start a chat in it; turn saving on and find the chat in the project; delete the project and see the chat kept. As a second user, the list shows none of it.


## Upgrading a deployment made before #141

The site address and the `Owner` tag used to be built in. Before the next plan, add to `dev/terraform.tfvars`, with the values you deployed with:

```hcl
site_domain_name = "<the hostname your site already uses>"
owner_tag        = "<the Owner tag your resources already have>"
```

`hosted_zone_id` stays as it is. Expect the certificate and its validation to be reported as moved, not replaced, and both API deployments to be replaced (any change to `api.tf` does that). **Stop if the plan replaces or destroys the distribution, certificate, DNS records, user pool, app client, or REST APIs.** Without `owner_tag`, every resource's `Owner` tag changes to `openchat` in place. For the bootstrap root, set `TF_VAR_owner_tag` the same way.

## Remove everything

**This permanently deletes all saved conversations, memories, usage records, and users, and it has not been tried.** Work in your own clone. The edits below turn off deletion guards, so do not commit them to a deployment you mean to keep. If you never turned Cognito on, skip the parts about it.

If you applied [`model-account/`](model-account/README.md), destroy it too, with that account's credentials.

1. Sign in, load your settings, and build, because OpenTofu reads the built files even to destroy:

   ```bash
   export AWS_PROFILE=your-sso-profile
   aws sso login
   if [ -f ~/.config/openchat/google-env.sh ]; then source ~/.config/openchat/google-env.sh; fi
   (cd src/api && npm ci && npm run build)
   (cd src/web && npm ci && npm run build)
   tofu -chdir=infra/dev init -backend-config=../backend.hcl
   ```

2. Turn off the guards. Add `conversation_teardown = true` to `terraform.tfvars`. In `infra/dev`, delete every `prevent_destroy = true` line (`grep -rn prevent_destroy infra/dev` lists them), in `cognito.tf` set `deletion_protection = "INACTIVE"`, and in `chat.tf` set both `deletion_protection_enabled` lines to `false`. Then apply, after reading the plan. It also publishes the plain build from step 1, so the site stops working here.

   ```bash
   tofu -chdir=infra/dev apply
   ```

3. Empty the conversations bucket, every version included:

   ```bash
   bucket="$(tofu -chdir=infra/dev output -raw conversations_bucket_name)"
   while batch="$(aws s3api list-object-versions --bucket "$bucket" --max-keys 500 --no-paginate --output json \
     --query '{Objects: [Versions[], DeleteMarkers[]][].{Key: Key, VersionId: VersionId}}')" &&
     [[ "$batch" == *'"Key"'* ]]; do
     aws s3api delete-objects --bucket "$bucket" --bypass-governance-retention --delete "$batch" --query 'length(Errors || `[]`)'
   done
   ```

   Each line should print `0`. Anything else means some objects were not deleted: stop.

4. Destroy, after reading the list:

   ```bash
   tofu -chdir=infra/dev destroy
   ```

   Destroying the subscription cancels the [CloudFront Free plan](#if-the-subscription-fails), which AWS does immediately. If the distribution or web ACL still cannot be deleted, cancel the plan in the CloudFront console and run it again. KMS keys are deleted after a 30-day wait, and are not billed while waiting. A key you brought yourself is not touched. The API Gateway logging setting for the Region is cleared, which affects any other API in the account.

5. Remove the state bucket, **only after step 4 succeeds** and `tofu -chdir=infra/dev state list` prints nothing, because the bucket holds that state. First move the bootstrap state back to a local file. In a new checkout, first recreate `backend.tf` and run `init` ([how](#using-a-new-checkout)). Use the bucket name in `infra/backend.hcl`:

   ```bash
   cd infra/bootstrap
   export TF_VAR_state_bucket_name="your-state-bucket-name"
   rm backend.tf
   tofu init -migrate-state   # answer yes
   tofu state list            # must list the aws_s3_bucket* resources; if not, stop
   bucket="$TF_VAR_state_bucket_name"
   while batch="$(aws s3api list-object-versions --bucket "$bucket" --max-keys 500 --no-paginate --output json \
     --query '{Objects: [Versions[], DeleteMarkers[]][].{Key: Key, VersionId: VersionId}}')" &&
     [[ "$batch" == *'"Key"'* ]]; do
     aws s3api delete-objects --bucket "$bucket" --delete "$batch" --query 'length(Errors || `[]`)'
   done
   ```

   Then delete the `prevent_destroy = true` line in `main.tf` and run `tofu destroy`.

Not removed, because this guide did not create them with OpenTofu: your domain and hosted zone, the Google OAuth client, your budget, IAM Identity Center and the AWS organization, and any model subscriptions. Check the Billing console afterwards.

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
tofu -chdir=infra/model-account init -backend=false
tofu -chdir=infra/model-account validate
node --test tests/infra/pre-sign-up.test.mjs
(cd src/api && npm ci && npm run lint && npm run typecheck && npm test && npm run build)
```

`init` downloads the providers from the registry. `-backend=false` does not contact AWS.

The [`opentofu-checks` workflow](../.github/workflows/opentofu-checks.yml) runs these checks on every pull request to `main`, with OpenTofu 1.13.13 and no AWS credentials. The committed lock files fix the provider version each run installs.
