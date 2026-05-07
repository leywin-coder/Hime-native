# Hime Native Scintilla Prototype

Native-only Hime IDE prototype using Scintilla/Lexilla directly, not Qt and not a webview.

Target stack:
- GTK3 shell on Linux
- Scintilla GTK widget for code editing
- Lexilla lexers for syntax highlighting
- Existing hime-tauri Rust backend behavior reimplemented or bridged incrementally

First goal: lightweight editor shell with explorer, tabs, status bar memory meter, open/save, and Scintilla syntax highlighting.

## Native dependency build

Upstream build commands verified from the upstream makefiles:

- Scintilla GTK3: `make -C third_party/scintilla/gtk GTK3=1`
  - Source: `third_party/scintilla/gtk/makefile`, which states GTK3 requires `GTK3=1`.
- Lexilla: `make -C third_party/lexilla/src`
  - Source: `third_party/lexilla/src/makefile`, which expects Scintilla headers at `../../scintilla/include`.

Convenience flow:

```sh
scripts/fetch_scintilla.sh
scripts/build_deps.sh
cmake -S . -B build
cmake --build build -j$(nproc)
./build/hime-native-scintilla
```

This project is native-only: GTK3 + direct Scintilla/Lexilla. No Qt, webview, React, or Monaco.
