#!/usr/bin/env bash
# Headless harness for the Messenger pane — renders it with react-dom/server
# and asserts on the tree. Three suites: run.mjs (render), classes.mjs (every
# Tailwind class exists in the app's own stylesheet), icons.mjs (every codicon
# name exists in the font the app pins). Run it after every edit to plugin.js.
#
#   ./run.sh          # test the current plugin.js
#
# Exits non-zero on the first failing suite tally. Uses the desktop repo's
# react/react-dom so the harness exercises the same React the app ships.
set -euo pipefail

cd "$(dirname "$0")"

# Portability first: an artefact that only runs on this machine is tested by the
# first stranger who tries it. Cheap check, and it fails the run, not the user.
if [ -x ./portability.sh ]; then
  ./portability.sh || { echo; echo "portability check failed — fix the leak above"; exit 1; }
  echo
fi

# Then identity: the tree can be spotless while every commit publishes the
# author's mailbox. Both checks read the published surface, not the working tree.
if [ -x ./identity.sh ]; then
  ./identity.sh || { echo; echo "identity check failed — fix the author or the message above"; exit 1; }
  echo
fi

REPO="${HERMES_DESKTOP_REPO:-$HOME/.hermes/hermes-agent}"
WORK=work

# react + react-dom come from the desktop repo, at the version the app declares.
# A pnpm checkout hoists nothing to the repo root, so the package only exists
# inside node_modules/.pnpm — resolve it there instead of failing the run.
app_dep () { node -p "require('$REPO/apps/desktop/package.json').dependencies['$1'] || ''" 2>/dev/null | sed 's/^[~^]//'; }

dep_src () {
  local name="$1" want plain hit
  want=$(app_dep "$name")
  plain="$REPO/node_modules/$name"
  [ -e "$plain/package.json" ] && { printf '%s' "$plain"; return 0; }
  for hit in "$REPO"/node_modules/.pnpm/"$name"@"${want}"*/node_modules/"$name" \
             "$REPO"/node_modules/.pnpm/"$name"@*/node_modules/"$name"; do
    [ -e "$hit/package.json" ] && { printf '%s' "$hit"; return 0; }
  done
  return 1
}

REACT_SRC=$(dep_src react) || {
  echo "react not found under $REPO/node_modules — run: pnpm install --frozen-lockfile in $REPO" >&2
  exit 2
}
REACT_DOM_SRC=$(dep_src react-dom) || {
  echo "react-dom not found under $REPO/node_modules — run: pnpm install --frozen-lockfile in $REPO" >&2
  exit 2
}

rm -rf "$WORK"
mkdir -p "$WORK/node_modules/@hermes"

cp ../desktop/plugin.js "$WORK/plugin.js"
cp run.mjs "$WORK/run.mjs"
cp classes.mjs "$WORK/classes.mjs"
cp icons.mjs "$WORK/icons.mjs"
cp codicon-names.txt "$WORK/codicon-names.txt"
printf '{ "type": "module" }\n' >"$WORK/package.json"

# tests/sdk stands in for @hermes/plugin-sdk; react + react-dom come from the repo.
ln -sfn ../../../sdk "$WORK/node_modules/@hermes/plugin-sdk"
ln -sfn "$REACT_SRC" "$WORK/node_modules/react"
ln -sfn "$REACT_DOM_SRC" "$WORK/node_modules/react-dom"

# Node resolves the sdk through its REAL path (tests/sdk), so its own imports
# need react to be reachable from here too.
mkdir -p node_modules
ln -sfn "$REACT_SRC" node_modules/react
ln -sfn "$REACT_DOM_SRC" node_modules/react-dom

for dep in react react-dom; do
  [ -e "$WORK/node_modules/$dep" ] || {
    echo "missing $REPO/node_modules/$dep" >&2
    exit 2
  }
done

cd "$WORK"

node run.mjs
render=$?

HERMES_DESKTOP_SRC="${HERMES_DESKTOP_SRC:-$REPO/apps/desktop/src}" node classes.mjs
classes=$?

node icons.mjs
icons=$?

exit $(( render || classes || icons ))
