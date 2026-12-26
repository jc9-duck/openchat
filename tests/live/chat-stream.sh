#!/usr/bin/env bash
# Sends one chat to a deployed API and prints each line of the reply with the
# seconds since the request started, to show that it arrives in pieces. Run by
# the repository owner: it makes one real, billed model call. It asks for an
# access token without echoing it; the token is never printed, saved, or put on
# a command line.
#
#   bash tests/live/chat-stream.sh <api-url> <allowed-origin>
set -euo pipefail

[ "$#" -eq 2 ] || { echo "usage: $0 <api-url> <allowed-origin>" >&2; exit 2; }
api="${1%/}"
origin="$2"

# -n takes the terminal out of line mode, where macOS stops at 1024 characters.
printf 'Access token (hidden): '
read -rs -n 8192 token || true
printf '\n'
[ -n "$token" ] || { echo "no token given" >&2; exit 2; }
token="${token#Bearer }"

# The header is read from standard input, so it is not in the process list.
curl -sS -N -i --max-time 90 "$api/chat" \
  -H "Origin: $origin" \
  -H 'Content-Type: application/json' \
  -H @- \
  --data '{"messages":[{"role":"user","content":"Count from 1 to 40, one number per line."}]}' \
  <<<"Authorization: Bearer $token" |
  perl -MTime::HiRes=time -ne 'BEGIN { $| = 1; $start = time } printf "%6.2fs  %s", time - $start, $_'
printf '\n'
unset token
