#!/usr/bin/env bash
# Lightweight repository checks for pull requests and local verification.
#
# Usage:
#   bash .github/scripts/repository-checks.sh
#   bash .github/scripts/repository-checks.sh <base-sha> <head-sha>
#
# With no arguments, checks tracked files for unresolved conflict markers and
# shell syntax. With base and head SHAs, also checks the PR diff for whitespace
# errors. This script intentionally requires only Git and Bash.

set -euo pipefail

export LC_ALL=C

usage() {
  echo "usage: bash .github/scripts/repository-checks.sh [<base-sha> <head-sha>]" >&2
}

if [ "$#" -ne 0 ] && [ "$#" -ne 2 ]; then
  usage
  exit 2
fi

repo_root=$(git rev-parse --show-toplevel 2>/dev/null) || {
  echo "repository-checks: not inside a Git work tree" >&2
  exit 2
}
cd "$repo_root"

status=0

if [ "$#" -eq 2 ]; then
  base=$1
  head=$2

  case "$base" in
    '' | *[!0-9a-fA-F]*)
      echo "repository-checks: base revision is not a hexadecimal SHA" >&2
      exit 2
      ;;
  esac
  case "$head" in
    '' | *[!0-9a-fA-F]*)
      echo "repository-checks: head revision is not a hexadecimal SHA" >&2
      exit 2
      ;;
  esac

  diff_status=0
  diff_output=$(git diff --check "$base...$head" -- 2>&1) || diff_status=$?

  if [ "$diff_status" -ne 0 ] && [ -n "$diff_output" ]; then
    # git diff --check also reports Git's built-in conflict-marker matches.
    # Filter those lines here because the dedicated conflict check below can
    # distinguish real markers from ordinary documentation such as a
    # seven-equals Markdown setext heading underline.
    filtered=
    while IFS= read -r line; do
      case "$line" in
        *': leftover conflict marker') ;;
        *) filtered="${filtered}${line}"$'\n' ;;
      esac
    done <<< "$diff_output"

    if [ -n "$filtered" ]; then
      printf '%s' "$filtered" >&2
      echo "repository-checks: FAIL: git diff --check reported whitespace errors in the PR diff." >&2
      status=1
    fi
  elif [ "$diff_status" -ne 0 ]; then
    echo "repository-checks: FAIL: git diff --check failed without diagnostics." >&2
    status=1
  fi
fi

check_conflict_markers() {
  local file line line_no candidates has_outer has_bare_separator previous_line found

  found=0

  while IFS= read -r -d '' file; do
    [ -f "$file" ] || continue

    line_no=0
    candidates=
    has_outer=0
    has_bare_separator=0
    previous_line=

    while IFS= read -r line || [ -n "$line" ]; do
      line_no=$((line_no + 1))
      line=${line%$'\r'}

      case "$line" in
        '<<<<<<<' | '<<<<<<<'[[:space:]]* | '>>>>>>>' | '>>>>>>>'[[:space:]]*)
          has_outer=1
          candidates="${candidates}${line_no}:${line}"$'\n'
          ;;
        '=======')
          if [ -z "$previous_line" ]; then
            has_bare_separator=1
          fi
          candidates="${candidates}${line_no}:${line}"$'\n'
          ;;
      esac

      previous_line=$line
    done < "$file"

    # A bare seven-equals line is also a Markdown setext heading underline.
    # Treat it as a conflict marker only at the start of a file, after a blank
    # line, or when the file has a start/end marker. This avoids flagging an
    # ordinary heading such as "Heading" followed by "=======" while still
    # catching a lone separator left behind by an incomplete conflict edit.
    if [ "$has_outer" -eq 1 ] || [ "$has_bare_separator" -eq 1 ]; then
      found=1
      printf 'repository-checks: unresolved conflict markers in %s:\n' "$file" >&2
      while IFS= read -r line; do
        [ -n "$line" ] || continue
        printf '  %s:%s\n' "$file" "$line" >&2
      done <<< "$candidates"
    fi
  done < <(git ls-files -z)

  if [ "$found" -ne 0 ]; then
    echo "repository-checks: FAIL: unresolved conflict markers found in tracked files." >&2
    return 1
  fi
}

check_shell_syntax() {
  local file first_line found

  found=0

  while IFS= read -r -d '' file; do
    if ! bash -n -- "$file"; then
      printf 'repository-checks: shell syntax error in %s\n' "$file" >&2
      found=1
    fi
  done < <(git ls-files -z -- '*.sh' '*.bash')

  while IFS= read -r -d '' file; do
    case "${file##*/}" in
      *.*) continue ;;
    esac
    [ -f "$file" ] || continue

    first_line=
    IFS= read -r first_line < "$file" || :

    case "$first_line" in
      '#!'*'/sh' | '#!'*'/sh '* | '#!'*'/bash' | '#!'*'/bash '* | \
        '#!'*'/env sh' | '#!'*'/env sh '* | '#!'*'/env bash' | '#!'*'/env bash '* | \
        '#!'*'/env -S sh' | '#!'*'/env -S sh '* | '#!'*'/env -S bash' | '#!'*'/env -S bash '*)
        if ! bash -n -- "$file"; then
          printf 'repository-checks: shell syntax error in %s\n' "$file" >&2
          found=1
        fi
        ;;
    esac
  done < <(git ls-files -z)

  if [ "$found" -ne 0 ]; then
    echo "repository-checks: FAIL: shell syntax validation failed." >&2
    return 1
  fi
}

check_conflict_markers || status=1
check_shell_syntax || status=1

if [ "$status" -eq 0 ]; then
  echo "repository-checks: all checks passed."
fi

exit "$status"