# Hime Native IDE Feature Gap Roadmap

This document tracks major IDE capabilities still missing or needing polish, excluding third-party extension support.

## 1. Project-wide search and replace

- Fast search across workspace files.
- Replace across files with preview before applying.
- Regex search.
- Case-sensitive and whole-word toggles.
- Include/exclude glob filters.
- Respect ignored folders such as `node_modules`, `target`, `dist`, `.git`.
- Optional indexed search for larger projects.

## 2. Editor workflow polish

- Better multi-cursor workflows and shortcuts.
- Breadcrumb navigation for current file path/symbols.
- Outline/symbol navigation for current file.
- Go to file, class, function, and symbol.
- Split editors and editor groups.
- Better tab management.
- Recently closed files.
- Improved large-file mode UX.

## 3. Stronger LSP integration

- Reliable diagnostics refresh.
- Code actions and quick fixes.
- Rename across files.
- Find references.
- Go to definition/declaration/implementation.
- Hover and signature help polish.
- Semantic highlighting.
- Auto-import support where language server provides it.
- Workspace symbol search.

## 4. Debugger / DAP integration

- Real Debug Adapter Protocol integration.
- Breakpoint UI and persistence.
- Step over, step into, step out, continue, pause, stop.
- Variables panel.
- Watch expressions.
- Call stack panel.
- Debug console.
- Launch configurations.

## 5. Git polish

- Inline diff gutter in the editor.
- Stage and unstage files.
- Stage and unstage individual hunks.
- Commit UI.
- Branch switching.
- Status refresh reliability.
- Conflict detection and conflict-resolution helpers.
- File history and blame view.

## 6. Settings polish

- Search settings.
- Better grouping and section descriptions.
- Reset individual setting.
- User settings vs workspace settings.
- Settings validation and warning messages.
- Import/export settings.

## 7. Performance tooling

- Built-in performance monitor.
- Input latency meter for typing responsiveness.
- Startup timing report.
- Render/update timing metrics.
- Memory usage trend panel.
- Large-file performance safeguards.
- Optional debug logging controls.

## 8. Workspace features

- Multi-root workspaces.
- `.hime` workspace config file.
- Project task definitions.
- Per-project environment variables.
- Per-project AI settings.
- Per-project LSP settings.
- Workspace trust mode for unknown folders.

## 9. Security and safety

- Permission model for shell commands and tasks.
- Trust mode before running project scripts.
- Safer AI file edit previews.
- Confirm destructive operations.
- Audit log for AI edits and command execution.
- Secrets redaction in terminal/AI context.

## 10. Packaging and release polish

- Proper app metadata for each platform.
- Auto-update flow.
- Crash logging and error reports.
- Portable builds.
- Signed installers.
- Release checklist automation.
- Version display and changelog UI.

## Suggested implementation priority

1. Project-wide search and replace.
2. LSP code actions, references, and rename.
3. Git diff gutter and staging basics.
4. Settings search and per-setting reset.
5. Performance monitor and input latency meter.
6. Workspace config and trust mode.
7. DAP debugger integration.
8. Packaging/release polish.
