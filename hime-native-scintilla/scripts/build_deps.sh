#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
JOBS="${JOBS:-$(nproc 2>/dev/null || echo 2)}"
SCINTILLA_DIR="$ROOT_DIR/third_party/scintilla"
LEXILLA_DIR="$ROOT_DIR/third_party/lexilla"

if [[ ! -d "$SCINTILLA_DIR/gtk" || ! -d "$LEXILLA_DIR/src" ]]; then
  echo "Missing third_party sources. Run scripts/fetch_scintilla.sh first." >&2
  exit 1
fi

command -v pkg-config >/dev/null || { echo "Missing pkg-config" >&2; exit 1; }
pkg-config --exists gtk+-3.0 gmodule-no-export-2.0 || {
  echo "Missing GTK3 development packages. Install gtk+-3.0 and gmodule headers, for example libgtk-3-dev on Debian/Ubuntu." >&2
  exit 1
}

# Some upstream snapshots use intptr_t/uintptr_t without directly including <stdint.h> in
# public headers. Keep third_party sources pristine and inject the standard header via CPPFLAGS.
CPPFLAGS="${CPPFLAGS:--include stdint.h}"

# Upstream Scintilla GTK makefile says: GTK 3 requires GTK3=1 on command line.
echo "Building Scintilla GTK3 with: make -C third_party/scintilla/gtk GTK3=1 CPPFLAGS='$CPPFLAGS' -j$JOBS"
make -C "$SCINTILLA_DIR/gtk" GTK3=1 CPPFLAGS="$CPPFLAGS" -j"$JOBS"

# Upstream Lexilla makefile is lexilla/src/makefile and expects ../../scintilla/include.
echo "Building Lexilla with: make -C third_party/lexilla/src CPPFLAGS='$CPPFLAGS' -j$JOBS"
make -C "$LEXILLA_DIR/src" CPPFLAGS="$CPPFLAGS" -j"$JOBS"

cat <<EOF

Built native dependencies:
  $SCINTILLA_DIR/bin/libscintilla.so
  $SCINTILLA_DIR/bin/scintilla.a
  $LEXILLA_DIR/bin/liblexilla.so
  $LEXILLA_DIR/bin/liblexilla.a
EOF
