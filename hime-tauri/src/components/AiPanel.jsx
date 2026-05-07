import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';

const LEGACY_HISTORY_KEY = 'hime.copilot.history.v1';
const SESSION_KEY_PREFIX = 'hime.copilot.sessions.v2:';
const MAX_SESSIONS_PER_PROJECT = 12;
const MAX_MESSAGES_PER_SESSION = 40;
const MAX_MESSAGE_CONTENT_LENGTH = 12000;
const MAX_PROJECT_STORE_BYTES = 400000;

const SYSTEM_PROMPT = `You are Hime Copilot, an IDE assistant embedded inside Hime Native.
Use consistent GitHub-flavored Markdown.
Formatting rules:
- Start with a short H2/H3 title only when it helps.
- Use concise paragraphs and bullet lists.
- Use fenced code blocks with a language or target path label.
- Do not use raw carriage returns.
- Do not wrap normal prose in code blocks.
- If reasoning/thinking is enabled, keep the final answer clean and put only final conclusions in the answer.

You are given real project context by the IDE, including project files, relevant chunks, symbols, imports, and active file content when available. Do not claim that you lack file-system or project access when this context is provided. Prefer evidence from Relevant code/config chunks, symbols, and imports over guessing. If the user asks to list files, answer from the provided Project files list. Be concise, practical, and do not invent files that are not in context. When using project context, cite specific evidence with exact citations in the form [path/to/file.ext:line] or [path/to/file.ext:start-end]. Only cite files and lines that appear in the provided context. If no source in the provided context supports a claim, say so instead of inventing a citation. When suggesting code edits, put complete replacement file contents in fenced code blocks labelled with the target path, for example \`\`\`src/App.jsx. Explain risks before edits.`;

const CASUAL_PROMPT_PATTERN = /^(hi|hey|hello|yo|sup|thanks|thank you|ok|okay|cool|nice|great|good morning|good afternoon|good evening)[.!?\s]*$/i;

function isCasualPrompt(content = '') {
  const normalized = content.trim();
  return normalized.length <= 40 && CASUAL_PROMPT_PATTERN.test(normalized);
}

function normalizeChatContent(content = '') {
  return content
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{4,}/g, '\n\n\n')
    .trim();
}

function getProjectSessionKey(projectRoot = '') {
  const root = projectRoot?.trim() || 'untitled-workspace';
  return `${SESSION_KEY_PREFIX}${encodeURIComponent(root)}`;
}

function createSession(name = 'New chat', messages = []) {
  const now = Date.now();
  return {
    id: `session-${now}-${Math.random().toString(36).slice(2, 8)}`,
    name,
    createdAt: now,
    updatedAt: now,
    messages,
  };
}

function trimMessage(message) {
  return {
    ...message,
    streaming: false,
    content: String(message.content || '').slice(0, MAX_MESSAGE_CONTENT_LENGTH),
    reasoning: message.reasoning ? String(message.reasoning).slice(0, MAX_MESSAGE_CONTENT_LENGTH) : undefined,
  };
}

function pruneSessions(sessions = []) {
  let pruned = sessions
    .map(session => ({
      ...session,
      messages: (session.messages || []).slice(-MAX_MESSAGES_PER_SESSION).map(trimMessage),
      updatedAt: session.updatedAt || session.createdAt || Date.now(),
      createdAt: session.createdAt || Date.now(),
      name: session.name || 'New chat',
    }))
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, MAX_SESSIONS_PER_PROJECT);

  while (JSON.stringify({ sessions: pruned }).length > MAX_PROJECT_STORE_BYTES && pruned.length) {
    const oldest = pruned[pruned.length - 1];
    if ((oldest.messages || []).length > 8) {
      oldest.messages = oldest.messages.slice(Math.ceil(oldest.messages.length / 2));
    } else {
      pruned = pruned.slice(0, -1);
    }
  }
  return pruned;
}

function loadProjectSessions(storageKey) {
  try {
    const stored = JSON.parse(window.localStorage.getItem(storageKey) || 'null');
    if (stored?.sessions?.length) {
      const sessions = pruneSessions(stored.sessions);
      const activeId = sessions.some(session => session.id === stored.activeId) ? stored.activeId : sessions[0].id;
      return { sessions, activeId };
    }
  } catch (error) {
    console.debug('Unable to load Copilot sessions:', error);
  }

  let legacyMessages = [];
  try { legacyMessages = JSON.parse(window.localStorage.getItem(LEGACY_HISTORY_KEY) || '[]'); } catch { legacyMessages = []; }
  const firstSession = createSession('Default chat', legacyMessages.slice(-MAX_MESSAGES_PER_SESSION).map(trimMessage));
  return { sessions: [firstSession], activeId: firstSession.id };
}

function parseCitationToken(token = '') {
  const normalized = token.trim().replace(/^\[/, '').replace(/\]$/, '');
  const match = normalized.match(/^(.+?):(\d+)(?:-(\d+))?$/);
  if (!match) return null;
  const startLine = Number.parseInt(match[2], 10);
  const endLine = match[3] ? Number.parseInt(match[3], 10) : null;
  if (!Number.isInteger(startLine) || startLine < 1) return null;
  if (endLine !== null && (!Number.isInteger(endLine) || endLine < startLine)) return null;
  return { path: match[1], startLine, endLine };
}

function knownCitationPaths(projectContext, activePath) {
  return new Set([
    ...(projectContext?.files || []),
    ...(projectContext?.chunks || []).map(chunk => chunk.path),
    ...(projectContext?.symbols || []).map(symbol => symbol.path),
    ...(projectContext?.imports || []).map(item => item.path),
    activePath,
  ].filter(Boolean));
}

function renderInlineCitations(text = '', keyPrefix = 'text', citationPaths = new Set(), onOpenCitation = null) {
  const citationPattern = /\[([^\]\n]+?:\d+(?:-\d+)?)\]/g;
  const nodes = [];
  let lastIndex = 0;
  for (const match of text.matchAll(citationPattern)) {
    const citation = parseCitationToken(match[1]);
    if (!citation || !citationPaths.has(citation.path)) continue;
    if (match.index > lastIndex) nodes.push(text.slice(lastIndex, match.index));
    nodes.push(
      <button key={`${keyPrefix}-citation-${match.index}`} type="button" className="chat-citation-link" title={`Open ${citation.path} at line ${citation.startLine}`} onClick={() => onOpenCitation?.(citation)}>
        {match[0]}
      </button>
    );
    lastIndex = match.index + match[0].length;
  }
  if (lastIndex < text.length) nodes.push(text.slice(lastIndex));
  return nodes.length ? nodes : text;
}

function renderInlineMarkdown(text = '', keyPrefix = 'text', citationPaths = new Set(), onOpenCitation = null) {
  const citationNodes = renderInlineCitations(text, `${keyPrefix}-citation`, citationPaths, onOpenCitation);
  const nodes = Array.isArray(citationNodes) ? citationNodes : [citationNodes];
  return nodes.flatMap((node, nodeIndex) => {
    if (typeof node !== 'string') return [node];
    const parts = [];
    const pattern = /(\*\*|__)(.+?)\1|`([^`]+)`/g;
    let lastIndex = 0;
    for (const match of node.matchAll(pattern)) {
      if (match.index > lastIndex) parts.push(node.slice(lastIndex, match.index));
      if (match[3] != null) {
        parts.push(<code key={`${keyPrefix}-${nodeIndex}-code-${match.index}`}>{match[3]}</code>);
      } else {
        parts.push(<strong key={`${keyPrefix}-${nodeIndex}-strong-${match.index}`}>{match[2]}</strong>);
      }
      lastIndex = match.index + match[0].length;
    }
    if (lastIndex < node.length) parts.push(node.slice(lastIndex));
    return parts.length ? parts : [node];
  });
}

function renderMarkdownText(text = '', keyPrefix = 'text', citationPaths = new Set(), onOpenCitation = null) {
  const blocks = normalizeChatContent(text).split(/\n{2,}/).filter(Boolean);
  return blocks.map((block, index) => {
    if (/^#{1,6}\s+/.test(block)) {
      const title = block.replace(/^#{1,6}\s+/, '');
      return <h4 key={`${keyPrefix}-${index}`}>{renderInlineMarkdown(title, `${keyPrefix}-${index}`, citationPaths, onOpenCitation)}</h4>;
    }
    if (/^[-*]\s+/m.test(block)) {
      return <ul key={`${keyPrefix}-${index}`}>{block.split('\n').filter(Boolean).map((line, itemIndex) => <li key={itemIndex}>{renderInlineMarkdown(line.replace(/^[-*]\s+/, ''), `${keyPrefix}-${index}-${itemIndex}`, citationPaths, onOpenCitation)}</li>)}</ul>;
    }
    if (/^\d+\.\s+/m.test(block)) {
      return <ol key={`${keyPrefix}-${index}`}>{block.split('\n').filter(Boolean).map((line, itemIndex) => <li key={itemIndex}>{renderInlineMarkdown(line.replace(/^\d+\.\s+/, ''), `${keyPrefix}-${index}-${itemIndex}`, citationPaths, onOpenCitation)}</li>)}</ol>;
    }
    return <p key={`${keyPrefix}-${index}`}>{renderInlineMarkdown(block, `${keyPrefix}-${index}`, citationPaths, onOpenCitation)}</p>;
  });
}

function extractGeneratedEdits(content = '') {
  const edits = [];
  const fencePattern = /```([^`\n]+)\n([\s\S]*?)```/g;
  for (const match of content.matchAll(fencePattern)) {
    const rawInfo = match[1].trim();
    const body = match[2].replace(/\n$/, '');
    const pathCandidate = rawInfo.split(/\s+/).find(part => /[/.\\]/.test(part) && !part.startsWith('{'));
    if (!pathCandidate || !body.trim()) continue;
    edits.push({ path: pathCandidate.replace(/^file=/, '').replace(/^path=/, ''), content: body });
  }
  return edits;
}

function compactDiff(oldText = '', newText = '') {
  if (oldText === newText) return 'No changes.';
  const oldLines = oldText.split('\n');
  const newLines = newText.split('\n');
  let start = 0;
  while (start < oldLines.length && start < newLines.length && oldLines[start] === newLines[start]) start += 1;
  let oldEnd = oldLines.length - 1;
  let newEnd = newLines.length - 1;
  while (oldEnd >= start && newEnd >= start && oldLines[oldEnd] === newLines[newEnd]) {
    oldEnd -= 1;
    newEnd -= 1;
  }
  const removed = oldLines.slice(start, oldEnd + 1).map(line => `- ${line}`);
  const added = newLines.slice(start, newEnd + 1).map(line => `+ ${line}`);
  return [`@@ line ${start + 1} @@`, ...removed.slice(0, 80), ...added.slice(0, 80)].join('\n');
}

function buildUnifiedDiff(path = 'generated-file', oldText = '', newText = '') {
  if (oldText === newText) {
    return [{ type: 'meta', text: 'No changes.' }];
  }

  const oldLines = oldText.split('\n');
  const newLines = newText.split('\n');
  let start = 0;
  while (start < oldLines.length && start < newLines.length && oldLines[start] === newLines[start]) start += 1;

  let oldEnd = oldLines.length - 1;
  let newEnd = newLines.length - 1;
  while (oldEnd >= start && newEnd >= start && oldLines[oldEnd] === newLines[newEnd]) {
    oldEnd -= 1;
    newEnd -= 1;
  }

  const contextBeforeStart = Math.max(0, start - 4);
  const contextAfterOldEnd = Math.min(oldLines.length - 1, oldEnd + 4);
  const header = `@@ -${start + 1},${Math.max(0, oldEnd - start + 1)} +${start + 1},${Math.max(0, newEnd - start + 1)} @@`;
  const rows = [
    { type: 'meta', text: `--- ${path}` },
    { type: 'meta', text: `+++ ${path}` },
    { type: 'hunk', text: header },
  ];

  oldLines.slice(contextBeforeStart, start).forEach(line => rows.push({ type: 'context', text: `  ${line}` }));
  oldLines.slice(start, oldEnd + 1).forEach(line => rows.push({ type: 'remove', text: `- ${line}` }));
  newLines.slice(start, newEnd + 1).forEach(line => rows.push({ type: 'add', text: `+ ${line}` }));
  oldLines.slice(oldEnd + 1, contextAfterOldEnd + 1).forEach(line => rows.push({ type: 'context', text: `  ${line}` }));

  return rows.slice(0, 260);
}

function renderChatContent(content = '', citationPaths = new Set(), onOpenCitation = null) {
  const parts = [];
  const normalized = normalizeChatContent(content);
  const fencePattern = /```([^`\n]*)\n([\s\S]*?)```/g;
  let lastIndex = 0;
  for (const match of normalized.matchAll(fencePattern)) {
    if (match.index > lastIndex) {
      parts.push({ type: 'text', value: normalized.slice(lastIndex, match.index) });
    }
    parts.push({ type: 'code', language: match[1].trim(), value: match[2].replace(/\n$/, '') });
    lastIndex = match.index + match[0].length;
  }
  if (lastIndex < normalized.length) parts.push({ type: 'text', value: normalized.slice(lastIndex) });

  return parts.map((part, index) => {
    if (part.type === 'code') {
      return (
        <div key={index} className="chat-code-block">
          {part.language && <div className="chat-code-label">{part.language}</div>}
          <pre><code>{part.value}</code></pre>
        </div>
      );
    }
    return <div key={index} className="chat-markdown-text">{renderMarkdownText(part.value, `part-${index}`, citationPaths, onOpenCitation)}</div>;
  });
}

function AiPanel({ activePath, activeFileContent, projectRoot, settings, hasNimCredentials, onOpenSettings, onOpenCitation, commandRequest, onCommandRequestHandled, terminalContext, promptOverride }) {
  const [prompt, setPrompt] = useState('Explain the current file and suggest one improvement.');
  const sessionStorageKey = useMemo(() => getProjectSessionKey(projectRoot), [projectRoot]);
  const initialSessionStore = useMemo(() => loadProjectSessions(sessionStorageKey), [sessionStorageKey]);
  const [sessions, setSessions] = useState(initialSessionStore.sessions);
  const [activeSessionId, setActiveSessionId] = useState(initialSessionStore.activeId);
  const [isLoading, setIsLoading] = useState(false);
  const [status, setStatus] = useState('Ready');
  const [projectContext, setProjectContext] = useState(null);
  const [pendingEdits, setPendingEdits] = useState([]);
  const streamUnlistenersRef = useRef([]);
  const promptInputRef = useRef(null);
  const activeSession = sessions.find(session => session.id === activeSessionId) || sessions[0];
  const messages = activeSession?.messages || [];
  const citationPaths = useMemo(() => knownCitationPaths(projectContext, activePath), [projectContext, activePath]);

  const updateActiveSessionMessages = useCallback((updater) => {
    setSessions(prev => pruneSessions(prev.map(session => {
      if (session.id !== activeSessionId) return session;
      const nextMessages = typeof updater === 'function' ? updater(session.messages || []) : updater;
      return { ...session, messages: nextMessages, updatedAt: Date.now() };
    })));
  }, [activeSessionId]);

  useEffect(() => {
    const loaded = loadProjectSessions(sessionStorageKey);
    setSessions(loaded.sessions);
    setActiveSessionId(loaded.activeId);
    setPendingEdits([]);
  }, [sessionStorageKey]);

  useEffect(() => {
    const pruned = pruneSessions(sessions);
    window.localStorage.setItem(sessionStorageKey, JSON.stringify({ activeId: activeSessionId, sessions: pruned }));
  }, [activeSessionId, sessionStorageKey, sessions]);

  useEffect(() => () => {
    streamUnlistenersRef.current.forEach(unlisten => unlisten?.());
  }, []);

  useEffect(() => {
    const handleExternalMessage = (event) => {
      const { user, assistant } = event.detail || {};
      if (!user && !assistant) return;
      const createdAt = Date.now();
      updateActiveSessionMessages(prev => [
        ...prev,
        ...(user ? [{ role: 'user', content: user, createdAt }] : []),
        ...(assistant ? [{ role: 'assistant', content: assistant, createdAt: createdAt + 1 }] : []),
      ]);
    };
    window.addEventListener('hime-copilot-message', handleExternalMessage);
    return () => window.removeEventListener('hime-copilot-message', handleExternalMessage);
  }, [updateActiveSessionMessages]);

  useEffect(() => {
    if (!commandRequest?.prompt) return;
    sendPrompt(commandRequest.prompt);
    onCommandRequestHandled?.(commandRequest.id);
  }, [commandRequest]);

  useEffect(() => {
    if (!promptOverride?.prompt) return;
    setPrompt(promptOverride.prompt);
    setStatus('Loaded active terminal context. Review, then send to Hime Copilot.');
    window.requestAnimationFrame(() => promptInputRef.current?.focus());
  }, [promptOverride]);

  const canUseNim = Boolean(hasNimCredentials);
  const contextSummary = useMemo(() => {
    if (!activePath) return 'No active file selected.';
    const length = activeFileContent?.length || 0;
    return `${activePath} · ${length.toLocaleString()} characters`;
  }, [activePath, activeFileContent]);

  const loadProjectContext = async (query = '') => {
    if (!window.__TAURI_INTERNALS__) return null;
    const context = await invoke('ai_project_context', { maxFiles: 250, query });
    setProjectContext(context);
    return context;
  };

  const appendToolMessage = (content) => {
    updateActiveSessionMessages(prev => [...prev, { role: 'tool', content, createdAt: Date.now() }]);
  };

  const prepareGeneratedEdits = async (edits) => {
    const prepared = await Promise.all(edits.map(async (edit, index) => {
      let originalContent = '';
      let readError = '';
      try {
        originalContent = await invoke('open_file', { path: edit.path });
      } catch (error) {
        if (activePath === edit.path) {
          originalContent = activeFileContent || '';
          readError = `Using active editor content because file read failed: ${error}`;
        } else {
          readError = `Could not read existing file. Applying will use the legacy save fallback and may create/overwrite this path: ${error}`;
        }
      }
      return {
        ...edit,
        id: `${edit.path}-${Date.now()}-${index}`,
        originalContent,
        diffRows: buildUnifiedDiff(edit.path, originalContent, edit.content),
        readError,
      };
    }));
    setPendingEdits(prepared);
  };

  const formatProjectRetrieval = (context) => {
    if (!context?.files?.length) return '\n\nProject context: unavailable.';
    const files = context.files.map(file => `- ${file}`).join('\n');
    const symbols = (context.symbols || []).slice(0, 120)
      .map(symbol => `- ${symbol.path}:${symbol.line} ${symbol.kind} ${symbol.name}`)
      .join('\n');
    const imports = (context.imports || []).slice(0, 80)
      .map(item => `- ${item.path}:${item.line} ${item.text}`)
      .join('\n');
    const chunks = (context.chunks || []).slice(0, 12)
      .map(chunk => `### ${chunk.path}:${chunk.start_line}-${chunk.end_line} (score ${chunk.score})\n${chunk.text}`)
      .join('\n\n');

    return [
      `\n\nProject root: ${context.root}`,
      `Citation rules: Cite only the paths and line numbers shown below. Use [path:line] or [path:start-end]. Do not cite files or lines that are absent from this context.`,
      `Project files${context.truncated ? ' (truncated)' : ''}:\n${files}`,
      symbols ? `Relevant symbols:\n${symbols}` : 'Relevant symbols: none found.',
      imports ? `Imports and dependencies:\n${imports}` : 'Imports and dependencies: none found.',
      chunks ? `Relevant code/config chunks:\n${chunks}` : 'Relevant code/config chunks: none found.',
    ].join('\n\n');
  };

  const streamNimResponse = async (request) => {
    const requestId = `nim-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    const messageId = `assistant-${requestId}`;
    let accumulated = '';
    let reasoning = '';
    streamUnlistenersRef.current.forEach(unlisten => unlisten?.());
    streamUnlistenersRef.current = [];
    updateActiveSessionMessages(prev => [...prev, { id: messageId, role: 'assistant', content: '', streaming: true, createdAt: Date.now() }]);

    const cleanup = () => {
      streamUnlistenersRef.current.forEach(unlisten => unlisten?.());
      streamUnlistenersRef.current = [];
    };

    const unlistenDelta = await listen('nim-chat-delta', (event) => {
      if (event.payload?.request_id !== requestId) return;
      accumulated += event.payload.delta || '';
      updateActiveSessionMessages(prev => prev.map(message => message.id === messageId ? { ...message, content: accumulated, reasoning } : message));
    });
    const unlistenThinking = await listen('nim-chat-reasoning-delta', (event) => {
      if (event.payload?.request_id !== requestId) return;
      reasoning += event.payload.delta || '';
      updateActiveSessionMessages(prev => prev.map(message => message.id === messageId ? { ...message, reasoning } : message));
    });
    const unlistenComplete = await listen('nim-chat-complete', (event) => {
      if (event.payload?.request_id !== requestId) return;
      updateActiveSessionMessages(prev => prev.map(message => message.id === messageId ? { ...message, streaming: false, content: accumulated || message.content, reasoning } : message));
      const edits = extractGeneratedEdits(accumulated);
      if (edits.length) prepareGeneratedEdits(edits);
      setStatus('Ready');
      cleanup();
    });
    streamUnlistenersRef.current = [unlistenDelta, unlistenThinking, unlistenComplete];

    await invoke('nim_chat_completion_stream', { requestId, request });
  };

  const buildMessages = async (userContent) => {
    const casual = isCasualPrompt(userContent);
    const context = casual ? null : await loadProjectContext(`${userContent}\n${activePath || ''}`);
    const projectRetrieval = casual ? '' : formatProjectRetrieval(context);
    const fileContext = !casual && activePath
      ? `\n\nActive file: ${activePath}\nActive file content:\n${(activeFileContent || '').slice(0, 12000)}`
      : '';
    const conversation = messages
      .filter(message => ['user', 'assistant'].includes(message.role) && message.content?.trim())
      .slice(-10)
      .map(({ role, content }) => ({ role, content: content.slice(0, 6000) }));
    return [
      { role: 'system', content: casual ? `${SYSTEM_PROMPT}\n\nThe user sent a casual greeting or acknowledgement. Reply briefly and warmly. Do not analyze the project, list files, cite code, or mention project context unless the user explicitly asks.` : SYSTEM_PROMPT },
      ...conversation,
      { role: 'user', content: `${userContent}${projectRetrieval}${fileContext}` },
    ];
  };

  const sendPrompt = async (overridePrompt = null) => {
    const content = (overridePrompt ?? prompt).trim();
    if (!content || isLoading) return;
    if (!window.__TAURI_INTERNALS__) {
      appendToolMessage('AI Copilot requires the Tauri app runtime.');
      return;
    }
    if (!canUseNim) {
      setStatus('Add your NVIDIA API key in Settings > AI Copilot.');
      return;
    }

    updateActiveSessionMessages(prev => [...prev, { role: 'user', content, createdAt: Date.now() }]);
    setPrompt('');
    setIsLoading(true);
    setPendingEdits([]);
    setStatus(isCasualPrompt(content) ? 'Replying...' : 'Collecting project context...');

    try {
      const nimMessages = await buildMessages(content);
      setStatus('Thinking with NVIDIA NIM...');
      await streamNimResponse({
        model: settings.nim_model,
        temperature: settings.nim_temperature,
        max_output_length: settings.nim_max_output_length,
        thinking_enabled: Boolean(settings.nim_thinking_enabled),
        messages: nimMessages,
      });
      setStatus('Streaming response...');
    } catch (error) {
      setStatus(String(error));
      updateActiveSessionMessages(prev => [...prev, { role: 'assistant', content: `Error: ${error}`, createdAt: Date.now() }]);
    } finally {
      setIsLoading(false);
    }
  };

  const applyEdit = async (edit) => {
    try {
      await invoke('save_file', { path: edit.path, content: edit.content });
      appendToolMessage(`Accepted and applied generated edit to ${edit.path}.`);
      setPendingEdits(prev => prev.filter(item => item.id !== edit.id));
    } catch (error) {
      appendToolMessage(`Apply failed for ${edit.path}: ${error}`);
    }
  };

  const rejectEdit = (edit) => {
    setPendingEdits(prev => prev.filter(item => item.id !== edit.id));
    appendToolMessage(`Rejected generated edit for ${edit.path}.`);
  };

  return (
    <div className="ai-panel chat-panel">
      <div className="chat-header">
        <div>
          <h3>Hime Copilot</h3>
          <p>{contextSummary}</p>
          <div className="chat-model-pill" title={settings.nim_model || 'No model selected'}>
            <span>Model</span>
            <strong>{settings.nim_model || 'Not selected'}</strong>
          </div>
        </div>
        <button onClick={onOpenSettings}>⚙</button>
      </div>
      {projectContext?.files?.length > 0 && (
        <p className="chat-context-pill">Context: {projectContext.files.length} file(s), {projectContext.chunks?.length || 0} chunk(s), {projectContext.symbols?.length || 0} symbol(s){projectContext.truncated ? ' · truncated' : ''}</p>
      )}
      {!canUseNim && (
        <div className="empty-state compact">Add your NVIDIA API key in Settings &gt; AI Copilot to enable chat.</div>
      )}
      <div className="ai-chat-log">
        {messages.length === 0 ? (
          <div className="empty-state compact">Ask about the current file, selected code, or project architecture.</div>
        ) : messages.map((message, index) => (
          <div key={message.id || `${message.role}-${index}`} className={`ai-message ${message.role}`}>
            <strong className="chat-message-author">{message.role === 'user' ? 'You' : message.role === 'tool' ? 'Tool' : 'Hime Copilot'}{message.streaming ? ' typing…' : ''}</strong>
            {message.reasoning && (
              <details className="chat-reasoning">
                <summary>Thinking</summary>
                <pre>{normalizeChatContent(message.reasoning)}</pre>
              </details>
            )}
            <div className="chat-message-content">{renderChatContent(message.content, citationPaths, onOpenCitation)}</div>
          </div>
        ))}
      </div>
      {pendingEdits.length > 0 && (
        <div className="ai-diff-preview">
          <strong>Review generated edits</strong>
          <p>Review each unified diff before writing to disk. Accept applies that file; reject leaves it unchanged.</p>
          {pendingEdits.map((edit, index) => (
            <div key={edit.id || `${edit.path}-${index}`} className="ai-edit-card">
              <div className="panel-title-row">
                <span>{edit.path}</span>
                <div className="ai-edit-actions">
                  <button onClick={() => applyEdit(edit)}>Accept file</button>
                  <button className="secondary" onClick={() => rejectEdit(edit)}>Reject file</button>
                </div>
              </div>
              {edit.readError && <div className="chat-context-pill warning">{edit.readError}</div>}
              <pre className="ai-unified-diff" aria-label={`Diff preview for ${edit.path}`}>
                {(edit.diffRows || [{ type: 'context', text: compactDiff(activePath === edit.path ? activeFileContent : '', edit.content) }]).map((row, rowIndex) => (
                  <span key={rowIndex} className={`diff-line ${row.type}`}>{row.text}</span>
                ))}
              </pre>
            </div>
          ))}
        </div>
      )}
      <div className="chat-composer">
        <textarea
          ref={promptInputRef}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return;
            if (e.ctrlKey || e.metaKey) return;
            e.preventDefault();
            sendPrompt();
          }}
          aria-label="Ask Hime Copilot"
          rows={3}
          disabled={isLoading}
        />
        <button className="primary-panel-button" onClick={() => sendPrompt()} disabled={isLoading || !prompt.trim()}>
          {isLoading ? '...' : 'Send'}
        </button>
      </div>
      <p className="chat-status">{status}</p>
    </div>
  );
}

export default AiPanel;
