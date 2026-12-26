#!/usr/bin/env bash
# Build the web app and API functions, then apply infra/dev. Run by the repository owner, not by
# coding agents (see AGENTS.md). Needs an AWS session, for example:
#
#   AWS_PROFILE=your-sso-profile bash infra/deploy.sh [--yes]
#
# Nothing is changed in AWS until you type "yes" after reading the plan. With
# --yes it applies the plan without asking, including anything it destroys.
set -euo pipefail

die() {
  echo "deploy: $*" >&2
  exit 1
}

step() {
  printf '\n== %s\n' "$*"
}

assume_yes=false
if [ "$#" -eq 1 ] && [ "$1" = "--yes" ]; then
  assume_yes=true
elif [ "$#" -ne 0 ]; then
  die "usage: bash infra/deploy.sh [--yes]"
fi

cd "$(dirname "${BASH_SOURCE[0]}")/.."

step "Checking the checkout and AWS session"

for tool in git node npm tofu aws curl; do
  command -v "$tool" >/dev/null || die "$tool is not installed"
done

[ "$(git branch --show-current)" = "main" ] || die "switch to the main branch first"
[ -z "$(git status --porcelain --untracked-files=no)" ] || die "there are uncommitted changes"
# An untracked file here would be built or applied without having been reviewed.
[ -z "$(git status --porcelain -- src infra)" ] || die "there are untracked files in src/ or infra/"

git fetch --quiet origin main
[ "$(git rev-parse HEAD)" = "$(git rev-parse FETCH_HEAD)" ] || die "main does not match origin/main; run: git pull --ff-only"

[ -f infra/backend.hcl ] || die "infra/backend.hcl is missing (see infra/README.md)"
[ -f infra/dev/terraform.tfvars ] || [ -n "${TF_VAR_hosted_zone_id:-}" ] ||
  die "supply hosted_zone_id (see infra/README.md)"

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

step "Building the API functions"
(
  cd src/api
  npm ci
  npm run build
)

step "Building the web app"
(
  cd src/web
  npm ci
  VITE_COGNITO_LOGIN_URL="$login_url" \
    VITE_COGNITO_CLIENT_ID="$client_id" \
    VITE_COGNITO_ISSUER="$issuer" \
    VITE_API_URL="$api_url" \
    npm run build
)

step "Planning"
plan=deploy.tfplan
# A saved plan can contain account details, so never leave it behind.
trap 'rm -f "infra/dev/$plan"' EXIT

# Exit code 0 means no changes, 2 means changes, anything else is an error.
code=0
tofu -chdir=infra/dev plan -input=false -detailed-exitcode -out="$plan" || code=$?

case "$code" in
  0)
    step "Nothing to change"
    ;;
  2)
    if "$assume_yes"; then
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
  *)
    die "plan failed"
    ;;
esac

step "Checking the live site"
url="$(tofu -chdir=infra/dev output -raw site_url)"
status="$(curl -sS -o /dev/null -w '%{http_code}' --max-time 20 --retry 5 --retry-delay 10 --retry-all-errors "$url/")" ||
  die "could not reach $url"
[ "$status" = "200" ] || die "$url returned $status"
echo "$url returned 200"

api_url="$(tofu -chdir=infra/dev output -json | node -e '
  const all = JSON.parse(require("node:fs").readFileSync(0, "utf8"))
  process.stdout.write(all.api_url?.value ?? "")
')"
if [ -n "$api_url" ]; then
  status="$(curl -sS -o /dev/null -w '%{http_code}' --max-time 20 --retry 5 --retry-delay 10 --retry-all-errors "$api_url/health")" ||
    die "could not reach the API health route"
  [ "$status" = "200" ] || die "the API health route returned $status"
  echo "API health returned 200"
fi
