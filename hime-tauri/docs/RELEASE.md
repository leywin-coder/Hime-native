# Release build checklist

This project builds a Tauri 2 desktop application with a Vite/React frontend.

## Local validation

Run these checks before creating a release tag:

```bash
npm ci
npm run lint
npm test
npm run build
cd src-tauri
cargo check --locked
cargo test --locked
```

## Production bundle

Create native release artifacts with:

```bash
npm run tauri build
```

Generated installers and bundles are written under `src-tauri/target/release/bundle/`.

## Metadata and icons

- Product name: `Hime Native`
- Bundle identifier: `com.hime.native`
- Icons are declared in `src-tauri/tauri.conf.json` and stored in `src-tauri/icons/`.
- The web app shell title and favicon are set in `index.html`.

## Security and capabilities

- The default capability only grants `core:default` and `opener:default` to the main window.
- File dialog access is used from Rust backend code through `tauri-plugin-dialog` rather than exposed as a frontend capability.
- Content Security Policy is explicit in `src-tauri/tauri.conf.json`; avoid adding remote origins unless the feature requires them.

## Logging and crash diagnostics

The app initializes `tauri-plugin-log` for stdout and app log directory logging. In release builds, logs default to `info` level. In debug builds, logs default to `debug` level.

When triaging a production issue, collect:

1. Operating system and app version.
2. The latest `hime-native` log file from the platform app log directory.
3. Steps to reproduce and any terminal/LSP/task output shown in-app.

## Auto-update

Auto-update remains a TODO. Do not enable the updater until release signing keys, artifact hosting, and an update manifest process are defined.
