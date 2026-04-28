# 🚀 Native Qt6 IDE Roadmap: "Hime Native"

This roadmap outlines the steps to build a high-performance, multi-language native IDE using C++ and Qt6.

## 🟢 Phase 1: The Native Shell (Foundation)
- [x] **Project Setup**: Initialize CMake build system for Qt6 (Widgets, Core, GUI).
- [x] **Main Window (`QMainWindow`)**: Set up the core application window with a dark theme palette.
- [x] **Dockable Panels (`QDockWidget`)**: Create the layout for the Sidebar (Explorer) and Bottom Panel (Terminal/Output).
- [x] **File Explorer (`QFileSystemModel` + `QTreeView`)**: Implement a native, high-performance, asynchronous file tree that handles large directories instantly.
- [x] **Central Editor Area (`QTabWidget`)**: Implement a multi-tab system for opening files.

## 🟡 Phase 2: The Core Editor Engine
- [x] **Text Component**: Wrap `QPlainTextEdit` (or integrate a high-performance editor widget like QScintilla/KSyntaxHighlighting).
- [x] **Line Numbers & Gutter**: Implement a custom paint event to draw line numbers and Git modification markers in the margin.
- [x] **Syntax Highlighting (`QSyntaxHighlighter`)**: Implement basic regex-based highlighting for core languages as a fallback.
- [x] **Basic Editing Features**: Auto-indentation, bracket matching, and multi-line selection.

## 🟠 Phase 3: The "Smart Brain" (C++ LSP Client)
*This is how we support ALL languages without hardcoding them.*
- [x] **LSP Client Architecture**: Implement a `QProcess`-based manager to spawn Language Servers (e.g., `clangd`, `rust-analyzer`).
- [x] **JSON-RPC Bridge**: Write a QIODevice-based JSON-RPC parser to send/receive messages asynchronously without blocking the UI thread.
- [ ] **Diagnostics UI**: Parse LSP `textDocument/publishDiagnostics` and draw red squiggles using custom QTextCharFormat.
- [ ] **IntelliSense/Auto-completion**: Implement `QCompleter` or a custom popup widget that populates from LSP `textDocument/completion` requests.
- [ ] **Hover/Tooltips**: Implement native `QToolTip` integration for LSP hover requests.

## 🔴 Phase 4: Project Management & Search
- [ ] **Command Palette UI**: Create a centered frameless `QDialog` with a `QLineEdit` and `QListView` for fuzzy-finding commands and files.
- [ ] **Fast Global Search**: Integrate `ripgrep` via `QProcess` for lightning-fast multi-threaded searching across the workspace, displaying results in a dockable list.
- [ ] **Settings System (`QSettings`)**: Implement JSON-based configuration parsing for user preferences (themes, font sizes).

## 🟣 Phase 5: Integrated Terminal & Version Control
- [ ] **Native Terminal Emulator**: Integrate a native terminal widget (like QTermWidget or a custom PTY bridge) into the bottom dock.
- [ ] **Git Integration**: Wrap command-line `git` calls or use `libgit2` to show file statuses in the `QTreeView` (e.g., coloring modified files orange).

## ⚪ Phase 6: Polish & Extensibility
- [ ] **Custom Styling (QSS/Palette)**: Refine the UI with Qt Style Sheets to perfectly match the sleek, flat aesthetic of modern IDEs (like WebStorm or VS Code).
- [ ] **Plugin System (Optional)**: Design a C++ dynamic library loading system (`QPluginLoader`) if custom extensions are required.
