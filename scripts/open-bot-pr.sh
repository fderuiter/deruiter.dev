#!/usr/bin/env bash
# Records files a scheduled workflow regenerated on a pull request (#2992).
#
# Usage: scripts/open-bot-pr.sh <branch-prefix> <title> <body-file> <issue-title> <path>...
#   <branch-prefix>  e.g. chore/standards-watch-; the branch is the prefix
#                    plus the first 10 hex digits of the sha256 of the files
#   <title>          the commit and pull request title
#   <body-file>      the pull request body, in Markdown
#   <issue-title>    the issue commented on or opened when Actions may not
#                    open pull requests
#   <path>...        the regenerated files
#
# Does nothing when the files are unchanged, or when a branch already
# records the same content. Closes older open pull requests from the same
# prefix. Expects GH_TOKEN to be a short-lived GitHub App installation token
# with contents, pull-requests, and issues write (no actions permission) so
# gh pr create triggers native pull_request checks for ci.yml and
# study-data-core.yml. Falls back cleanly when run with github.token in a
# fork without App credentials. Used by standards-watch.yml and
# cdisc-library-sync.yml.

set -euo pipefail

if [ "$#" -lt 5 ]; then
  sed -n '4,11p' "$0" >&2
  exit 2
fi

prefix="$1"
title="$2"
body="$3"
issue_title="$4"
shift 4

if [ -z "$(git status --porcelain -- "$@")" ]; then
  echo "Nothing has changed."
  exit 0
fi

hash="$(cat "$@" | sha256sum | cut -c1-10)"
branch="$prefix$hash"
if git ls-remote --exit-code --heads origin "$branch" >/dev/null; then
  echo "$branch already records this change."
  exit 0
fi

{
  echo
  if [ "${BOT_PR_USING_APP_TOKEN:-false}" = "true" ]; then
    echo "Opened by the \`$GITHUB_WORKFLOW\` workflow (#2992) with a GitHub App token so native \`pull_request\` checks run automatically."
  else
    echo "Opened by the \`$GITHUB_WORKFLOW\` workflow (#2992) using \`github.token\`. Close and reopen this pull request to start native \`pull_request\` checks."
  fi
} >> "$body"

git config user.name "github-actions[bot]"
git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
git switch -c "$branch"
git add -- "$@"
git commit -m "$title"
git push origin "$branch"

while IFS= read -r old; do
  [ -n "$old" ] || continue
  gh pr close "$old" --delete-branch \
    --comment "Superseded by $branch."
done < <(
  gh pr list --state open --json number,headRefName |
    jq -r --arg prefix "$prefix" '.[] | select(.headRefName | startswith($prefix)) | .number'
)

if ! gh pr create --base main --head "$branch" --title "$title" --body-file "$body"; then
  echo "::warning::Could not open a pull request; recording the change on an issue instead."
  echo >> "$body"
  echo "The change is committed on branch \`$branch\`; open a pull request from it to record it." >> "$body"
  issue=$(gh issue list --state open --search "in:title \"$issue_title\"" \
    --json number --jq '.[0].number // empty')
  if [ -n "$issue" ]; then
    gh issue comment "$issue" --body-file "$body"
  else
    gh issue create --title "$issue_title" --body-file "$body"
  fi
fi
