# Hime Copilot Plan with NVIDIA NIM

## Goal

Build an embedded Copilot-like assistant inside Hime Native using NVIDIA NIM APIs. The first version should support inline code suggestions, chat about the current project, explain/fix selected code, and guarded code edits.

## Online research summary

- NVIDIA NIM for LLMs exposes OpenAI-compatible APIs, including `/v1/models`, `/v1/chat/completions`, and `/v1/completions`.
- Hosted NVIDIA API Catalog endpoints commonly use an OpenAI-compatible base URL such as `https://integrate.api.nvidia.com/v1`.
- NIM supports streaming chat completions, which is important for responsive IDE UX.
- Because NIM is OpenAI-compatible, the client architecture can stay provider-neutral.
- Monaco supports Copilot-style ghost text through inline completions providers and regular IntelliSense through completion item providers.
- Existing Monaco Copilot-style projects show the core pattern: gather context, debounce requests, stream/generate suggestion, display inline text, accept with Tab.

## Product scope

### Phase 1: AI foundation

1. Add AI settings
   - NVIDIA API base URL
   - API key stored securely, not in localStorage
   - default model
   - max output length
   - temperature
   - enable/disable inline suggestions
   - request debounce in ms

2. Add backend proxy commands in Tauri
   - `nim_list_models`
   - `nim_chat_completion`
   - `nim_stream_chat_completion`
   - `nim_health_check`

3. Keep the API key out of the frontend
   - Store key through OS keyring if possible.
   - If keyring is not available yet, store in app config with clear warning and plan to migrate.
   - Frontend calls Rust commands, Rust calls NIM.

4. Create provider abstraction
   - `AiProvider` interface
   - `NvidiaNimProvider` implementation
   - later support local Ollama, OpenAI-compatible endpoints, etc.

### Phase 2: Inline code suggestions

1. Register Monaco inline completions provider per supported language.
2. Trigger suggestions on:
   - typing pause
   - line end
   - manual shortcut, for example `Alt+\\`
3. Prompt context should include:
   - language id
   - active file path
   - prefix around cursor
   - suffix after cursor
   - selected code if any
   - nearby imports/functions
   - short project metadata
4. Return only completion text, no markdown.
5. Cancel stale requests when the cursor moves or user keeps typing.
6. Cache recent prompt hash to avoid repeated requests.
7. Accept ghost text with Tab.

### Phase 3: AI chat panel

1. Add `AI` activity bar panel.
2. Chat modes:
   - Ask about current file
   - Ask about selection
   - Ask about project
   - Explain error/problem
3. Attach context chips:
   - active file
   - selected text
   - terminal output
   - problem diagnostic
   - git diff
4. Stream assistant response into the panel.
5. Add copy/apply buttons for code blocks.

### Phase 4: Code actions

Add commands to the command palette and editor context menu:

- Explain selection
- Fix selection
- Refactor selection
- Generate tests
- Add comments/docstring
- Review current file
- Review git diff

For edits, never directly overwrite without showing a diff first.

### Phase 5: Project-aware retrieval

1. Build file index in Rust or JS:
   - file path
   - language
   - symbols/outline when available
   - chunks of text
2. Add embedding support later if NIM embedding model is available.
3. Initial MVP can use lexical search:
   - active file
   - same directory files
   - imports
   - project search hits
4. Keep context budget small and deterministic.

### Phase 6: Safety and Vibe Inspector integration

1. Every AI-generated patch should be reviewed by Vibe Inspector.
2. Add an `Inspect AI Patch` button after generated edits.
3. Run checks after applying generated code:
   - `npm run check`
   - `cd src-tauri && cargo check`
   - `npm run vibe-inspector`
4. Block auto-apply for high-risk findings unless user confirms.

## Architecture

```mermaid
flowchart LR
  Monaco[Monaco Editor] --> AiHooks[Inline + Command Providers]
  Chat[AI Panel] --> AiClient[Frontend AI Client]
  AiHooks --> AiClient
  AiClient --> Tauri[Tauri Commands]
  Tauri --> Provider[NvidiaNimProvider]
  Provider --> NIM[NVIDIA NIM API]
  Tauri --> KeyStore[Secure Key Storage]
  Tauri --> ProjectCtx[Project Context Builder]
  ProjectCtx --> Files[Sandboxed Project Files]
  AiClient --> Diff[Diff Preview / Apply]
  Diff --> Inspector[Vibe Inspector]
```

## Suggested API contract

### Chat request

```ts
type AiChatMessage = {
  role: 'system' | 'user' | 'assistant';
  content: string;
};

type AiChatRequest = {
  model: string;
  messages: AiChatMessage[];
  temperature?: number;
  maxOutputLength?: number;
  stream?: boolean;
};
```

### Inline completion request

```ts
type InlineCompletionRequest = {
  model: string;
  languageId: string;
  filePath: string;
  prefix: string;
  suffix: string;
  selectedText?: string;
  projectHints?: string[];
};
```

### Suggested NIM request shape

```json
{
  "model": "your-nim-model",
  "messages": [
    { "role": "system", "content": "You are an IDE code completion engine. Return only code." },
    { "role": "user", "content": "...context..." }
  ],
  "temperature": 0.2,
  "max_output_length": 128,
  "stream": true
}
```

## Prompting rules

### Inline completion system prompt

```text
You are Hime Copilot, an inline code completion engine.
Return only the code that should be inserted at the cursor.
Do not include markdown fences.
Do not repeat existing prefix text.
Keep the completion minimal and syntactically valid.
If unsure, return an empty string.
```

### Chat system prompt

```text
You are Hime Copilot, an IDE assistant.
Be concise. Use the provided project context only when relevant.
When proposing edits, explain the risk and include a small patch-style suggestion.
Do not invent files or APIs.
```

## Implementation milestones

### Milestone 1: Provider and settings

- Add AI settings UI.
- Add Rust config/key handling.
- Add `nim_health_check` and `nim_list_models`.
- Validate against NVIDIA endpoint.

Success criteria:
- User can enter API key and base URL.
- Hime can list models or report a useful error.

### Milestone 2: Chat panel

- Add AI panel in activity bar.
- Stream responses from NIM.
- Support active-file and selection context.

Success criteria:
- Ask “explain this file” and get streaming answer.
- API key never appears in frontend logs.

### Milestone 3: Inline suggestions

- Register Monaco inline completion provider.
- Debounce and cancel requests.
- Add enable/disable setting.

Success criteria:
- Ghost text appears after typing pause.
- Tab accepts suggestion.
- Cursor movement cancels stale result.

### Milestone 4: AI code actions

- Explain/fix/refactor/generate tests commands.
- Show diff before applying.
- Run Vibe Inspector after apply.

Success criteria:
- AI can propose a patch.
- User can inspect/apply/reject.
- Post-apply validation is easy to run.

### Milestone 5: Project-aware context

- Add context builder for imports, nearby files, diagnostics, git diff.
- Add context size budget controls.

Success criteria:
- Chat answers can cite relevant local files.
- Inline suggestions improve with nearby context.

## Risks and mitigations

| Risk | Mitigation |
|---|---|
| API key leakage | Keep calls in Rust backend, redact logs, use keyring |
| Slow suggestions | Debounce, cancel stale requests, small output limit, cache prompt hash |
| Bad generated code | Diff preview, Vibe Inspector, tests before accepting |
| Hallucinated APIs | Prompt with actual imports/types, ask model to return empty if unsure |
| Cost/usage overrun | Context budget, per-feature output limits, user-visible usage estimate |
| Privacy | Clear warning before sending project code to remote NIM endpoint |
| UI disruption | Inline suggestions opt-in and easy toggle |

## Recommended first build order

1. Backend NIM provider + health check.
2. AI settings UI.
3. AI chat panel with streaming.
4. Selection explain/fix commands.
5. Inline ghost-text completion.
6. Diff apply + Vibe Inspector gate.
7. Project retrieval/context builder.
