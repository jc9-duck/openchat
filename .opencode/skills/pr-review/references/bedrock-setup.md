# Reviewer Model and Bedrock Setup

This reference explains how the `pr-reviewer` agent selects its model and how a local operator supplies AWS access. It contains no credentials or account-specific values.

## Committed configuration

- `.opencode/agents/pr-reviewer.md` selects `amazon-bedrock/us.amazon.ergo-1.0` through OpenCode's provider/model syntax. `us.` is the US cross-region inference profile for Amazon Ergo 1.0, matching the project's initial `us-east-1` region and the approved plan's development-model direction.
- `.opencode/opencode.jsonc` sets the Bedrock provider region to `us-east-1`. This is project configuration, not an account identifier. Change that value to use another supported region, and change the agent's `model` value to use another reviewed Bedrock model or inference profile.
- No AWS profile name, access key, session token, account ID, key ARN, or `.env` value is committed. The provider uses the standard AWS credential chain.

To use a different model or region, edit the two committed values above. Alternatively, override the agent in a higher-precedence OpenCode config using the same `provider/model` form; do not put secrets in that override.

## Local credentials

Use either the standard AWS credential chain or a named local profile. For example, with a profile already configured through AWS IAM Identity Center:

```sh
aws sso login --profile <your-profile>
AWS_PROFILE=<your-profile> AWS_REGION=us-east-1 opencode
```

`AWS_PROFILE` activates the Bedrock provider without adding the profile name to the repository. OpenCode also recognizes supported access-key environment variables, web identity, and container credentials. Do not commit any of them.

If `providers.amazon-bedrock.settings.region` is removed, OpenCode falls back to `AWS_REGION`, then `AWS_DEFAULT_REGION`, then `us-east-1`. Keep the explicit project region when the team wants a repository-level default.

## Read-only model access

The reviewer only invokes the model; it does not manage Bedrock resources. A least-privilege local identity should permit only the required inference actions on the selected model or inference profile, such as `bedrock:InvokeModel` and `bedrock:InvokeModelWithResponseStream` where supported. Follow the AWS Bedrock security guidance and avoid broad managed policies for routine review.

## Verification commands

These are local operator checks, not repository build/test commands:

```sh
# Confirm the provider catalog exposes the configured model.
opencode models | grep 'amazon-bedrock/us.amazon.ergo-1.0'

# Confirm OpenCode discovers the project agent and its permission rules.
opencode debug agents

# Confirm the AWS identity and model are usable, without printing credentials.
aws sts get-caller-identity --profile <your-profile>
aws bedrock-runtime converse \
  --profile <your-profile> \
  --region us-east-1 \
  --model-id us.amazon.ergo-1.0 \
  --messages '[{"role":"user","content":[{"text":"Reply with exactly: BEDROCK_OK"}]}]' \
  --inference-config '{"maxTokens":512}' \
  --query 'output.message.content[?text].text | [0]' \
  --output text
```

`maxTokens` is set explicitly to avoid reserving unnecessary quota. The model may emit reasoning content before its text answer, so the query selects the text item rather than assuming it is the first content block.

If any of these checks fail, report that live Bedrock review was unavailable. Do not substitute a static review and call it a live model review.