#!/usr/bin/env bash
# Live checks of a deployed API: health, 401s, and CORS. It never calls the model. Run by the repository
# owner. It asks for an access token without echoing it; the token is never
# printed, saved, or put on a command line. Press Enter to skip that check.
#
#   bash tests/live/api-smoke.sh <api-url> <allowed-origin>
set -euo pipefail

[ "$#" -eq 2 ] || { echo "usage: $0 <api-url> <allowed-origin>" >&2; exit 2; }
api="${1%/}"
origin="$2"
failures=0

# request <method> <path> <origin> [curl args...]; sets $status and $headers.
request() {
  local method="$1" path="$2" from="$3"
  shift 3
  headers="$(curl -sS --max-time 20 -X "$method" -o /dev/null -D - -H "Origin: $from" "$@" "$api$path" | tr -d '\r')"
  status="$(printf '%s\n' "$headers" | awk '/^HTTP\// { code = $2 } END { print code }')"
}

allowed() {
  printf '%s\n' "$headers" | awk 'tolower($1) == "access-control-allow-origin:" { print $2 }'
}

# check <name> <expected status>: also requires the one allowed origin.
check() {
  if [ "$status" = "$2" ] && [ "$(allowed)" = "$origin" ]; then
    echo "PASS $1 ($status)"
  else
    echo "FAIL $1: status $status, allowed origin '$(allowed)'"
    failures=$((failures + 1))
  fi
}

request GET /health "$origin"
check "health" 200
request GET /me "$origin"
check "no token" 401
request GET /me "$origin" -H 'Authorization: Bearer not-a-token'
check "invalid token" 401
request OPTIONS /me "$origin" -H 'Access-Control-Request-Method: GET' -H 'Access-Control-Request-Headers: authorization'
check "preflight" 200
request POST /chat "$origin" -H 'Content-Type: application/json' --data '{}'
check "chat without a token" 401
request OPTIONS /chat "$origin" -H 'Access-Control-Request-Method: POST' -H 'Access-Control-Request-Headers: authorization,content-type'
check "chat preflight" 200
# A foreign origin is never echoed, so a browser blocks it.
request GET /me https://evil.example
check "foreign origin is not echoed" 401

token=""
# -n takes the terminal out of line mode, where macOS stops at 1024 characters
# and a token is longer.
printf 'Access token (hidden, Enter to skip): '
read -rs -n 8192 token || true
printf '\n'
if [ -n "$token" ]; then
  token="${token#Bearer }"
  # The header is read from standard input, so it is not in the process list.
  request GET /me "$origin" -H @- <<<"Authorization: Bearer $token"
  printf 'Expected 200 for a fresh access token, 401 for an ID or expired token.\n'
  echo "Got $status, allowed origin '$(allowed)'"
  request GET /me "$origin" -H @- <<<"Authorization: Bearer ${token%????}AAAA"
  check "altered signature" 401
  unset token
fi

[ "$failures" -eq 0 ] || { echo "$failures check(s) failed" >&2; exit 1; }
