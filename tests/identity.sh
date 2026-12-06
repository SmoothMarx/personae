#!/usr/bin/env bash
# The published identity must be the project's, never a person's.
#
# Three things are public the moment they are pushed and cannot be fixed by
# editing a file afterwards: the author/committer email on a commit, the commit
# message, and anything the message quotes. A leak that was committed and then
# removed is still served by commits/<sha> forever, so this reads the WHOLE
# history, not the tip.
#
#   ./identity.sh           # scan every commit reachable from every ref
#
# Allowed identity: the GitHub noreply address (one address that identifies the
# project without publishing a mailbox). Override with PUBLIC_COMMIT_EMAIL.
#
# `tests/.private-identifiers` (git-ignored, never shipped) may hold one literal
# per line — your own profile names, host aliases, project labels. If it exists,
# history is scanned for those too. The file exists because a checker that ships
# a blacklist of what it is hiding discloses the thing it hides.
set -uo pipefail
cd "$(dirname "$0")/.."

ALLOWED="${PUBLIC_COMMIT_EMAIL:-55234597+SmoothMarx@users.noreply.github.com}"
status=0
fail() { echo "FAIL  $1"; shift; printf '%s\n' "$@" | sed 's/^/      /'; status=1; }

# 1. authorship ---------------------------------------------------------------
bad=$(git log --all --format='%ae|%ce' | tr '|' '\n' | sort -u \
      | grep -v -x -e "$ALLOWED" -e 'noreply@github.com' || true)
if [ -n "$bad" ]; then
  fail "commits authored or committed with an address that is not the project's:" $bad
  echo "      git config user.email $ALLOWED   # then rebuild the commit"
fi

# 2. message contents ---------------------------------------------------------
msgs=$(git log --all --format='%B')

hits=$(printf '%s\n' "$msgs" | grep -PI -o \
        '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}' \
      | grep -v '@users\.noreply\.github\.com' | sort -u || true)
[ -n "$hits" ] && fail "a commit message contains an email address:" $hits

hits=$(printf '%s\n' "$msgs" | grep -PI -o \
        '(C:[/\\]{1,2}Users[/\\]{1,2}|/home/|/Users/)(?!(you|user|hermes|alice|example|someone)\b)[A-Za-z0-9._-]+' \
      | sort -u || true)
[ -n "$hits" ] && fail "a commit message contains a real home directory:" $hits

hits=$(printf '%s\n' "$msgs" | grep -PI -o \
        '(^|[^0-9])(10\.[0-9]+\.[0-9]+\.[0-9]+|192\.168\.[0-9]+\.[0-9]+|172\.(1[6-9]|2[0-9]|3[01])\.[0-9]+\.[0-9]+)' \
      | sort -u || true)
[ -n "$hits" ] && fail "a commit message contains a LAN address:" $hits

hits=$(printf '%s\n' "$msgs" | grep -PI -o \
        '(^|[^0-9])100\.(6[4-9]|[7-9][0-9]|1[0-2][0-9])\.[0-9]+\.[0-9]+' \
      | sort -u || true)
[ -n "$hits" ] && fail "a commit message contains a tailnet address:" $hits

# 3. your own labels, if you keep a local list ---------------------------------
LOCAL_LIST="tests/.private-identifiers"
if [ -f "$LOCAL_LIST" ]; then
  while IFS= read -r word; do
    [ -z "$word" ] && continue
    case "$word" in \#*) continue ;; esac
    # word boundaries: a profile called `lima` must not fire on "matter"
    m=$(printf '%s\n' "$msgs" | grep -Pic -- "\\b${word}\\b" || true)
    t=$(git grep -I -l -P -i -- "\\b${word}\\b" $(git rev-list --all) -- 2>/dev/null | wc -l)
    if [ "${m:-0}" != "0" ] || [ "${t:-0}" != "0" ]; then
      echo "FAIL  your local label '$word' is in the published history (messages: ${m:-0}, commits touching it: ${t:-0})"
      status=1
    fi
  done <"$LOCAL_LIST"
fi

if [ "$status" -eq 0 ]; then
  echo "PASS  every commit is authored by the project, and no message carries an address, a home path or a private network id"
fi

exit "$status"
