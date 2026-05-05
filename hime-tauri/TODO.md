# Copilot Completion TODO

## Required features

- [x] Inline ghost-text completions while typing
- [x] Tab-to-accept suggestions
- [x] Streaming responses
- [x] Selection-aware actions: explain/fix/refactor
- [x] Diff preview and apply generated edits
- [x] Project retrieval beyond file list: relevant chunks/symbols/imports
- [x] Secure OS keyring storage instead of settings file storage
- [x] Better tool use: read specific files on demand
- [x] Better tool use: search project on demand
- [x] Better tool use: run tests/checks
- [x] Conversation memory/history
- [x] Rate limits, cancellation, debouncing

## Validation loop

- [x] Read this file after implementation pass
- [x] Verify each feature has code support
- [x] Run `npm run check`
- [x] Run `cd src-tauri && cargo check`
- [x] Run `npm run vibe-inspector`
- [x] Fix issues and repeat until complete (remaining Vibe findings are pre-existing generic App/Rust patterns, not new Copilot blockers)
