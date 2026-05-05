# Hime Native TODO Roadmap

## Biggest next priorities

- [ ] Rust backend module split
- [ ] Real multi-LSP backend
- [ ] Native recursive file watcher
- [ ] Git stage/commit workflow
- [ ] Task cancellation/history
- [ ] Real DAP debugger
- [ ] Split editor panes
- [ ] Recent projects/welcome screen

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

- [ ] `SidebarPanels.jsx`
- [ ] `ExplorerPanel.jsx`
- [ ] `SearchPanel.jsx`
- [ ] `ProblemsPanel.jsx`
- [ ] `GitPanel.jsx`
- [ ] `TasksPanel.jsx`
- [ ] `DebugPanel.jsx`
- [ ] `EditorArea.jsx`
- [ ] `TerminalTabs.jsx`
- [ ] `useWorkspace.js`
- [ ] `useLsp.js`
- [ ] `useGit.js`
- [ ] `useTasks.js`
- [ ] `useTerminals.js`

---

## Priority 2: Make existing IDE features real

### Real multi-LSP backend

Current frontend has language-server config, but backend still effectively handles one LSP process at a time.

Needed:

- [ ] Multiple simultaneous LSP sessions
- [ ] Session map keyed by language/server ID
- [ ] Start/stop/list LSP sessions
- [ ] Route LSP messages by session ID
- [ ] Per-language root/capabilities

Example backend shape:

```rust
HashMap<String, LspSession>
```

### Native recursive file watcher

Current watcher is a polling scaffold.

Needed:

- [ ] Use Rust `notify` crate
- [ ] Recursive project watching
- [ ] Debounce events
- [ ] Emit changed/created/deleted/renamed events
- [ ] Stop/restart watcher when project root changes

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

- [ ] Cancel running task
- [ ] Multiple concurrent tasks UI
- [ ] Task history
- [ ] Task status badges
- [ ] Problem matchers
- [ ] Build/test task templates

### Git operations

Status and diff exist.

Still needed:

- [ ] Stage / unstage files
- [ ] Commit UI
- [ ] Branch switch
- [ ] Pull / push
- [ ] Git blame
- [ ] File history
- [ ] Merge conflict helpers

### Better Git diff UX

Real original/modified content exists for files.

Still needed:

- [ ] Clicking changed file reliably opens side-by-side diff
- [ ] New file support
- [ ] Deleted file support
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
- [ ] Markdown preview
- [ ] Image preview
- [ ] Large/binary file detection
- [ ] Autosave
- [ ] File recovery after crash
- [ ] Editable keybindings
- [ ] Snippets
- [ ] Breadcrumbs
- [ ] Outline / symbols panel
- [ ] Go to symbol in file/workspace
- [ ] Code actions / quick fixes
- [ ] Inline diagnostics decorations
- [ ] Better format-on-save settings per language

---

## Priority 4: UX / app polish

- [ ] Welcome screen
- [ ] Recent projects UI
- [ ] Better settings page
- [ ] Loading states
- [ ] Better empty states
- [ ] Command palette categories
- [ ] Notifications with actions
- [ ] Status bar real data:
  - [ ] Git branch
  - [ ] LSP status
  - [ ] Task status
  - [ ] Current line ending
  - [ ] Encoding
- [ ] Theme customization
- [ ] Resizable/savable layout persistence

---

## Priority 5: Packaging / production readiness

- [ ] App icons/product metadata
- [ ] Tauri capabilities review
- [ ] Release builds
- [ ] Auto-update
- [ ] Crash/error logging
- [ ] Tests:
  - [ ] frontend component tests
  - [ ] Rust unit tests
  - [ ] integration tests
- [ ] CI:
  - [ ] lint
  - [ ] build
  - [ ] cargo check
  - [ ] audit

---

## Repository hygiene

- [ ] Decide what to do with untracked `free-claude-code/`:
  - [ ] delete if accidental
  - [ ] add to `.gitignore` if local-only
  - [ ] move to submodule/package if intentional
