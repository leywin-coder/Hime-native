# Hime Native

Hime Native is a Tauri 2 + React desktop IDE prototype with:

- Monaco editor
- Project file tree
- Integrated PTY terminal
- Basic LSP stdio bridge
- Theme/font settings

## Prerequisites

- Node.js and npm
- Rust toolchain
- Tauri system dependencies for your OS
- Optional: `rust-analyzer` on your `PATH` for Rust LSP features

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
npm run check
cd src-tauri && cargo check
```

## Notes

File operations are sandboxed to the selected project root. Use **File > Open Folder...** to change the active project root.
