#!/usr/bin/env bash
# Install the BACKEND half into EVERY profile on this machine, enabled.
#
# Why this exists: a Hermes profile is an island — `hermes plugins install`
# writes into ONE home ($HERMES_HOME/plugins/<id>) and enables it in ONE
# config.yaml. The desktop pane reads every profile, but its REST door
# (/api/plugins/personae/…) only exists where the backend is mounted, so an
# install that lands in a single profile looks "broken" the moment the pane is
# asked about another one. Run this after install and every profile answers.
#
#   ./install-all-profiles.sh              # symlink + enable, all profiles
#   ./install-all-profiles.sh --copy       # copy instead of symlink (Windows/no-symlinks)
#   ./install-all-profiles.sh --dry-run    # say what would change, touch nothing
#
# Idempotent: an already-correct profile reports "ok" and is not rewritten.
# A profile with no config.yaml is skipped by name — the plugin cannot be
# enabled in a home that does not exist, and inventing one would change what
# the gateway serves.
#
# Delivery is link -> RESTART. Plugin API routers mount once at import, so an
# edited api.py on disk changes NOTHING until the process that mounts it
# re-imports it. This script does not restart anything for you: on a desktop
# install that process hosts live agent sessions.
set -euo pipefail

SRC="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
NAME="personae"
HERMES_ROOT="${HERMES_ROOT:-$HOME/.hermes}"
MODE="link"
DRY=0

for arg in "$@"; do
  case "$arg" in
    --copy) MODE="copy" ;;
    --dry-run) DRY=1 ;;
    -h|--help) sed -n '2,25p' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "unknown flag: $arg" >&2; exit 2 ;;
  esac
done

[ -f "$SRC/plugin.yaml" ] || { echo "no plugin.yaml in $SRC" >&2; exit 2; }

say() { printf '%s\n' "$*"; }
act() { [ "$DRY" -eq 1 ] && say "  would $*" || { "$@"; }; }

# Put the plugin directory into <home>/plugins/<name>, leaving an identical tree
# alone. A symlink keeps one source of truth; --copy exists for hosts where
# linking is not a thing.
place() {
  local home="$1" dest="$1/plugins/$NAME"
  mkdir -p "$home/plugins"
  # Anything already installed is left exactly as it is — repointing a working
  # install at this checkout is not what "install" should ever mean.
  if [ -f "$dest/plugin.yaml" ]; then
    if [ -L "$dest" ]; then say "  plugin        ok (symlink)"; else say "  plugin        ok (directory)"; fi
    return 0
  fi
  if [ "$MODE" = "link" ]; then
    act rm -f "$dest"
    act ln -sfn "$SRC" "$dest"
    say "  plugin        linked"
  else
    if [ -d "$dest" ] && diff -rq "$SRC" "$dest" >/dev/null 2>&1; then
      say "  plugin        ok (copy)"; return 0
    fi
    act mkdir -p "$dest"
    act rsync -a --delete --exclude '__pycache__' --exclude '.git' "$SRC"/ "$dest"/
    say "  plugin        copied"
  fi
}

# Enable by the CLI, not by editing YAML: `hermes plugins enable` writes the
# exact key the loader reads, in the shape the app itself produces, and leaves
# the rest of the file alone. Hand-writing a plugins.enabled block was the only
# way this script could disagree with `hermes plugins list`.
enable() {
  local label="$1"
  if [ "$DRY" -eq 1 ]; then
    say "  config        would run: hermes -p $label plugins enable $NAME"
    return 0
  fi
  if hermes -p "$label" plugins enable "$NAME" >/dev/null 2>&1; then
    say "  config        enabled (hermes -p $label plugins enable $NAME)"
  else
    say "  config        NOT enabled — run: hermes -p $label plugins enable $NAME"
    failed=$((failed+1))
  fi
}

installed=0; skipped=0; failed=0
while IFS= read -r home; do
  cfg="$home/config.yaml"
  label="${home#$HERMES_ROOT/}"; [ "$label" = "$home" ] && label="default"
  if [ ! -f "$cfg" ]; then
    say "- $label: skipped (no config.yaml)"; skipped=$((skipped+1)); continue
  fi
  say "- $label"
  place "$home"
  enable "$label"
  installed=$((installed+1))
done < <(
  { echo "$HERMES_ROOT"; find "$HERMES_ROOT/profiles" -mindepth 1 -maxdepth 1 -type d 2>/dev/null | sort; } | while read -r h; do
      [ "$h" = "$HERMES_ROOT/profiles/default" ] && continue   # the root home IS default
      echo "$h"
    done
)

say ""
say "$installed profile(s) installed, $skipped skipped, $failed not enabled."
if [ "$DRY" -eq 0 ]; then
  say "restart the process that mounts plugin routers so the route exists:"
  say "  systemctl --user restart hermes-serve    # dashboard backend"
  say "  (on a migrated box the gateway owns :9119 — restart that instead)"
  say "check:  curl -s localhost:9119/api/plugins/$NAME/health"
fi
