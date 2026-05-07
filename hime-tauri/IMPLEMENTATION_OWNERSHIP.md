# Two-Agent Implementation Ownership

This file prevents overlap while completing `ROADMAP_FEATURE_GAPS.md`.

## Agent Backend owns only

- `src-tauri/src/lib.rs`
- `src-tauri/Cargo.toml`
- `src-tauri/Cargo.lock`
- backend-only docs under `docs/` if needed

Backend responsibilities:

- Project-wide search/replace backend including apply replace.
- LSP backend request plumbing if needed.
- DAP/debug backend scaffolding if needed.
- Git backend commands: stage, unstage, commit, branch, blame/history, conflict info.
- Workspace backend: `.hime` config, tasks/env load/save, multi-root data structs if feasible.
- Security backend: trust state, command permission checks, audit log storage, secrets redaction helpers.
- Packaging backend helpers only if applicable.

## Agent Frontend owns only

- `src/App.jsx`
- `src/App.css`
- `src/components/**`
- `src/hooks/**`
- `src/utils/**`
- `src/keybindings.js`
- `settings.html`
- `src/settings-main.jsx`
- frontend-only docs under `docs/` if needed

Frontend responsibilities:

- UI for all roadmap features.
- Editor workflow polish: breadcrumbs, outline, symbols, split editors, recently closed files.
- LSP UI: quick fixes, references, rename, symbols, signature/hover polish using existing/backend commands.
- Debug UI panels and DAP controls wired to backend commands when available.
- Git UI: staging, commit, branch, conflict, blame/history views.
- Settings search/reset/user-vs-workspace/settings validation/import-export.
- Performance monitor/input latency/startup metrics/debug logging controls.
- Workspace UI: multi-root display, `.hime` config editor, trust prompts.
- Security UI: permissions, trust mode, AI edit audit display, secrets redaction toggles.
- Packaging UI: version/changelog/about/release info.

## Coordinator owns

- `ROADMAP_FEATURE_GAPS.md`
- `IMPLEMENTATION_OWNERSHIP.md`
- validation, integration, audits, final fixes

Agents must not edit files outside their ownership without stopping and reporting a blocker.
