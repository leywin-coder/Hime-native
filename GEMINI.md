# Project Context: Hime Native IDE

## Overview
Hime Native is a high-performance, native Integrated Development Environment (IDE) prototype built with **C++17** and **Qt 6**. It aims to provide a lightweight yet powerful editing experience with a modern dark UI inspired by WebStorm's Darcula theme.

### Key Technologies
- **Framework:** Qt 6 (Core, Gui, Widgets)
- **Build System:** CMake
- **Language Support:** Integrated via Language Server Protocol (LSP)
- **UI/UX:** Custom dark theme stylesheet, tabbed editor interface, and dockable sidebars/terminal.

## Architecture
The project follows a standard Qt application structure:

- **`MainWindow` (`src/MainWindow.cpp/.h`):** The central hub of the application. Manages the `QTabWidget` for editors, the `QTreeView` for file navigation, and the integrated terminal dock. It also handles the orchestration of LSP clients for different languages.
- **`CodeEditor` (`src/CodeEditor.cpp/.h`):** A customized `QPlainTextEdit` that provides essential IDE features:
    - Line numbering area.
    - Current line highlighting.
    - Bracket matching and auto-pairing.
    - Basic auto-indentation and Tab key support (4 spaces).
- **`LspClient` (`src/LspClient.cpp/.h`):** Communicates with language servers via JSON-RPC over Standard I/O using `QProcess`. It supports initialization, `didOpen`, and `didChange` notifications, and receives diagnostics.
- **`Highlighter` (`src/Highlighter.cpp/.h`):** A regex-based `QSyntaxHighlighter` providing syntax coloring for C++, JavaScript, TypeScript, HTML, and CSS.

## Building and Running

### Prerequisites
- Qt 6 (Core, Gui, Widgets)
- CMake 3.16+
- C++17 compatible compiler (e.g., GCC 11+, Clang 12+)

### Commands
```bash
# Create build directory
mkdir -p build && cd build

# Configure and build
cmake ..
make -j$(nproc)

# Run the application
./HimeNative
```

## Development Conventions

- **Indentation:** Use 4 spaces for indentation (tabs are converted to spaces in the editor).
- **Style:** Adhere to Qt's coding style (CamelCase for methods, private members prefixed or in separate sections).
- **LSP Configuration:** Language servers are currently mapped in `MainWindow::getLspForLanguage`. Ensure the following are in your PATH for full functionality:
    - `clangd` (C/C++)
    - `typescript-language-server` (JS/TS)
    - `pyright-langserver` (Python)
- **UI Consistency:** All UI components should respect the dark theme defined in `src/main.cpp`.

## UI & Themes: WebStorm Aesthetic
The application is designed to mimic the **WebStorm** (New UI) experience. This includes:
- **Dual Themes:** Both "Darcula" (Dark) and "Light" schemes must be supported, matching WebStorm's specific color palettes (backgrounds, borders, highlights).
- **Interactive Feedback:** High-quality hover states, selection colors, and active tab indicators.
- **Typography:** Preference for 'JetBrains Mono' for editor content.

## Roadmap (Detailed)

### 🟢 Phase 1: The Native Shell (Foundation) - [PARTIAL]
- [x] Project Setup: CMake + Qt6.
- [x] Main Window (`QMainWindow`) with dark theme.
- [x] Dockable Panels (`QDockWidget`) for Explorer and Terminal.
- [x] File Explorer (`QFileSystemModel` + `QTreeView`).
- [x] Central Editor Area (`QTabWidget`).

### 🟡 Phase 2: The Core Editor Engine - [IN PROGRESS]
- [x] Wrap `QPlainTextEdit` for the central editor.
- [x] Line Numbers & Gutter (Basic).
- [x] Syntax Highlighting (`QSyntaxHighlighter`) fallback.
- [x] Basic Auto-indentation & Bracket Matching.
- [ ] Git modification markers in the margin.

### 🟠 Phase 3: The "Smart Brain" (LSP Client) - [IN PROGRESS]
- [x] `QProcess`-based LSP Manager.
- [x] Basic JSON-RPC Bridge (needs full response support).
- [x] Basic `didOpen` / `didChange` notifications.
- [ ] Diagnostics UI (Red squiggles).
- [ ] IntelliSense/Auto-completion (`textDocument/completion`).
- [ ] Hover/Tooltips integration.

### 🔴 Phase 4: Project Management & Search
- [ ] Command Palette UI (Centered fuzzy-finder).
- [ ] Fast Global Search (ripgrep integration).
- [ ] Settings System (`QSettings`) for theme switching.

### 🟣 Phase 5: Integrated Terminal & Version Control
- [ ] Native Terminal Emulator (PTY bridge).
- [ ] Git Integration (Status coloring in TreeView).

### ⚪ Phase 6: Polish & Extensibility
- [ ] Custom Styling (QSS/Palette) for perfect WebStorm matching.
- [ ] Dark/Light Theme Switcher logic.
- [ ] Plugin System (`QPluginLoader`).

