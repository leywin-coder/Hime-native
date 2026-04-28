# Implementation Recommendations for Hime Native

## High Priority

### 1. Terminal Improvements
- [ ] **Terminal resizing**: Sync xterm dimensions with PTY when window resizes
- [ ] **Multiple terminal tabs**: Allow opening multiple terminal sessions
- [ ] **Terminal controls**: Add kill session, clear buffer buttons
- [ ] **Color themes**: Support terminal ANSI color schemes

### 2. Editor Enhancements
- [ ] **File tabs**: Replace single editor with tabbed interface for multiple open files
- [ ] **Save confirmation**: Add dirty state tracking and save prompts
- [ ] **New file creation**: Command to create new files from file tree
- [ ] **File deletion**: Context menu to delete files/directories
- [ ] **Rename files**: Right-click rename in file explorer

### 3. Project Navigation
- [ ] **Current project root**: Make project root configurable (currently hardcoded to ".")
- [ ] **Recent projects**: Track and display recently opened projects
- [ ] **Search**: Global file search (Ctrl+P) with fuzzy matching

## Medium Priority

### 4. Editor Features
- [ ] **Syntax highlighting**: Verify all relevant languages are supported
- [ ] **Line numbers**: Enable in Monaco editor
- [ ] **Find in file**: Ctrl+F search within current file
- [ ] **Replace**: Find and replace functionality
- [ ] **Auto-formatting**: On-save formatting for supported languages
- [ ] **Code folding**: Add folding for code blocks

### 5. UI/UX
- [ ] **Resizable panes**: Drag to resize sidebar, editor, terminal
- [ ] **Sidebar collapse**: Toggle sidebar visibility
- [ ] **Terminal toggle**: Show/hide terminal panel
- [ ] **Full-screen mode**: Toggle for editor
- [ ] **Status bar enhancements**: Show line/column, git branch, file encoding

### 6. Settings/Prefs
- [ ] **Theme selector**: Light/dark/custom themes
- [ ] **Font settings**: Configure editor and terminal fonts
- [ ] **Preferences persistence**: Save settings to config file
- [ ] **Keybindings**: Customizable keyboard shortcuts

## Low Priority

### 7. Advanced Features
- [ ] **Git integration**: Show file status, diff view, basic git commands
- [ ] **Plugin system**: Architecture for extending editor functionality
- [ ] **Debugger support**: Basic debugging integration
- [ ] **LSP support**: Language Server Protocol for intellisense
- [ ] **Multiple cursors**: Multi-cursor editing support
- [ ] **Snippets**: Code snippets for common patterns
- [ ] **Terminal themes**: Sync with editor theme

### 8. Refactoring
- [ ] **Error handling**: Improve Rust error propagation and user feedback
- [ ] **Performance**: Optimize file tree loading (lazy loading for large dirs)
- [ ] **Type safety**: Add more TypeScript types for Tauri invoke/emit
- [ ] **Mobile support**: Prepare for Tauri mobile targets

## Technical Notes

### Dependencies Available
- `@monaco-editor/react` - Editor component
- `@xterm/xterm` + `@xterm/addon-fit` - Terminal rendering
- `portable-pty` - PTY for terminal
- `@tauri-apps/api` v2 - Tauri FFI
- `tauri-plugin-opener` - File opener plugin

### Rust Commands to Extend
- `start_terminal` -PTY terminal
- `write_to_terminal` - Send input to PTY
- `open_file` - Read file content
- `save_file` - Write file content
- `read_dir` - Recursive directory listing

### Current Limitations
- No project management (single hardcoded root)
- No file watch for external changes
- Terminal is not resizable
- No state persistence between sessions
- editor has no exit confirmation
