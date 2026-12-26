#!/usr/bin/env bash
# Live checks of saved conversations (#139): save, list, read, update and delete
# through the API, then what IAM and KMS refuse, then that nothing is left.
# Run by the repository owner, from a checkout whose infra/dev is initialized,
# with an AWS session. It never calls the model.
#
#   AWS_PROFILE=your-sso-profile bash tests/live/conversations-smoke.sh <api-url> <allowed-origin>
#
# It asks for your access token and ID token without echoing them (both are in
# the response of the browser's "token" request). Neither is printed, saved, or
# put on a command line. It creates one conversation of made-up text and removes it.
set -euo pipefail

[ "$#" -eq 2 ] || { echo "usage: $0 <api-url> <allowed-origin>" >&2; exit 2; }
api="${1%/}"
origin="$2"
cd "$(dirname "${BASH_SOURCE[0]}")/../.."
export AWS_REGION="${AWS_REGION:-us-east-1}" AWS_PAGER=""
for tool in aws curl node tofu uuidgen; do
  command -v "$tool" >/dev/null || { echo "$tool is not installed" >&2; exit 2; }
done

out() { tofu -chdir=infra/dev output -raw "$1"; }
bucket="$(out conversations_bucket_name)"
table="$(out conversations_table_name)"
role="$(out conversations_role_arn)"
keys="$(tofu -chdir=infra/dev output -json conversation_key_arns |
  node -e 'console.log(Object.values(JSON.parse(require("fs").readFileSync(0))).join("\n"))')"
aws sts get-caller-identity >/dev/null || { echo "no working AWS session" >&2; exit 2; }

# -n takes the terminal out of line mode, where macOS stops at 1024 characters.
printf 'Access token (hidden): '
read -rs -n 8192 access || true
printf '\nID token (hidden): '
read -rs -n 8192 idtoken || true
printf '\n'
access="${access#Bearer }"
[ -n "$access" ] && [ -n "$idtoken" ] || { echo "both tokens are needed" >&2; exit 2; }

failures=0
pass() { echo "PASS $1"; }
fail() { echo "FAIL $1"; failures=$((failures + 1)); }

# call <method> <path> [json]; sets $status and $body. Headers come from standard
# input, so they are not in the process list.
call() {
  local method="$1" path="$2" reply
  local args=(-sS --max-time 30 -X "$method" -H "Origin: $origin" -H @- -w '\n%{http_code}')
  [ "$#" -lt 3 ] || args+=(-H 'Content-Type: application/json' --data "$3")
  reply="$(curl "${args[@]}" "$api$path" <<<"Authorization: Bearer $access
X-Id-Token: $idtoken")"
  status="${reply##*$'\n'}"
  body="${reply%$'\n'*}"
}

# check <name> <status> [javascript condition on the reply, "r"]
check() {
  if [ "$status" = "$2" ] && { [ "$#" -lt 3 ] ||
    printf '%s' "$body" | node -e 'const r = JSON.parse(require("fs").readFileSync(0)); process.exit(eval(process.argv[1]) ? 0 : 1)' "$3"; }; then
    pass "$1 ($status)"
  else
    fail "$1: status $status"
  fi
}

# denied <name> <command...>: passes only if AWS answers AccessDenied. Error
# text is not printed: it can hold your sub.
denied() {
  local name="$1" error
  shift
  if error="$("$@" 2>&1 >/dev/null)"; then
    fail "$name: it was ALLOWED"
  elif [[ "$error" == *AccessDenied* || "$error" == *"not authorized"* ]]; then
    pass "$name is refused"
  else
    fail "$name: failed, but not with AccessDenied"
  fi
}

call GET /me 2>/dev/null
sub="$(printf '%s' "$body" | node -e 'try { process.stdout.write(JSON.parse(require("fs").readFileSync(0)).sub ?? "") } catch {}')"
[ -n "$sub" ] || { echo "GET /me returned $status; is the access token fresh?" >&2; exit 1; }

id="$(uuidgen | tr 'A-F' 'a-f')"
other_id="$(uuidgen | tr 'A-F' 'a-f')"
object="users/$sub/$id.json"
item="{\"sub\":{\"S\":\"$sub\"},\"id\":{\"S\":\"$id\"}}"
created=false
trap '[ "$created" = false ] || { call DELETE "/conversations/$id"; echo "cleanup: delete returned $status"; }' EXIT

first='[{"role":"user","content":"Smoke test, made-up text."},{"role":"assistant","content":"One."}]'
second='[{"role":"user","content":"Smoke test, made-up text."},{"role":"assistant","content":"One."},{"role":"user","content":"Two."}]'

created=true
call PUT "/conversations/$id" "{\"version\":0,\"messages\":$first}"
check "save" 200 'r.version === 1 && r.state === "saved"'
[ "$status" = 200 ] || exit 1
call GET /conversations
check "list shows it" 200 "r.conversations.some((c) => c.id === '$id' && c.title !== null)"
call GET "/conversations/$id"
check "read" 200 'r.messages.length === 2 && r.messages[1].content === "One."'
call PUT "/conversations/$id" "{\"version\":1,\"messages\":$second}"
check "update" 200 'r.version === 2'
call PUT "/conversations/$id" "{\"version\":1,\"messages\":$first}"
check "stale update" 409 'r.code === "version_conflict"'
call PUT "/conversations/$other_id" "{\"version\":1,\"messages\":$first}"
check "update of a missing conversation" 404
call PUT "/conversations/$id" "{\"version\":2,\"sub\":\"x\",\"messages\":$first}"
check "a user in the request" 400

echo "-- what your administrator login cannot do"
key="$(aws s3api head-object --bucket "$bucket" --key "$object" --query SSEKMSKeyId --output text)"
version="$(aws s3api head-object --bucket "$bucket" --key "$object" --query VersionId --output text)"
if grep -qxF "$key" <<<"$keys"; then pass "stored with a user key"; else fail "not stored with a user key"; fi
denied "reading the document" aws s3api get-object --bucket "$bucket" --key "$object" /dev/null
denied "overwriting it" aws s3api put-object --bucket "$bucket" --key "$object" --server-side-encryption aws:kms --ssekms-key-id "$key"
denied "deleting it" aws s3api delete-object --bucket "$bucket" --key "$object"
denied "deleting a version" aws s3api delete-object --bucket "$bucket" --key "$object" --version-id "$version" --bypass-governance-retention
denied "deleting the entry" aws dynamodb delete-item --table-name "$table" --key "$item"
denied "using the user's key" aws kms encrypt --key-id "$key" --plaintext dGVzdA== --encryption-context "app=openchat"

echo "-- what your own signed-in session cannot do"
# The token is read from standard input, so it is not in the process list.
read -r key_id secret token <<<"$(aws sts assume-role-with-web-identity --role-arn "$role" \
  --role-session-name openchat-smoke --web-identity-token file:///dev/stdin \
  --query 'Credentials.[AccessKeyId,SecretAccessKey,SessionToken]' --output text <<<"$idtoken")"
# Without this, the commands below would fall back to another credential.
[ -n "${token:-}" ] || { echo "FAIL your ID token could not unlock the role" >&2; exit 1; }
as_user() {
  (
    unset AWS_PROFILE
    AWS_ACCESS_KEY_ID="$key_id" AWS_SECRET_ACCESS_KEY="$secret" AWS_SESSION_TOKEN="$token" "$@"
  )
}
stranger="00000000-0000-0000-0000-000000000000"
if as_user aws kms encrypt --key-id "$key" --plaintext dGVzdA== >/dev/null 2>&1; then
  pass "your session can use your key"
else
  fail "your session cannot use your key"
fi
while read -r other; do
  [ "$other" = "$key" ] || denied "using another user's key" as_user aws kms encrypt --key-id "$other" --plaintext dGVzdA==
done <<<"$keys"
denied "listing another user's folder" as_user aws s3api list-object-versions --bucket "$bucket" --prefix "users/$stranger/"
denied "querying another user's entries" as_user aws dynamodb query --table-name "$table" \
  --key-condition-expression '#s = :s' --expression-attribute-names '{"#s":"sub"}' \
  --expression-attribute-values "{\":s\":{\"S\":\"$stranger\"}}"
unset key_id secret token

echo "-- delete"
call DELETE "/conversations/$id"
check "delete" 200
call GET "/conversations/$id"
check "read after delete" 404
left="$(aws s3api list-object-versions --bucket "$bucket" --prefix "users/$sub/$id" --output json |
  node -e 'const r = JSON.parse(require("fs").readFileSync(0).toString() || "{}"); console.log((r.Versions?.length ?? 0) + (r.DeleteMarkers?.length ?? 0))')"
if [ "$left" = 0 ]; then pass "no object version or delete marker is left"; else fail "$left versions are left"; fi
entry="$(aws dynamodb get-item --table-name "$table" --key "$item" --consistent-read --query Item --output text)"
if [ -z "$entry" ] || [ "$entry" = None ]; then pass "no entry is left"; else fail "the entry is left"; fi
[ "$failures" -gt 0 ] || created=false
unset access idtoken

[ "$failures" -eq 0 ] || { echo "$failures check(s) failed" >&2; exit 1; }
echo "All checks passed."
