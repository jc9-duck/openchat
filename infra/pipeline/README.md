# Deploy pipeline (#4)

GitHub Actions can deploy a merged `main` to your AWS account, with no stored AWS keys and with your approval before anything changes. It is **off until you set it up**, and `bash infra/deploy.sh` keeps working either way.

**Not yet run.** This was built and checked without AWS access. The tests check the policies' intent with a small evaluator, not IAM. Expect the [first run](#first-run) to need a fix.

## What happens on a merge

| Job | AWS access | Does |
| --- | --- | --- |
| `build` | None, and no token to get it | `npm ci` and builds. Web settings are placeholders, so its artifact names nothing about your account |
| `plan` | Read-only role | Fills in the web settings, runs `tofu plan`, [checks it](#what-the-pipeline-may-change), lists actions and resource addresses on the run page, saves the plan in your private state bucket |
| `apply` | Deploy role | Waits for your approval, then applies **that** plan (its SHA-256 is compared), and runs `deploy.sh`'s site, version and API checks and deployment email |

- **Approve** on the run page, after reading the plan job's summary. Read the merged diff too: the summary says which resources change, not what is in them.
- **Public logs.** Everything OpenTofu, the AWS CLI and `deploy.sh` print goes to `deploy-runs/<run>-<attempt>/*.log` in the state bucket. The run page shows fixed messages, step names and resource addresses; a key in an address that could be a hostname or an address is hidden.
- **One at a time.** A run waiting for approval holds the queue. If `main` has moved on, it refuses to apply: reject it, and the newest run proceeds.
- **Models** are not asked (billed). Run the workflow by hand with `check_models` to ask them.

## What the pipeline may change

Code, web files and routes: Lambda code and settings, the site's files, the CloudFront functions, API Gateway routes, the roles' policies under a boundary, log groups, alarms, the daily schedule, and tool targets.

**Only you, with `deploy.sh`:** KMS keys and their policies, tables, buckets and their settings, Cognito (pool, client, provider, domain), the sign-up and invitation functions and their roles, the role that reaches saved data, every role's trust policy and boundary, new functions and roles, the CloudFront distribution, WAF, certificates, DNS, the CloudFront plan, and API authorizers. That includes inviting or mapping a user. A plan that touches any of these stops the run and says which; the roles are refused those actions too. The first deploy of a new copy is also yours.

A change to tags on every resource (such as `owner_tag`) is refused by IAM during apply: deploy it yourself.

## Set up

Do this after [your own deployment](../README.md#deploy-your-own-copy) works with sign-in and chat on (the pipeline needs their outputs), with your usual AWS profile, from a clean `main`.

**1. The roles, boundary and alert.**

```bash
cp infra/pipeline/terraform.tfvars.example infra/pipeline/terraform.tfvars
REPO=your-name/your-fork
gh api repos/$REPO --jq '"\(.id) \(.owner.id)"'
gh api repos/$REPO/actions/oidc/customization/sub --jq .use_immutable_subject
# Put those, the repository and your state bucket name into terraform.tfvars.

# Is a trail already logging? If so, set create_trail = false.
aws cloudtrail describe-trails --query 'trailList[].{name:Name,org:IsOrganizationTrail}'

tofu -chdir=infra/pipeline init -backend-config=../backend.hcl
tofu -chdir=infra/pipeline plan -out=pipeline.tfplan
tofu -chdir=infra/pipeline apply pipeline.tfplan
rm infra/pipeline/pipeline.tfplan
```

**2. Check the policies with IAM Access Analyzer.** They have not been.

```bash
for name in read plan deploy deny-data deny-control boundary; do
  arn=$(aws iam list-policies --scope Local --query "Policies[?PolicyName=='conceptchat-pipeline-$name'].Arn" --output text)
  version=$(aws iam get-policy --policy-arn "$arn" --query Policy.DefaultVersionId --output text)
  echo "== $name"
  aws accessanalyzer validate-policy --policy-type IDENTITY_POLICY --query 'findings[].[findingType,issueCode,findingDetails]' --output text \
    --policy-document "$(aws iam get-policy-version --policy-arn "$arn" --version-id "$version" --query PolicyVersion.Document --output json)"
done
```

**3. Put the boundary on the app's roles.** Add this line to `infra/dev/terraform.tfvars`, then deploy. The plan should only change roles (and redeploy the APIs).

```hcl
role_boundary_name = "conceptchat-pipeline-boundary"
```

```bash
bash infra/deploy.sh
```

Keep the line: without it, your next deploy takes the boundaries off and the pipeline stops being able to change role policies.

**4. Give the pipeline your settings,** and again after every change to them. A stale copy shows up as a blocked or surprising plan.

```bash
BUCKET=$(sed -n 's/^bucket *= *"\(.*\)"/\1/p' infra/backend.hcl)
aws s3 cp infra/dev/terraform.tfvars "s3://$BUCKET/deploy-config/terraform.tfvars"
# Only if you have your own MCP servers:
aws s3 cp config/tools.local.json "s3://$BUCKET/deploy-config/tools.local.json"
```

**5. GitHub.** Two environments, both for `main` only, and both need your approval: the first so that nothing from `main` runs with AWS access until you say so (the plan role can read the state, which holds secrets), the second after you have read the plan. That is two approvals per deploy.

```bash
ME=$(gh api user --jq .id)
BRANCHES='"deployment_branch_policy":{"protected_branches":false,"custom_branch_policies":true}'

for env in deploy-plan deploy; do
  echo "{\"reviewers\":[{\"type\":\"User\",\"id\":$ME}],\"prevent_self_review\":false,$BRANCHES}" |
    gh api -X PUT repos/$REPO/environments/$env --input -
done
for env in deploy-plan deploy; do
  gh api -X POST repos/$REPO/environments/$env/deployment-branch-policies -f name=main -f type=branch
  gh secret set TF_STATE_BUCKET --repo $REPO --env $env --body "$BUCKET"
done
gh secret set AWS_ROLE_ARN --repo $REPO --env deploy-plan --body "$(tofu -chdir=infra/pipeline output -raw plan_role_arn)"
gh secret set AWS_ROLE_ARN --repo $REPO --env deploy --body "$(tofu -chdir=infra/pipeline output -raw deploy_role_arn)"
gh variable set AWS_REGION --repo $REPO --body us-east-1
```

In **Settings, Environments**, for both `deploy-plan` and `deploy`, clear **Allow administrators to bypass configured protection rules**. The API cannot set it.

**Protect `main`.** It is what the roles trust. This keeps a required pull request, and adds the other two checks:

```bash
gh api -X PATCH repos/$REPO/branches/main/protection/required_status_checks --input - <<'JSON'
{"strict":true,"checks":[{"context":"application-checks"},{"context":"opentofu-checks"},{"context":"repository-checks"}]}
JSON
gh api -X PUT repos/$REPO/actions/permissions -F enabled=true -f allowed_actions=all -F sha_pinning_required=true
```

Check in the UI that `main` also requires a pull request, includes administrators, and blocks force pushes and deletion. [CODEOWNERS](../../.github/CODEOWNERS) names the owner for the workflows and this folder, but **required** code-owner review would block a lone maintainer, who cannot approve their own pull request. Turn it on once there are two. A fork must put its own name there.

**6. Turn it on.**

```bash
gh variable set DEPLOY_PIPELINE --repo $REPO --body on
```

### First run

Run **Deploy** from the Actions tab. If AWS refuses the role, compare the environment, branch and `github_immutable_subject` with the trust policy. If a step fails with `AccessDenied`, read the log in the state bucket, add the one action to [`policies/`](policies/), add a test, and apply this folder again. Two things in the trust policy are from documentation and not yet seen working: the `sub` format with IDs for an environment, and `job_workflow_ref` on a workflow that is not reusable.

## The roles

Each can be assumed only with a GitHub token where all of these are exact (`StringEquals`, no wildcards): `aud`, `sub` (repository and environment), `repository_id`, `repository_owner_id`, `ref` (`refs/heads/main`), and `job_workflow_ref` (`deploy.yml` on `main`). Sessions last at most an hour. AWS lists these [condition keys](https://docs.aws.amazon.com/IAM/latest/UserGuide/reference_policies_iam-condition-keys.html) for GitHub; GitHub describes the [claims](https://docs.github.com/en/actions/reference/security/oidc). A pull request from a fork gets no token, matches no `sub`, and cannot use the environments.

**No IP allow-list, on purpose.** GitHub's hosted-runner list is about 7,500 ranges, far more than an IAM policy can hold (6,144 characters for a managed policy), it changes often, and every GitHub user shares it, so it would not tell your runs from anyone else's. The claims above do.

Neither role has `AdministratorAccess` or `PowerUserAccess`. Both are limited to `aws_region` and `us-east-1`, and have [explicit denies](policies/) for saved objects, table items, direct KMS use, key administration, sign-in changes, the audit trail, IAM users and keys, account actions, secrets, and themselves.

### What stays on `*`, and why

| Actions | Why |
| --- | --- |
| `bedrock:GetModelInvocationLoggingConfiguration`, `pricingplanmanager:GetSubscription`, `ListSubscriptions`, `logs:DescribeLogGroups`, `cloudwatch:DescribeAlarms`, `cognito-idp:DescribeUserPoolDomain`, `kms:ListAliases`, `route53:GetChange`, `cloudfront:GetCachePolicy`, `GetResponseHeadersPolicy`, `ListCachePolicies`, `ListResponseHeadersPolicies` | Reads with no resource to narrow them to |
| The `deny` statements | A deny is broader, and safer, on `*` |

Broad **within a kind**, because AWS assigns the IDs after the roles are written:

| Scope | Consequence |
| --- | --- |
| Every REST API in the Region (`/restapis/*`) | Another project's APIs in the same account could be changed. Use an account for this app alone |
| Reads of any user pool, KMS key, distribution, certificate or hosted zone in the account | Configuration can be read, including the Google client secret |
| `openchat-dev-*` names | Anything else you give that prefix falls inside |

## What a misused pipeline could still do

The roles are narrow, but **whoever controls what is merged to `main` and approved controls the running app.**

| Risk | What would close it |
| --- | --- |
| Changed chat or conversations code receives a signed-in user's ID token, which unlocks **that user's** saved data when they next use the app. It also sees their prompts. The same for changed web files, or a route repointed elsewhere | Deploy those functions only by hand, or Lambda code signing by a signer the pipeline cannot use. Neither is built |
| A changed role policy, kept within the boundary, can write the usage caps, budgets and model list, and call any model in the Region | Keep role policies manual |
| A route can be changed to need no sign-in | Keep API methods manual |
| The plan role reads the state, which holds both signing keys, the Google secret and the allowed addresses. Code on `main` runs in `plan` before the plan can be read: a new provider or data source could run commands there | The setup below makes `deploy-plan` wait for your approval too, so nothing runs with AWS access unasked. At that first approval there is no plan yet: review every change under `infra/` before merging it |
| Anyone holding your GitHub token or session can approve a run and change these settings | Multi-factor authentication, narrow tokens, and no agent session holding an admin token |
| Saved-conversation object **names** (user IDs and conversation IDs) can be listed, not read | Nothing here: a refresh of the bucket needs `s3:ListBucket` |
| A bad build dependency changes what ships. It cannot reach AWS from the build job | Dependency review and scanning (#6) |

## Detection

Each use or refused use of either role emails the alarms topic's [subscribers](../README.md#alarms-and-notification): two emails for a normal deploy. EventBridge sees these STS calls only while a **CloudTrail trail** is logging management events; this folder creates one unless `create_trail = false`. No fixed charge: the first copy of management events is free, and the log bucket is billed by use. The rule watches `aws_region`; outside `us-east-1`, a call made to STS's global endpoint may be recorded elsewhere and missed. Test it after setup: one run should bring the emails.

## Stop or remove

```bash
gh variable set DEPLOY_PIPELINE --repo $REPO --body off        # no new runs
gh run list --repo $REPO --workflow Deploy                     # cancel any waiting
```

If you suspect misuse:

1. In the IAM console, open each `conceptchat-pipeline-*` role, choose **Revoke active sessions** (an issued session otherwise lasts up to an hour), and empty the role's trust policy's `Principal` or delete the role.
2. Check what changed in CloudTrail, then deploy a reviewed `main` yourself.

To remove the pipeline for good: remove `role_boundary_name`, deploy, then `tofu -chdir=infra/pipeline destroy`. The order matters, because a boundary in use cannot be deleted. The trail's bucket must be emptied first.

## Models through another account (#334)

Temporary. The [boundary](policies/boundary.json.tftpl) allows no function to assume a role. With `model_role_arn` set in this root's `terraform.tfvars`, it gains [one statement](policies/boundary-model-role.json.tftpl): the chat and model check roles may assume that one role. Apply this root yourself before deploying the setting, and again after clearing it. The pipeline's own roles are still denied `sts:AssumeRole`, and the plan check is unchanged: it reads resource addresses, not policies, so the boundary is what limits the role. See [the steps](../model-account/README.md#set-up).
