# Hime Native TODO Roadmap

## Biggest next priorities

- [ ] Rust backend module split
- [x] Real multi-LSP backend
- [x] Native recursive file watcher
- [ ] Git stage/commit workflow
- [x] Task cancellation/history
- [ ] Real DAP debugger
- [ ] Split editor panes
- [x] Recent projects/welcome screen

---

## Priority 1: Architecture / foundation

### Backend module split

`src-tauri/src/lib.rs` is still too large. Split it into modules:

- [ ] `files.rs`
- [ ] `terminal.rs`
- [ ] `lsp.rs`
- [ ] `git.rs`
- [ ] `tasks.rs`
- [ ] `debug.rs`
- [ ] `session.rs`
- [ ] `search.rs`
- [ ] `watcher.rs`
- [ ] `settings.rs`

Target structure:

```text
src-tauri/src/
  lib.rs
  files.rs
  terminal.rs
  lsp.rs
  git.rs
  tasks.rs
  debug.rs
  session.rs
  search.rs
  watcher.rs
  settings.rs
```

### Frontend component/hook split

Continue splitting `src/App.jsx` into focused components and hooks:

- [x] `SidebarPanels.jsx`
- [x] `ExplorerPanel.jsx`
- [x] `SearchPanel.jsx`
- [x] `ProblemsPanel.jsx`
- [x] `GitPanel.jsx`
- [x] `TasksPanel.jsx`
- [x] `DebugPanel.jsx`
- [x] `EditorArea.jsx`
- [x] `TerminalTabs.jsx`
- [ ] `useWorkspace.js`
- [ ] `useLsp.js`
- [ ] `useGit.js`
- [ ] `useTasks.js`
- [x] `useTerminals.js`

---

## Priority 2: Make existing IDE features real

### Real multi-LSP backend

Current frontend has language-server config, but backend still effectively handles one LSP process at a time.

Needed:

- [x] Multiple simultaneous LSP sessions
- [x] Session map keyed by language/server ID
- [x] Start/stop/list LSP sessions
- [x] Route LSP messages by session ID
- [x] Per-language root/capabilities

Example backend shape:

```rust
HashMap<String, LspSession>
```

### Native recursive file watcher

Current watcher is a polling scaffold.

Needed:

- [x] Use Rust `notify` crate
- [x] Recursive project watching
- [ ] Debounce events
- [x] Emit changed/created/deleted/renamed events
- [x] Stop/restart watcher when project root changes

### Full Debugger / DAP

Debug panel exists, but debugger is still a scaffold.

Needed:

- [ ] DAP stdio/socket transport
- [ ] initialize / launch / attach
- [ ] breakpoints
- [ ] step over / step into / step out
- [ ] variables panel
- [ ] call stack panel
- [ ] watch expressions
- [ ] debug console
- [ ] stopped/continued events

### Task management

Streaming task output exists.

Still needed:

- [x] Cancel running task
- [ ] Multiple concurrent tasks UI
- [x] Task history
- [x] Task status badges
- [ ] Problem matchers
- [x] Build/test task templates

### Git operations

Status and diff exist.

Still needed:

- [x] Stage / unstage files
- [x] Commit UI
- [x] Branch switch
- [x] Pull / push
- [x] Git blame
- [ ] File history
- [ ] Merge conflict helpers

### Better Git diff UX

Real original/modified content exists for files.

Still needed:

- [x] Clicking changed file reliably opens side-by-side diff
- [x] New file support
- [x] Deleted file support
- [ ] Renamed file support
- [ ] Inline/side-by-side toggle

### Search upgrades

Project search exists.

Still needed:

- [ ] `.gitignore` awareness
- [ ] Regex search
- [ ] Case sensitivity toggle
- [ ] Replace in files
- [ ] Search result preview highlighting

### Terminal upgrades

Multi-terminal tabs exist.

Still needed:

- [ ] Rename terminal
- [ ] Kill/restart terminal UI
- [ ] Split terminals
- [ ] Terminal/task integration

---

## Priority 3: Editor features

- [ ] Split editor panes
- [ ] Drag/drop tabs
- [x] Markdown preview
- [x] Image preview
- [x] Large/binary file detection
- [x] Autosave
- [x] File recovery after crash
- [ ] Editable keybindings
- [ ] Snippets
- [ ] Breadcrumbs
- [x] Outline / symbols panel
- [ ] Go to symbol in file/workspace
- [ ] Code actions / quick fixes
- [ ] Inline diagnostics decorations
- [x] Better format-on-save settings per language

---

## Priority 4: UX / app polish

- [x] Welcome screen
- [x] Recent projects UI
- [x] Better settings page
- [x] Loading states
- [x] Better empty states
- [x] Command palette categories
- [x] Notifications with actions
- [ ] Status bar real data:
  - [x] Git branch
  - [x] LSP status
  - [x] Task status
  - [x] Current line ending
  - [x] Encoding
- [ ] Theme customization
- [x] Resizable/savable layout persistence

---

## Priority 5: Packaging / production readiness

- [x] App icons/product metadata
- [x] Tauri capabilities review
- [x] Release builds
- [ ] Auto-update
- [x] Crash/error logging
- [ ] Tests:
  - [x] frontend component tests
  - [ ] Rust unit tests
  - [ ] integration tests
- [x] CI:
  - [x] lint
  - [x] build
  - [x] cargo check
  - [x] audit

---

## Repository hygiene

- [x] Decide what to do with untracked `free-claude-code/`:
  - [ ] delete if accidental
  - [x] add to `.gitignore` if local-only
  - [ ] move to submodule/package if intentional
