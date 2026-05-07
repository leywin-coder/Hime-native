#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
mkdir -p "$ROOT/third_party"
cd "$ROOT/third_party"
if [ ! -d scintilla ]; then
  git clone --depth 1 https://github.com/mirror/scintilla.git scintilla
else
  git -C scintilla pull --ff-only || true
fi
if [ ! -d lexilla ]; then
  git clone --depth 1 https://github.com/ScintillaOrg/lexilla.git lexilla
else
  git -C lexilla pull --ff-only || true
fi
