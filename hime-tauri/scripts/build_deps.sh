#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
"$ROOT/scripts/fetch_scintilla.sh"
make -C "$ROOT/third_party/lexilla/src" -j"$(nproc)"
make -C "$ROOT/third_party/scintilla/gtk" GTK3=1 -j"$(nproc)"
