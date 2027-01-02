#!/usr/bin/env bash
# Build the web app and API functions, then apply infra/dev. Run by the repository owner, not by
# coding agents (see AGENTS.md). Needs an AWS session, for example:
#
#   AWS_PROFILE=your-sso-profile bash infra/deploy.sh [--yes] [--check-models]
#
# Nothing is changed in AWS until you type "yes" after reading the plan. With
# --yes it applies the plan without asking, including anything it destroys.
#
# --check-models asks every model again after the apply (billed, a few minutes).
# Without it the daily check does that, except on the deploy that creates the
# check, which runs it so that the app has models to offer. It runs before the
# site and API checks, so that a check that fails cannot skip it (#312).
#
# A new API or distribution can refuse requests for a few minutes, so the site
# and API checks wait for a 200, up to DEPLOY_HEALTH_WAIT_SECONDS each (default
# 600).
#
# It stops before applying anything if Bedrock model invocation logging is on in
# the Region being deployed to, or if it cannot tell (#176): the log would hold
# prompts and replies. Nothing overrides this.
#
# A deploy that applies changes and completes sends one notice to the alarms
# topic (#269), which emails whoever has subscribed to it.
#
# The dependency installs and builds run through isolate.sh, without the AWS
# session (#177). That needs the sandbox macOS has; elsewhere they only lose
# the shell's variables, and can still read the AWS files on disk.
#
# --ci-plan and --ci-apply are the two halves of this script for the deploy
# pipeline (#4, infra/pipeline/ci.sh), which keeps everything printed here out
# of the public log. Neither builds: a job without AWS access has done that.
# --ci-plan leaves the saved plan behind, and --ci-apply applies it unasked.
set -euo pipefail

# macOS lets one program read another's environment, but not a system program's.
# A bash installed some other way would show this shell's to the build.
if [ "$(uname)" = "Darwin" ] && [ "$BASH" != "/bin/bash" ]; then
  exec /bin/bash "$0" "$@"
fi

die() {
  echo "deploy: $*" >&2
  exit 1
}

step() {
  printf '\n== %s\n' "$*"
}

assume_yes=false
check_models=false
ci=""
for arg in "$@"; do
  case "$arg" in
    --yes) assume_yes=true ;;
    --check-models) check_models=true ;;
    --ci-plan | --ci-apply)
      [ "${GITHUB_ACTIONS:-}" = "true" ] || die "$arg is for the deploy pipeline only"
      ci="${arg#--ci-}"
      ;;
    *) die "usage: bash infra/deploy.sh [--yes] [--check-models]" ;;
  esac
done

health_wait="${DEPLOY_HEALTH_WAIT_SECONDS:-600}"
[[ "$health_wait" =~ ^(0|[1-9][0-9]{0,4})$ ]] ||
  die "DEPLOY_HEALTH_WAIT_SECONDS must be a whole number of seconds, up to 99999"

# curl's own --retry does not retry a 403, so this asks until it gets a 200.
wait_for_200() {
  local deadline=$((SECONDS + health_wait)) status problem
  while :; do
    status="$(curl -sS -o /dev/null -w '%{http_code}' --max-time 20 "$1")" || status=""
    [ "$status" = "200" ] && return
    if [ -n "$status" ]; then problem="$1 returned $status"; else problem="could not reach $1"; fi
    [ "$SECONDS" -lt "$deadline" ] || die "$problem"
    echo "$problem; trying again in 10 seconds"
    sleep 10
  done
}

cd "$(dirname "${BASH_SOURCE[0]}")/.."

step "Checking the checkout and AWS session"

for tool in git node npm tofu aws curl; do
  command -v "$tool" >/dev/null || die "$tool is not installed"
done

[ "$(git branch --show-current)" = "main" ] || die "switch to the main branch first"
[ -z "$(git status --porcelain --untracked-files=no)" ] || die "there are uncommitted changes"
# An untracked file here would be built or applied without having been reviewed.
[ -z "$(git status --porcelain -- src infra)" ] || die "there are untracked files in src/ or infra/"
# Git ignores OpenTofu override files, so the checks above miss them, and
# OpenTofu would load them.
for file in infra/dev/{override,*_override}.{tf,tofu}{,.json}; do
  [ ! -e "$file" ] || die "$file would change what is applied without review; move it out of infra/dev"
done

git fetch --quiet origin main
[ "$(git rev-parse HEAD)" = "$(git rev-parse FETCH_HEAD)" ] || die "main does not match origin/main; run: git pull --ff-only"

[ -f infra/backend.hcl ] || die "infra/backend.hcl is missing (see infra/README.md)"
# The saved plan holds the settings, so applying it needs no settings file.
[ "$ci" = apply ] || [ -f infra/dev/terraform.tfvars ] || [ -n "${TF_VAR_hosted_zone_id:-}" ] || [ "${TF_VAR_use_custom_domain:-}" = "false" ] ||
  die "supply site_domain_name and hosted_zone_id, or use_custom_domain=false (see infra/README.md)"

aws sts get-caller-identity >/dev/null ||
  die "no working AWS session; set AWS_PROFILE and run: aws sso login"

step "Reading public sign-in settings"
tofu -chdir=infra/dev init -input=false -backend-config=../backend.hcl

# The build needs the outputs of the last apply. They are public values, passed
# only in the environment, so nothing account-specific is written to a file.
outputs="$(tofu -chdir=infra/dev output -json)" || die "could not read OpenTofu outputs"
output_value() {
  printf '%s' "$outputs" | node -e '
    const all = JSON.parse(require("node:fs").readFileSync(0, "utf8"))
    process.stdout.write(all[process.argv[1]]?.value ?? "")
  ' "$1"
}

login_url="$(output_value cognito_hosted_ui_url)"
client_id="$(output_value cognito_app_client_id)"
issuer="$(output_value cognito_issuer_url)"
api_url="$(output_value api_url)"
# Empty until the model check exists, so this apply would be the one creating it.
check_arn_before="$(output_value model_check_function_arn)"

if [ -z "$login_url$client_id$issuer" ]; then
  echo "WARNING: no Cognito outputs yet. This build will show \"Sign-in isn't set up\"."
  echo "If this apply creates Cognito, run this script again afterwards."
elif [ -z "$login_url" ] || [ -z "$client_id" ] || [ -z "$issuer" ]; then
  die "only some Cognito outputs exist; finish the Cognito apply first (see infra/README.md)"
fi
if [ -n "$login_url" ] && [ -z "$api_url" ]; then
  echo "WARNING: no API output yet. This build will not call the API."
  echo "If this apply creates the API, run this script again afterwards."
fi

if [ -z "$ci" ]; then
  step "Building the API functions"
  /bin/bash infra/isolate.sh src/api npm ci
  /bin/bash infra/isolate.sh src/api npm run build
fi

step "Building the web app"
# #151: this checkout is a clean, current main, so its number is the deployed one.
stamp="$(node infra/version.mjs)" || die "could not compute the version"
stamp_value() {
  printf '%s' "$stamp" | node -e '
    const all = JSON.parse(require("node:fs").readFileSync(0, "utf8"))
    process.stdout.write(all[process.argv[1]] ?? "")
  ' "$1"
}
version="$(stamp_value version)"
commit="$(stamp_value commit)"
commit_date="$(stamp_value date)"
[ "$commit" = "$(git rev-parse HEAD)" ] || die "could not read the commit to stamp"
[ -n "$version" ] ||
  echo "WARNING: no version number; this clone may be shallow. The site will show \"Unknown version\"."
echo "Version ${version:-unknown}, commit ${commit:0:7}, committed $commit_date"
if [ "$ci" = plan ]; then
  # The build job used placeholders, so that what it hands over names nothing
  # about this account.
  [ -n "$login_url" ] && [ -n "$api_url" ] ||
    die "there are no outputs to build with; run the first deploy yourself"
  node infra/pipeline/fill-config.mjs src/web/dist \
    "$login_url" "$client_id" "$issuer" "$api_url" || die "could not fill in the web settings"
elif [ -z "$ci" ]; then
  /bin/bash infra/isolate.sh src/web npm ci
  /bin/bash infra/isolate.sh src/web \
    VITE_COGNITO_LOGIN_URL="$login_url" \
    VITE_COGNITO_CLIENT_ID="$client_id" \
    VITE_COGNITO_ISSUER="$issuer" \
    VITE_API_URL="$api_url" \
    VITE_APP_VERSION="$version" \
    VITE_APP_COMMIT="$commit" \
    VITE_APP_COMMIT_DATE="$commit_date" \
    CONCEPTCHAT_DEPLOY_BUILD=1 \
    npm run build
fi
# OpenTofu follows links, with your rights, so a link here could publish any file.
links="$(find src/api/dist src/web/dist -type l)" || die "could not check the build output"
[ -z "$links" ] || die "the build left a symbolic link, so nothing was planned: $links"
# Published with the site, and compared with the live file after the apply.
printf '%s\n' "$stamp" >src/web/dist/version.json

step "Planning"
plan=deploy.tfplan
# A saved plan can contain secrets and account details, so keep it readable only
# by you and never leave it behind. An earlier file would keep its permissions.
if [ "$ci" = apply ]; then
  [ -f "infra/dev/$plan" ] || die "there is no saved plan to apply"
else
  rm -f "infra/dev/$plan"
fi
[ "$ci" = plan ] || trap 'rm -f "infra/dev/$plan"' EXIT

# Exit code 0 means no changes, 2 means changes, anything else is an error.
code=0
case "$ci" in
  apply) code=2 ;;
  # Read only: the plan role cannot write a lock, and a plan that has gone
  # stale is refused at apply.
  plan) (umask 077 && tofu -chdir=infra/dev plan -input=false -lock=false -detailed-exitcode -out="$plan") || code=$? ;;
  *) (umask 077 && tofu -chdir=infra/dev plan -input=false -detailed-exitcode -out="$plan") || code=$? ;;
esac

case "$code" in
  0 | 2) ;;
  *) die "plan failed" ;;
esac

# #176: invocation logging is an account setting for each Region, so OpenTofu
# does not see it. The Region comes from the plan, which is what gets applied.
step "Checking Bedrock model invocation logging"
region="$(tofu -chdir=infra/dev show -json "$plan" | node -e '
  const plan = JSON.parse(require("node:fs").readFileSync(0, "utf8"))
  process.stdout.write(plan.variables?.aws_region?.value ?? "")
')" && [ -n "$region" ] ||
  die "could not read the Region from the plan, so invocation logging was not checked; nothing was applied"
# Prints only "null" or "object", so no bucket or log group name is shown.
logging="$(aws bedrock get-model-invocation-logging-configuration --region "$region" \
  --query 'type(loggingConfig)' --output text)" ||
  die "could not tell whether Bedrock model invocation logging is on in $region, so nothing was applied.
The error is above. Your identity needs bedrock:GetModelInvocationLoggingConfiguration; check that and
the AWS session, then run this again."
case "$logging" in
  null) echo "Off in $region" ;;
  object)
    die "Bedrock model invocation logging is on in $region, so nothing was applied.
It can record every prompt and reply, which breaks Zero Data Retention. It covers the whole account in
that Region, so check who else relies on it. Then turn it off (Bedrock console, Settings) and run this
again. Logs already written stay until you delete them. See infra/README.md."
    ;;
  *) die "could not tell whether Bedrock model invocation logging is on in $region (unexpected answer), so nothing was applied" ;;
esac

# #334: with model_role_arn set, models are called in another account, which the
# check above does not cover. Not set means blank. The value is not printed.
model_role="$(tofu -chdir=infra/dev show -json "$plan" | node -e '
  const plan = JSON.parse(require("node:fs").readFileSync(0, "utf8"))
  process.stdout.write(plan.variables?.model_role_arn?.value ? "set" : "")
')" || die "could not read model_role_arn from the plan; nothing was applied"
if [ -n "$model_role" ]; then
  echo "NOTE: model_role_arn is set, so prompts are processed and billed in another AWS account.
This script cannot check that account. In $region, its Bedrock model invocation logging must be off
and its data retention mode none: see infra/model-account/README.md."
fi

[ "$ci" != plan ] || exit 0

case "$code" in
  0)
    step "Nothing to change"
    ;;
  2)
    if [ "$ci" = apply ]; then
      printf '\nApplying the plan that was approved.\n'
    elif "$assume_yes"; then
      printf '\n--yes: applying the plan above without asking.\n'
    else
      printf '\nRead the plan above, especially anything to be changed or destroyed.\n'
      printf 'Type "yes" to apply it: '
      answer=""
      read -r answer || true
      [ "$answer" = "yes" ] || die "not applied"
    fi

    step "Applying"
    tofu -chdir=infra/dev apply -input=false "$plan"
    ;;
esac

# #154, #185: ask every model now, if asked to, or if this apply created the
# check. A failure here does not undo the deployment: the daily run tries again.
check_arn="$(tofu -chdir=infra/dev output -json | node -e '
  const all = JSON.parse(require("node:fs").readFileSync(0, "utf8"))
  process.stdout.write(all.model_check_function_arn?.value ?? "")
')"
if [ -z "$check_arn" ]; then
  if "$check_models"; then
    echo "WARNING: there is no model check yet, so no model was checked."
  fi
elif ! "$check_models" && [ -n "$check_arn_before" ]; then
  step "Not checking the models"
  echo "The daily check will. To check now: bash infra/deploy.sh --check-models"
else
  step "Checking which models answer (billed; usually under a few minutes)"
  # New permissions can take a moment to apply, and a refusal hides a model.
  [ "$code" != 2 ] || sleep 15
  result="$(mktemp)"
  # One attempt and a read timeout past the function's own, so that the models
  # are not asked twice.
  if error="$(AWS_MAX_ATTEMPTS=1 aws lambda invoke --region "$(printf '%s' "$check_arn" | cut -d: -f4)" \
    --function-name "$check_arn" --cli-read-timeout 910 \
    --query FunctionError --output text "$result")" && [ "$error" = "None" ]; then
    printf '%s\n' "$(cat "$result")"
    echo "See infra/README.md to read which levels passed."
  else
    echo "WARNING: the model check did not finish. The app keeps its last result, or the whole list."
  fi
  rm -f "$result"
fi

step "Checking the live site"
url="$(tofu -chdir=infra/dev output -raw site_url)"
wait_for_200 "$url/"
echo "$url returned 200"

# The apply, or a plan with nothing to change, must leave this commit live.
# Retried because CloudFront can briefly serve the previous file.
live=""
for attempt in 1 2 3 4 5 6; do
  live="$(curl -fsS --max-time 20 "$url/version.json")" || live=""
  [ "$live" = "$stamp" ] && break
  [ "$attempt" = 6 ] || sleep 10
done
[ "$live" = "$stamp" ] ||
  die "$url/version.json does not match this deployment. Expected $stamp, got ${live:-nothing}"
echo "$url/version.json reports commit ${commit:0:7}"

api_url="$(tofu -chdir=infra/dev output -json | node -e '
  const all = JSON.parse(require("node:fs").readFileSync(0, "utf8"))
  process.stdout.write(all.api_url?.value ?? "")
')"
if [ -n "$api_url" ]; then
  wait_for_200 "$api_url/health"
  echo "API health returned 200"
fi

# #269: last, so that a deploy which stops anywhere above sends nothing. The
# message holds only the version, commit and time. Publishing uses the deployer's
# own session, and a failure only warns: the deployment is already complete.
if [ "$code" = 2 ]; then
  if ! topic_arn="$(tofu -chdir=infra/dev output -json | node -e '
    const all = JSON.parse(require("node:fs").readFileSync(0, "utf8"))
    process.stdout.write(all.alarm_topic_arn?.value ?? "")
  ')"; then
    echo "WARNING: could not read the notification topic, so no deployment email was sent."
  elif [ -n "$topic_arn" ]; then
    step "Sending the deployment notice"
    if aws sns publish --region "$(printf '%s' "$topic_arn" | cut -d: -f4)" \
      --topic-arn "$topic_arn" --cli-connect-timeout 10 --cli-read-timeout 20 \
      --subject "ConceptChat deployed${version:+ v$version}" \
      --message "A deployment completed.
Version: ${version:-unknown}
Commit: ${commit:0:7}
Time: $(date -u '+%Y-%m-%d %H:%M UTC')" >/dev/null; then
      echo "Published. It reaches only confirmed subscribers (see infra/README.md)."
    else
      echo "WARNING: the deployment notice was not sent. The deployment itself is complete."
    fi
  fi
fi
