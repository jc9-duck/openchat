# Models in another account (temporary, #334)

A new AWS account can start with model limits of zero. Until the limits arrive, the app can call models through a role in another account that has them. Everything else stays in the app's account: sign-in, data, usage caps, budgets, the list of models and web search.

This is a stopgap. [Undo it](#undo) once the app's account has limits.

Two accounts are named here: the **app account** runs the app (`infra/dev`), and the **model account** lends its models (this folder). Only the owner applies this.

## What it changes

- **Billing.** Model use is billed to the model account, at that account's prices for the same Region. **The app account's AWS budget and Cost Explorer do not see it**, so set a budget in the model account. The app's own limits still apply: the daily and monthly chat caps and each user's spending budget.
- **Where prompts are processed.** Prompts and replies go to Bedrock in the model account, in the same Region. Its account settings now apply to them, not the app account's:
  - [Model invocation logging](https://docs.aws.amazon.com/bedrock/latest/userguide/model-invocation-logging.html) **must be off**, or every prompt and reply can be written to a log there.
  - The [data retention mode](https://docs.aws.amazon.com/bedrock/latest/userguide/data-retention.html) **must be `none`**.
  - **`deploy.sh` cannot check either one.** It checks only the app account, and prints a note while the role is set. Nothing notices if they are changed later.
- **CloudTrail records of model calls** are written in the model account.
- **Limits** are the model account's, shared with anything else that calls models there.

## What is created

One IAM role, `conceptchat-model-invoke`, tagged `project=conceptchat`, with one inline policy:

- It may only stream from the model families in [`config/models.json`](../../config/models.json), in one Region, with the same excluded names denied as in the app account. No AWS Marketplace permission, nothing else.
- It trusts the app account, and only for the roles `openchat-dev-api-chat` and `openchat-dev-model-check` (an `aws:PrincipalArn` condition, so a recreated role still works). No person can assume it.

Nothing is billed for the role.

## State

State stays **in this folder** (`terraform.tfstate`, ignored by Git), with no backend. The app's state bucket belongs to the app account, and this is applied with the model account's credentials: sharing the bucket would mean more access between the two accounts for a role that will be deleted. So apply and destroy it from the same checkout, not from a worktree you will remove. If the state is lost, delete the role `conceptchat-model-invoke` in the model account's IAM console.

## Set up

Run from the repository root, with an up-to-date `main`. `<model-profile>` is an AWS profile for the model account, and `<app-profile>` one for the app account.

1. In the model account, check both settings (use your Region):

   ```bash
   AWS_PROFILE=<model-profile> aws bedrock get-model-invocation-logging-configuration --region us-east-1
   AWS_PROFILE=<model-profile> aws bedrock get-account-data-retention --region us-east-1
   ```

   The first must print nothing, or no `loggingConfig`. The second must show `none`. To set it: `aws bedrock put-account-data-retention --mode none --region us-east-1`. That covers everything in the model account in that Region, and models that require retention are then refused there.

2. Create the role. Put the **app** account's ID in `terraform.tfvars`, and your Region if it is not `us-east-1`:

   ```bash
   cp infra/model-account/terraform.tfvars.example infra/model-account/terraform.tfvars
   tofu -chdir=infra/model-account init
   AWS_PROFILE=<model-profile> tofu -chdir=infra/model-account apply
   ```

   The plan adds two resources: the role and its policy. It stops if the credentials are for the app account.

3. **Only with the [deploy pipeline](../pipeline/README.md):** set `model_role_arn` in `infra/pipeline/terraform.tfvars` too and apply that root, before step 4. Its permissions boundary otherwise refuses the role.

4. Put the role's ARN (`tofu -chdir=infra/model-account output -raw role_arn`) in `infra/dev/terraform.tfvars` as `model_role_arn`. With the pipeline, upload that file again to `deploy-config/`. Then deploy and test every model in the model account (billed):

   ```bash
   AWS_PROFILE=<app-profile> bash infra/deploy.sh --check-models
   ```

   The plan changes the chat and model check functions and their role policies. If the model check warns that it did not finish, wait a minute and run the command again: a new permission can take a moment.

Do not publish the ARN or put it in an issue: it names the model account.

## If it fails

If the role cannot be assumed, chat answers that it is unavailable, and nothing is taken from a budget or counted. The function logs `model_role: assume_failed`; the model check fails and keeps its last list. Nothing falls back to the app account. Check that the ARN is right, that this root is applied, and that `app_account_id` is the app account.

## Owner scripts

`npm run probe` and `npm run probe:tools` ignore `model_role_arn`: only the two functions may assume the role. They use your own credentials, so to test the model account's models, run them with a profile for it. They then list models there too.

## Undo

1. Remove `model_role_arn` from `infra/dev/terraform.tfvars` (and from `infra/pipeline/terraform.tfvars`, and apply that root, if you set it there).
2. `AWS_PROFILE=<app-profile> bash infra/deploy.sh --check-models`. The app calls its own account again. Do this once the app account has limits: a model that keeps failing there is hidden.
3. `AWS_PROFILE=<model-profile> tofu -chdir=infra/model-account destroy`

No code change is needed.
