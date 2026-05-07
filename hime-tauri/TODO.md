# Hime Copilot Feature Roadmap

This TODO tracks the 12 recommended Copilot/IDE features and assigns each to a parallel implementation agent.

## Quality bar for every feature

- Keep the existing VS Code-like UX coherent.
- Prefer reusable helpers over one-off code.
- Preserve current working Copilot behavior.
- Add clear loading, empty, error, and success states.
- Validate with `npm run lint`, `npm run build`, and Rust checks if backend code changes.
- Do not expose API keys or secrets in logs.

---

## 1. Model Capability Badges

**Goal:** Display badges in Settings → AI model cards for model capability/status.

**Badges:**
- `Chat`
- `Reasoning`
- `Code`
- `Vision`
- `Unsupported`
- `Unavailable`
- `Network`

**Acceptance criteria:**
- Badges are derived from shared model metadata/classifier.
- Unsupported/unavailable/network states are visually distinct.
- Tooltips explain why a badge was assigned.
- Copy logs still works.

**Agent:** Feature Agent 01

---

## 2. Recommended Model Auto-Select

**Goal:** Automatically recommend and optionally select the fastest working chat model.

**Acceptance criteria:**
- After probing, rank `ok` models by latency.
- Show “Recommended” badge on best model.
- Add “Use best available model” button.
- Save selected model to settings.
- Do not auto-switch without user action unless setting is enabled.

**Agent:** Feature Agent 02

---

## 3. Copilot Diagnostics Fixer

**Goal:** Let Copilot read Problems/LSP diagnostics and generate fixes.

**Acceptance criteria:**
- Add command palette action: `Copilot: Fix Diagnostics`.
- Include current diagnostics, active file, and relevant context.
- Show generated edits in diff/preview flow.
- Handle no-diagnostics state gracefully.

**Agent:** Feature Agent 03

---

## 4. Selection-Aware AI Actions

**Goal:** Add right-click or command actions for selected code.

**Actions:**
- Explain
- Fix
- Refactor
- Add comments
- Generate tests

**Acceptance criteria:**
- Works from editor selection.
- Prompts include file path, language, and selected text.
- Edit-producing actions use preview/apply flow.
- Non-edit actions display in chat.

**Agent:** Feature Agent 04

---

## 5. Patch/Diff Review Before Apply

**Goal:** Replace direct file overwrite with reviewable diffs.

**Acceptance criteria:**
- Show unified or side-by-side diff.
- Support accept/reject per file.
- Stretch: accept/reject per hunk.
- Preserve existing apply behavior as fallback.

**Agent:** Feature Agent 05

---

## 6. Chat Citations

**Goal:** Copilot answers should cite files and line ranges from project context.

**Acceptance criteria:**
- Prompt requests citations when using project context.
- UI renders citations as clickable file links.
- Clicking citation opens file at line if possible.
- Avoid fake citations.

**Agent:** Feature Agent 06

---

## 7. Persistent AI Sessions

**Goal:** Save and resume Copilot chats per project/workspace.

**Acceptance criteria:**
- Sessions are keyed by project root.
- User can create, rename, switch, and delete sessions.
- Current chat persists across app restart.
- Limit storage growth.

**Agent:** Feature Agent 07

---

## 8. Prompt Presets

**Goal:** Add reusable prompt buttons/templates.

**Presets:**
- Explain current file
- Find bugs
- Improve performance
- Generate tests
- Review PR/current changes

**Acceptance criteria:**
- Presets are visible in Copilot panel.
- Presets can include active file/project context.
- User can edit before sending.
- Stretch: custom presets saved in settings.

**Agent:** Feature Agent 08

---

## 9. Index-Based Code Search

**Goal:** Improve project context retrieval with a lightweight code index.

**Acceptance criteria:**
- Maintain file chunks/symbol-ish terms per project.
- Incrementally update on file save/open/project refresh.
- Use index for Copilot context retrieval.
- Keep memory and CPU bounded.

**Agent:** Feature Agent 09

---

## 10. Terminal-Aware Copilot

**Goal:** Let Copilot explain/fix recent terminal output.

**Acceptance criteria:**
- Capture bounded terminal history per terminal.
- Add “Explain terminal error” / “Fix last terminal error”.
- Include command, exit code if available, and recent output.
- Never send huge logs without truncation.

**Agent:** Feature Agent 10

---

## 11. Settings Health Dashboard

**Goal:** Add a clear Copilot health panel.

**Checks:**
- API key configured
- base URL reachable
- selected model works
- streaming works
- thinking support detected if enabled

**Acceptance criteria:**
- Health check has individual pass/warn/fail rows.
- Logs are copyable.
- Provides recommended fixes.

**Agent:** Feature Agent 11

---

## 12. Inline Completion Controls

**Goal:** Give users more control over ghost suggestions.

**Controls:**
- enable/disable per language
- debounce/latency settings
- max tokens
- accept word
- accept line

**Acceptance criteria:**
- Settings UI exposes controls.
- Inline provider uses configured debounce/timeout/max tokens.
- Keybindings are documented.
- Defaults remain conservative.

**Agent:** Feature Agent 12
