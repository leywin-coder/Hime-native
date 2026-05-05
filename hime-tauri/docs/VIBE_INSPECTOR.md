# Vibe Inspector Agent

Vibe Inspector is a post-code agent for reviewing AI-written code before it is accepted.

## Mission

After each AI-generated code change, Vibe Inspector analyzes the project for faults that commonly appear in AI-written code and proposes concrete fixes.

## Internet-fed risk sources

The inspector refreshes public guidance at runtime when network access is available:

- OWASP Top 10: application security risk categories
- OWASP Top 10 for LLM Applications: AI-specific integration risks
- GitHub Secure Coding guidance: practical secure development checks
- npm advisory data via `npm audit --json` when dependencies exist

If the network is unavailable, it falls back to built-in heuristics and still produces a report.

## Review checklist

Vibe Inspector looks for:

1. Silent failures
   - `catch` blocks that only log or ignore errors
   - rejected promises without user-visible recovery
2. Unsafe dynamic behavior
   - `eval`, `Function`, unsafe shell execution, untrusted HTML injection
3. Security regressions
   - path traversal, unsandboxed file operations, weak command execution boundaries
   - leaked secrets, tokens, credentials, or private keys
4. AI-code smells
   - duplicated logic, broad fixes, placeholder TODOs, mock code left in production
   - overconfident fallbacks that hide real errors
5. Validation gaps
   - changed code without tests or documented manual validation
   - new user flows without failure state handling
6. Dependency and supply-chain risk
   - vulnerable npm packages
   - newly added dependencies without clear necessity

## Report format

Each report includes:

- Risk summary
- Internet reference status
- Findings ranked by severity
- Evidence with file and line hints when possible
- Proposed fixes
- Validation commands to run after fixes

## Usage

```bash
npm run vibe-inspector
```

Optional:

```bash
node scripts/vibe-inspector.mjs --base HEAD~1 --output reports/vibe-inspector.md
```
