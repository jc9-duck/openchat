# Move a deployment to a new account in your organization

For the owner of a running copy who wants it in a **new member account of the same AWS organization**, starting fresh. Coding agents do not run any of this ([AGENTS.md](../AGENTS.md)).

**Mostly untried.** It was written from this repository's code and AWS's documentation as read on 2026-12-31. The first deploy of [stage 3](#3-deploy-the-new-copy-on-a-cloudfront-address) was run on 2027-01-01 and [found problems](https://github.com/jc9-duck/conceptchat/issues/312), since fixed in code. The owner's site name was moved to the new account on 2027-01-02 (stages 4 and 5); a record of each step was not added here, and stage 6, removing the old copy, is not recorded as done. Follow AWS's current pages if they differ.

**Nothing saved comes across.** Users, saved conversations, memories, projects, custom instructions, usage records, spending budgets and the daily chat counts all stay in the old account, and are deleted when you remove it. Each user can first [export](../src/web/README.md#export) their saved conversations to a file; nothing imports it.

## How it goes

You build a second, complete copy next to the old one, test it, then move the name to it. The old copy keeps working until the move, and can take the name back until you remove it.

| Stage | What users see | Way back |
| --- | --- | --- |
| [0. Check first](#0-check-first) | No change | Nothing to undo |
| [1. Create the account](#1-create-the-account) | No change | Close the account (not a quick undo) |
| [2. Set up the account](#2-set-up-the-account) | No change | Change the settings back |
| [3. Deploy the new copy](#3-deploy-the-new-copy-on-a-cloudfront-address) on a CloudFront address | No change | Remove the new copy |
| [4. Delegate the name](#4-delegate-the-sites-name) to a zone in the new account | No change expected | Put the old records back |
| [5. Move the name](#5-move-the-name) | **Sign-in and chat stop** until the deploy finishes | Move it back |
| [6. Remove the old copy](#6-remove-the-old-copy) | No change | **None** |

**If your copy uses the CloudFront address** (`use_custom_domain = false`), skip stages 4 and 5. The new copy has a different address, which you give to your users.

**A code change is not needed** for the steps below. Two of them are done by hand because the configuration cannot do them: attaching the certificate before the move, and moving the name. See [what the code does not do](#what-the-code-does-not-do).

**New fixed cost, custom domain only:** the new hosted zone has its own [monthly charge](https://aws.amazon.com/route53/pricing/), on top of your existing zone's. You can [have the new copy's plan cover it](#cover-the-new-zone-with-the-plan-optional) after the move, if AWS accepts a subdomain's zone, which is not confirmed. Both copies' KMS keys are also billed while both exist.

### Names used below

| Placeholder | Meaning |
| --- | --- |
| `old-profile`, `new-profile` | Your command-line profiles for the two accounts |
| `chat.example.com`, `example.com` | Your site's name, and the zone that holds it today |
| `dOLD.cloudfront.net`, `dNEW.cloudfront.net` | The old and new distributions' domain names |
| `OLD_ZONE_ID`, `NEW_ZONE_ID` | The existing zone and the new one |
| `old-copy`, `new-copy` | Two separate clones of the repository |

**Check which account you are in before every command** with `aws sts get-caller-identity`. `deploy.sh` does not check this. Use a separate terminal for each account.

## 0. Check first

- [ ] You can sign in to the organization's **management account** with rights to create accounts and assign access.
- [ ] You know which account holds the `example.com` zone. This guide assumes the old copy's account, since the [custom domain needs the zone there](../infra/README.md#choose-your-address). That account cannot be closed while the zone is in use.
- [ ] Your site's name is **below** the zone (`chat.example.com` in `example.com`). If the site is the zone's own name, you cannot delegate it this way, and moving a whole domain's zone is not covered here. If it already has a zone of its own, you are moving that zone's records, which is not covered either.
- [ ] You have read what the organization's policies allow, below.

### Organization policies that could block the app

Policies apply to a new member account as soon as it exists, including [those on the organization root](https://docs.aws.amazon.com/organizations/latest/userguide/orgs_manage_accounts_create.html). New accounts start in the root and can then be moved to an organizational unit.

**The management account is [not affected by service control policies](https://docs.aws.amazon.com/organizations/latest/userguide/orgs_manage_policies_scps.html).** If your old copy runs there, it working proves nothing about a member account.

In the Organizations console, check the policies on the root and on the unit you plan to use ([policy types](https://docs.aws.amazon.com/organizations/latest/userguide/orgs_manage_policies.html)):

| Policy | Look for a rule that would stop |
| --- | --- |
| [Service control policies](https://docs.aws.amazon.com/organizations/latest/userguide/orgs_manage_policies_scps.html) | Any [service the deploy uses](../infra/README.md#new-aws-account); AWS Marketplace subscriptions (some models need one); creating IAM roles or an OIDC provider; global services such as CloudFront, Route 53, IAM, WAF and certificates in `us-east-1`, if Regions are restricted |
| [Resource control policies](https://docs.aws.amazon.com/organizations/latest/userguide/orgs_manage_policies_rcps.html) | CloudFront reading the site bucket, signed-in users assuming their role with an ID token, or their use of S3, DynamoDB and KMS |
| [Tag policies](https://docs.aws.amazon.com/organizations/latest/userguide/orgs_manage_policies_tag-policies.html) | The tags `Project`, `Environment`, `Owner`, `CostCenter` and `ManagedBy`, if enforced with other values |
| Backup policies | Nothing, but one that selects these tables or buckets would **keep copies of saved conversations**, so that deleting no longer removes them. Exclude the account, or update [what is kept](data-kept.md) |
| Amazon Bedrock policies | Model calls, if they require a guardrail |

Also ask whether the organization's automation sets an API Gateway [logging role](../infra/README.md#account-wide-logging-role) or turns on Bedrock [invocation logging](../infra/README.md#before-the-first-apply) in new accounts. The first would be overwritten by this stack, and the second makes `deploy.sh` stop.

## 1. Create the account

1. In the management account, [create a member account](https://docs.aws.amazon.com/organizations/latest/userguide/orgs_manage_accounts_create.html) in the Organizations console. It needs an email address that no AWS account has used. AWS creates a role, `OrganizationAccountAccessRole`, that gives the management account [full administrative access](https://docs.aws.amazon.com/organizations/latest/userguide/orgs_manage_accounts_access-cross-account-role.html) to it.
2. In IAM Identity Center, [assign your user](https://docs.aws.amazon.com/singlesignon/latest/userguide/manage-your-accounts.html) to the new account with the `AdministratorAccess` permission set.
3. Add a second profile with `aws configure sso`, choosing the new account ([steps](../infra/README.md#new-aws-account)). Then:

   ```bash
   export AWS_PROFILE=new-profile
   aws sso login
   aws sts get-caller-identity   # the new account
   ```

Accounts in an organization are [not eligible for the AWS Free account plan](https://repost.aws/knowledge-center/aws-free-tier-account-start-expire), which is what would [block the CloudFront Free plan](https://docs.aws.amazon.com/PricingPlanManager/latest/UserGuide/plans.html). The new account has its own limit of [3 CloudFront Free plans](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/flat-rate-pricing-plan.html).

**Way back:** [close the account](https://docs.aws.amazon.com/accounts/latest/reference/manage-acct-closing.html). It stays listed for 90 days, can be reopened only in that time, and counts toward the organization's account limit until then. Its email address stays used.

## 2. Set up the account

These are settings for each account, so the old account's values do not carry over.

**Bedrock data retention.** It is set [for each account and Region](https://docs.aws.amazon.com/bedrock/latest/userguide/data-retention.html), and a new account starts at `inherit`, where each model's default applies. Read the old value and set the same, **before** the first deploy, which tests the models:

```bash
aws bedrock get-account-data-retention --region us-east-1 --profile old-profile
aws bedrock put-account-data-retention --region us-east-1 --profile new-profile --mode none
```

Replace `none` with what you want. With `none`, a model that requires retention is refused ([more](../infra/README.md#before-the-first-apply)). A policy in your organization may limit which values you can set.

**Model access** is [separate for each account](https://docs.aws.amazon.com/bedrock/latest/userguide/model-access.html), even within one organization. Some models are subscribed through AWS Marketplace on first use, and some need extra access from AWS. A model that worked before may not be offered; see [If no model is offered](../infra/README.md#if-no-model-is-offered).

**Quotas.** A new account's may be lower than your old one's:

- Lambda [concurrency and memory](https://docs.aws.amazon.com/lambda/latest/dg/gettingstarted-limits.html) start reduced and rise with use. Check with `aws lambda get-account-settings`. Leave `chat_reserved_concurrency` at `-1`.
- Bedrock's [applied quotas](https://docs.aws.amazon.com/bedrock/latest/userguide/quotas.html) can be below the published defaults, and increases are not automatic. Compare the two accounts in Service Quotas. A throttled model can fail the model check and be left out of the app.

**Budget.** [Create one](../infra/README.md#new-aws-account) for the new account. A budget in the management account with no account filter counts the whole [consolidated bill](https://repost.aws/knowledge-center/organizations-consolidated-billing), so check what your old one covers before you rely on it or delete it.

## 3. Deploy the new copy on a CloudFront address

The new copy cannot use your name yet: CloudFront lets [one distribution hold a name](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/alternate-domain-names-move.html). A CloudFront-address deployment has been [validated but never applied](../infra/README.md#choose-your-address).

### Files on your machine

**Make a second clone** and leave the old one as it is. The old clone's settings and initialized backend point at the old account, and you need them to go back and to remove the old copy. A worktree will not do: two cannot both be on `main`.

| File in `new-copy` | What to do |
| --- | --- |
| `infra/backend.hcl` | New, with a new bucket name ([bootstrap](../infra/README.md#one-time-bootstrap-and-state-migration)). Do not copy |
| `infra/bootstrap/backend.tf` | From the example, during the bootstrap |
| `infra/dev/terraform.tfvars` | Copy, then edit as below |
| `config/tools.local.json` | Copy, if you have [your own tool servers](../config/README.md#your-own-servers) |
| `src/web/.env.local` | Only for local development. Make it again from the new outputs |
| `~/.config/openchat/google-env.sh` | Shared by both clones. Check that it does not set a domain name, zone ID, or login prefix: the new values go in `terraform.tfvars`, which takes priority over `TF_VAR_*` |

Copy no state file, plan file or `.terraform` directory.

Edit the new `terraform.tfvars`:

- Remove `site_domain_name`, `hosted_zone_id` and any `attach_zone_to_plan`, and add `use_custom_domain = false`.
- Choose a **new** `cognito_domain_prefix`. A prefix is [unique across all accounts in a Region](https://aws.amazon.com/blogs/security/how-to-implement-trusted-identity-propagation-for-applications-protected-by-amazon-cognito/), and the old pool still holds yours.
- In `conversation_users`, remove every `sub`, leaving `"user-1" = {}` and so on. Remove any `kms_key_arn`.
- Keep `cognito_callback_urls` and `cognito_logout_urls` unset.

### Google

On the same OAuth client, **add** the new login host's origin and redirect URI ([which ones](../infra/README.md#prerequisites-outside-aws)). Keep the old ones. The client ID and secret stay the same.

### Bootstrap and deploy

Follow [Deploy your own copy](../infra/README.md#deploy-your-own-copy) from step 4 in `new-copy`, with `new-profile`. Deploy **twice**, as it says: the first build has no sign-in settings yet. A new API can refuse requests for a few minutes, and the script [waits for it](../infra/README.md#checks-the-script-makes). Then:

- [ ] [Subscribe to the alarms and deployment emails](../infra/README.md#alarms-and-notification) and confirm the email. The old subscription is to the old account's topic.
- [ ] Sign in. You are a new user, with a new `sub`.
- [ ] [Map each user to a key](../infra/README.md#map-the-users-to-keys) with the new `sub`, and deploy again.
- [ ] [Exempt your account](../infra/README.md#spending-budgets-228) from the spending budget, and set any other budgets again.
- [ ] Run the [checks](../infra/README.md#checks-after-an-apply) and [live tests](../infra/README.md#live-tests): chat, saving, memory, and tools or web search if you use them.

**Way back:** [remove the new copy](../infra/README.md#remove-everything), from `new-copy`. The old one was not touched.

## 4. Delegate the site's name

Custom domain only. This puts `chat.example.com` in a zone in the new account, **still pointing at the old distribution**, so nothing users see should change.

### Create the zone and fill it

1. In the **new** account, create a public hosted zone named `chat.example.com`. Note its ID and four name servers.
2. In the **old** account, list what the existing zone holds at that name and below it:

   ```bash
   aws route53 list-resource-record-sets --profile old-profile --hosted-zone-id OLD_ZONE_ID \
     --query "ResourceRecordSets[?ends_with(Name, 'chat.example.com.')]"
   ```

3. Copy **every** one into the new zone. Once delegated, [records left in the old zone are no longer reliably served](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/dns-routing-traffic-for-subdomains.html). Expect:
   - `A` and `AAAA` aliases to `dOLD.cloudfront.net`. To alias a distribution in another account, [enter its domain name](https://repost.aws/knowledge-center/route-53-no-targets); the alias zone ID for CloudFront is [`Z2FDTNDATAQYW2`](https://docs.aws.amazon.com/AWSCloudFormation/latest/UserGuide/quickref-route53.html).
   - The certificate validation `CNAME` (a name starting `_`). The old certificate needs it to renew.
   - Anything else you added yourself, such as `MX`, `TXT` or `CAA`.
4. Check the new zone answers before you delegate, using one of its name servers:

   ```bash
   dig +short A chat.example.com @ns-from-the-new-zone
   ```

### Point the old zone at it

Replace the `A` and `AAAA` records with an `NS` record in **one change batch**. Route 53 [applies all of a batch or none of it](https://aws.amazon.com/route53/faqs/), so the name is never missing. Save as `delegate.json`, outside the repository, with your values:

```json
{
  "Changes": [
    { "Action": "DELETE", "ResourceRecordSet": { "Name": "chat.example.com.", "Type": "A",
      "AliasTarget": { "HostedZoneId": "Z2FDTNDATAQYW2", "DNSName": "dOLD.cloudfront.net.", "EvaluateTargetHealth": false } } },
    { "Action": "DELETE", "ResourceRecordSet": { "Name": "chat.example.com.", "Type": "AAAA",
      "AliasTarget": { "HostedZoneId": "Z2FDTNDATAQYW2", "DNSName": "dOLD.cloudfront.net.", "EvaluateTargetHealth": false } } },
    { "Action": "CREATE", "ResourceRecordSet": { "Name": "chat.example.com.", "Type": "NS", "TTL": 300,
      "ResourceRecords": [
        { "Value": "ns-1-from-the-new-zone." }, { "Value": "ns-2-from-the-new-zone." },
        { "Value": "ns-3-from-the-new-zone." }, { "Value": "ns-4-from-the-new-zone." } ] } }
  ]
}
```

```bash
aws route53 change-resource-record-sets --profile old-profile \
  --hosted-zone-id OLD_ZONE_ID --change-batch file://delegate.json
```

A `DELETE` must match the existing record exactly. Leave the validation `CNAME` in the old zone for now; it matches the copy.

Check that `curl -sSI https://chat.example.com/` still returns 200 and that you can sign in. Resolvers cache, so check again after an hour.

**From now on, do not deploy from `old-copy`.** Its state still expects the two records you removed.

**Way back:** the same batch reversed (`DELETE` the `NS`, `CREATE` the two aliases). Until the TTL passes, some resolvers still ask the new zone, which gives the same answer, so keep it.

## 5. Move the name

AWS's [`update-domain-association`](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/alternate-domain-names-move-options.html) moves a name between accounts **while both distributions stay enabled**. The site keeps being served. The app on it does not work until the deploy in step 5 finishes, because the new sign-in and API still expect the CloudFront address. That gap is one deploy, likely minutes; it has not been measured.

Pick a quiet time, tell your users, and do the steps in one sitting. Update the AWS CLI first, since the command is recent.

### Prepare (no outage)

1. In `new-copy/infra/dev/terraform.tfvars`, remove `use_custom_domain = false` and set:

   ```hcl
   site_domain_name = "chat.example.com"
   hosted_zone_id   = "NEW_ZONE_ID"
   ```

2. Create **only the certificate** and its validation record. Do not run `deploy.sh` yet: it would try to add a name the old distribution still holds, and fail partway.

   ```bash
   export AWS_PROFILE=new-profile
   aws sso login
   if [ -f ~/.config/openchat/google-env.sh ]; then source ~/.config/openchat/google-env.sh; fi
   tofu -chdir=infra/dev apply -target='aws_acm_certificate_validation.site[0]'
   ```

   Read the plan: only the certificate, its record, and the validation.

3. In the CloudFront console of the **new** account, edit the distribution: choose that certificate and security policy `TLSv1.2_2021`, and **add no alternate domain name** ([target setup](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/alternate-domain-names-move-create-target.html)). Wait until it is deployed.
4. In the **old** zone (`example.com`, not the new zone), create this `TXT` record to prove you control the name. The underscore goes before the whole name, which puts the record outside the delegated zone:

   ```
   _chat.example.com.  300  TXT  "dNEW.cloudfront.net"
   ```

### Move (the outage starts)

5. Move the name, with the new account's credentials and the new distribution:

   ```bash
   id="$(tofu -chdir=infra/dev output -raw site_distribution_id)"
   etag="$(aws cloudfront get-distribution --id "$id" --query ETag --output text)"
   aws cloudfront update-domain-association --domain chat.example.com \
     --target-resource DistributionId="$id" --if-match "$etag"
   ```

   When this reaches the edge, CloudFront sends the name to the new distribution, even while DNS still names the old one.

6. Take over the two alias records, then deploy. The configuration refuses to create records that already exist, so import them:

   ```bash
   tofu -chdir=infra/dev import 'aws_route53_record.site["A"]' NEW_ZONE_ID_chat.example.com_A
   tofu -chdir=infra/dev import 'aws_route53_record.site["AAAA"]' NEW_ZONE_ID_chat.example.com_AAAA
   bash infra/deploy.sh
   ```

   Read the plan. Expect changes to the two records (now `dNEW`), the distribution, the app client's URLs, the API's allowed origin, the security headers and the site files, and replaced API deployments. **Answer no if it destroys or replaces the user pool, app client, REST APIs, distribution, certificate, KMS keys, a bucket or a table.**

7. Check: `https://chat.example.com/version.json`, sign in, chat, and a saved conversation. A browser that was signed in to the old copy has to sign in again.

### Cover the new zone with the plan (optional)

Once the move is checked, set `attach_zone_to_plan = true` in `new-copy/infra/dev/terraform.tfvars` and deploy again, reading [what it does and what to expect](../infra/README.md#cover-the-hosted-zone-with-the-plan-310). Keep it out of the move itself, so that a refusal cannot interrupt it. AWS's pages do not say whether a plan accepts a zone for a subdomain like this one; if it refuses, set the value back to `false`. The new zone's first monthly charge, made when you created it, is not avoided.

### Way back

Before you remove the old copy, and with the old distribution's settings unchanged:

1. Change the `TXT` record to `"dOLD.cloudfront.net"`.
2. Point the new zone's `A` and `AAAA` records back at `dOLD.cloudfront.net`, and wait for the change to show as `INSYNC`.
3. With **old** credentials, move the name back:

   ```bash
   etag="$(aws cloudfront get-distribution --profile old-profile --id OLD_DISTRIBUTION_ID --query ETag --output text)"
   aws cloudfront update-domain-association --profile old-profile --domain chat.example.com \
     --target-resource DistributionId=OLD_DISTRIBUTION_ID --if-match "$etag"
   ```

The old sign-in and API never changed, so the old app works again. Anything people saved in the new copy stays there. Before deploying the new copy again, set it back to `use_custom_domain = false` and remove `attach_zone_to_plan`.

### If the move is refused

An [older AWS article](https://repost.aws/knowledge-center/resolve-cnamealreadyexists-error) says a cross-account move needs the source distribution **disabled**, and that is still true of the older `associate-alias` command. If `update-domain-association` refuses, first read its error and check the certificate and `TXT` record. As a last resort, disable the old distribution and run it again. Disabling [stops traffic for the name at once](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/HowToDeleteDistribution.html), so the outage then starts there. Otherwise [AWS Support can move it](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/alternate-domain-names-move-options.html).

**The Free plan and disabling:** a distribution on a plan [can be disabled](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/flat-rate-pricing-plan.html) but not deleted. A Free plan cancels immediately, and the distribution can then be deleted. The documentation does not say that a plan blocks moving a name.

## 6. Remove the old copy

Wait until you no longer want to go back. **This permanently deletes the old users and everything they saved.** Until then the old copy still takes sign-ins and chats, and its daily model check is still billed.

1. **First, in `old-copy/infra/dev/terraform.tfvars`, remove `site_domain_name`, `hosted_zone_id` and any `attach_zone_to_plan`, and add `use_custom_domain = false`.** Without this, the removal's apply tries to take the name back and re-create the old records. Custom domain only.
2. Follow [Remove everything](../infra/README.md#remove-everything) in `old-copy` with `old-profile`. Read each plan. With step 1 it should also remove the old certificate and any records still in state, and must not create a record or add a name. Switching modes this way is untested.
3. Afterwards, delete by hand:
   - [ ] The `_chat.example.com` `TXT` record and the old validation `CNAME` in `example.com`. **Keep the `NS` record.**
   - [ ] The old login host's origin and redirect URI in Google.
   - [ ] The old budget, if it was only for this app.
   - [ ] The [tag test](../infra/tag-test/README.md), if you ever applied it there.
   - [ ] `old-copy`, including its `terraform.tfvars`.

KMS keys are deleted [after a 30-day wait](https://docs.aws.amazon.com/kms/latest/developerguide/deleting-keys.html), during which you can cancel. Do not close the old account if it is the management account, holds `example.com`, or runs anything else.

## What cannot be undone

- **Creating the account:** it can be closed, but its email address stays used.
- **Removing the old copy:** users, saved data and usage records are gone once destroyed. The keys can be recovered only during the 30-day wait, and the data cannot.
- **The old login prefix:** once released, someone else can take it.
- **Closing an account:** permanent [after 90 days](https://docs.aws.amazon.com/accounts/latest/reference/manage-acct-closing.html).

## What the code does not do

No change is required to move, but these are limits of the configuration:

- It cannot use a hosted zone in another account, which is why the name is delegated.
- It cannot give a distribution a certificate without also giving it the name, so that step is done in the console, and the next deploy takes it over.
- It attaches the new zone to the CloudFront plan only with [`attach_zone_to_plan`](#cover-the-new-zone-with-the-plan-optional). Whether AWS accepts a delegated zone is not confirmed.
- `deploy.sh` does not check which account it is deploying to.
