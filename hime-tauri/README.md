# Hime Native

Hime Native is a Tauri 2 + React desktop IDE prototype.

## Current features

- Monaco editor with custom dark/light themes
- JSX/TSX-aware syntax highlighting
- Safe project-root sandboxed file operations
- Lazy project file explorer
- Activity bar panels for Explorer, Search, Source Control, Problems, Tasks, and Debugger
- Command palette:
  - `Ctrl+P` for files + commands
  - `Ctrl+Shift+P` for commands
- Integrated multi-tab PTY terminal
- Basic LSP integration:
  - diagnostics
  - completion
  - hover
  - go to definition
  - rename
  - document formatting
  - format on save
- Project-wide search
- Git status and Monaco diff editor integration
- Live streaming task runner with npm/Cargo/Make task detection
- Workspace/session persistence
- Debugger/DAP scaffold
- Toast notifications for common actions/errors
- Vibe Inspector post-code review agent for AI-written code risk analysis

## Prerequisites

- Node.js and npm
- Rust toolchain
- Tauri system dependencies for your OS
- Optional: `rust-analyzer` on your `PATH` for Rust LSP features
- Optional language servers:
  - `typescript-language-server`
  - `pyright-langserver`

## Run in development

```bash
npm install
npm run tauri dev
```

## Build frontend only

```bash
npm run build
```

## Validate project

```bash
npm run lint
npm run build
cd src-tauri && cargo check
npm audit --audit-level=moderate
```

## Run Vibe Inspector

After AI-written code changes, run the Vibe Inspector agent to fetch current risk references and generate a project-specific review report:

```bash
npm run vibe-inspector
```

To run normal validation and Vibe Inspector together after AI-written code:

```bash
npm run post-ai-code
```

The report is written to `reports/vibe-inspector.md`. See `docs/VIBE_INSPECTOR.md` for the agent mission and review checklist.

## Notes

File operations are sandboxed to the selected project root. Use **File > Open Folder...** to change the active project root.

The debugger panel is currently a DAP scaffold, not a complete debugger implementation yet.
