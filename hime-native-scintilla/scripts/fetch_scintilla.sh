#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
THIRD_PARTY="$ROOT_DIR/third_party"
SCINTILLA_DIR="$THIRD_PARTY/scintilla"
LEXILLA_DIR="$THIRD_PARTY/lexilla"

SCINTILLA_REPO="${SCINTILLA_REPO:-https://github.com/mirror/scintilla.git}"
LEXILLA_REPO="${LEXILLA_REPO:-https://github.com/ScintillaOrg/lexilla.git}"
GIT_DEPTH="${GIT_DEPTH:-1}"

mkdir -p "$THIRD_PARTY"

clone_or_update() {
  local repo="$1"
  local dir="$2"
  if [[ -d "$dir/.git" ]]; then
    echo "Updating $(basename "$dir")"
    git -C "$dir" fetch --depth "$GIT_DEPTH" origin
    git -C "$dir" checkout FETCH_HEAD
  elif [[ -e "$dir" ]]; then
    echo "ERROR: $dir exists but is not a git checkout" >&2
    exit 1
  else
    echo "Cloning $repo -> $dir"
    git clone --depth "$GIT_DEPTH" "$repo" "$dir"
  fi
}

clone_or_update "$SCINTILLA_REPO" "$SCINTILLA_DIR"
clone_or_update "$LEXILLA_REPO" "$LEXILLA_DIR"

cat <<EOF

Fetched native editor dependencies:
  Scintilla: $SCINTILLA_DIR
  Lexilla:   $LEXILLA_DIR
EOF
