import { useEffect, useMemo, useRef, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';

const HISTORY_KEY = 'hime.copilot.history.v1';
const MAX_HISTORY_MESSAGES = 24;

const SYSTEM_PROMPT = 'You are Hime Copilot, an IDE assistant embedded inside Hime Native. You are given real project context by the IDE, including project files, relevant chunks, symbols, imports, and active file content when available. Do not claim that you lack file-system or project access when this context is provided. Prefer evidence from Relevant code/config chunks, symbols, and imports over guessing. If the user asks to list files, answer from the provided Project files list. Be concise, practical, and do not invent files that are not in context. When suggesting code edits, put complete replacement file contents in fenced code blocks labelled with the target path, for example ```src/App.jsx. Explain risks before edits.';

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

function AiPanel({ activePath, activeFileContent, settings, hasNimCredentials, onOpenSettings }) {
  const [prompt, setPrompt] = useState('Explain the current file and suggest one improvement.');
  const [messages, setMessages] = useState(() => {
    try { return JSON.parse(window.localStorage.getItem(HISTORY_KEY) || '[]'); } catch { return []; }
  });
  const [isLoading, setIsLoading] = useState(false);
  const [status, setStatus] = useState('Ready');
  const [projectContext, setProjectContext] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [pendingEdits, setPendingEdits] = useState([]);
  const streamUnlistenersRef = useRef([]);

  useEffect(() => {
    window.localStorage.setItem(HISTORY_KEY, JSON.stringify(messages.slice(-MAX_HISTORY_MESSAGES)));
  }, [messages]);

  useEffect(() => () => {
    streamUnlistenersRef.current.forEach(unlisten => unlisten?.());
  }, []);

  const canUseNim = Boolean(hasNimCredentials);
  const contextSummary = useMemo(() => {
    if (!activePath) return 'No active file selected.';
    const length = activeFileContent?.length || 0;
    return `${activePath} · ${length.toLocaleString()} characters`;
  }, [activePath, activeFileContent]);

  const loadProjectContext = async () => {
    if (!window.__TAURI_INTERNALS__) return null;
    const context = await invoke('ai_project_context', { maxFiles: 250 });
    setProjectContext(context);
    return context;
  };

  const appendToolMessage = (content) => {
    setMessages(prev => [...prev, { role: 'tool', content, createdAt: Date.now() }]);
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
    streamUnlistenersRef.current.forEach(unlisten => unlisten?.());
    streamUnlistenersRef.current = [];
    setMessages(prev => [...prev, { id: messageId, role: 'assistant', content: '', streaming: true, createdAt: Date.now() }]);

    const cleanup = () => {
      streamUnlistenersRef.current.forEach(unlisten => unlisten?.());
      streamUnlistenersRef.current = [];
    };

    const unlistenDelta = await listen('nim-chat-delta', (event) => {
      if (event.payload?.request_id !== requestId) return;
      accumulated += event.payload.delta || '';
      setMessages(prev => prev.map(message => message.id === messageId ? { ...message, content: accumulated } : message));
    });
    const unlistenComplete = await listen('nim-chat-complete', (event) => {
      if (event.payload?.request_id !== requestId) return;
      setMessages(prev => prev.map(message => message.id === messageId ? { ...message, streaming: false, content: accumulated || message.content } : message));
      const edits = extractGeneratedEdits(accumulated);
      if (edits.length) setPendingEdits(edits);
      setStatus('Ready');
      cleanup();
    });
    streamUnlistenersRef.current = [unlistenDelta, unlistenComplete];

    await invoke('nim_chat_completion_stream', { requestId, request });
  };

  const buildMessages = async (userContent) => {
    const context = await loadProjectContext();
    const projectRetrieval = formatProjectRetrieval(context);
    const fileContext = activePath
      ? `\n\nActive file: ${activePath}\nActive file content:\n${(activeFileContent || '').slice(0, 12000)}`
      : '';
    const conversation = messages
      .filter(message => ['user', 'assistant'].includes(message.role) && message.content?.trim())
      .slice(-10)
      .map(({ role, content }) => ({ role, content: content.slice(0, 6000) }));
    return [
      { role: 'system', content: SYSTEM_PROMPT },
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

    setMessages(prev => [...prev, { role: 'user', content, createdAt: Date.now() }]);
    setPrompt('');
    setIsLoading(true);
    setPendingEdits([]);
    setStatus('Collecting project context...');

    try {
      const nimMessages = await buildMessages(content);
      setStatus('Thinking with NVIDIA NIM...');
      await streamNimResponse({
        model: settings.nim_model,
        temperature: settings.nim_temperature,
        max_output_length: settings.nim_max_output_length,
        messages: nimMessages,
      });
      setStatus('Streaming response...');
    } catch (error) {
      setStatus(String(error));
      setMessages(prev => [...prev, { role: 'assistant', content: `Error: ${error}`, createdAt: Date.now() }]);
    } finally {
      setIsLoading(false);
    }
  };

  const testConnection = async () => {
    if (!window.__TAURI_INTERNALS__) return;
    setIsLoading(true);
    setStatus('Checking NVIDIA NIM connection...');
    try {
      const models = await invoke('nim_health_check');
      setStatus(`Connected. ${models.length} model(s) available.`);
    } catch (error) {
      setStatus(String(error));
    } finally {
      setIsLoading(false);
    }
  };

  const readActiveFile = async () => {
    if (!activePath) return appendToolMessage('No active file selected.');
    try {
      const content = await invoke('open_file', { path: activePath });
      appendToolMessage(`Read ${activePath}\n\n${content.slice(0, 5000)}`);
    } catch (error) {
      appendToolMessage(`Read failed: ${error}`);
    }
  };

  const searchProject = async () => {
    if (searchQuery.trim().length < 2) return;
    try {
      const results = await invoke('search_project', { query: searchQuery.trim() });
      appendToolMessage(`Search: ${searchQuery}\n${results.slice(0, 20).map(r => `${r.path}:${r.line}:${r.column}: ${r.preview}`).join('\n') || 'No matches.'}`);
    } catch (error) {
      appendToolMessage(`Search failed: ${error}`);
    }
  };

  const runChecks = async () => {
    setStatus('Running npm run check...');
    try {
      const output = await invoke('run_task', { command: 'npm run check' });
      appendToolMessage(`npm run check exited ${output.code ?? 0}\n\n${output.stdout}${output.stderr}`.slice(0, 8000));
      setStatus('Check complete.');
    } catch (error) {
      appendToolMessage(`Check failed: ${error}`);
      setStatus(String(error));
    }
  };

  const applyEdit = async (edit) => {
    try {
      await invoke('save_file', { path: edit.path, content: edit.content });
      appendToolMessage(`Applied generated edit to ${edit.path}.`);
      setPendingEdits(prev => prev.filter(item => item !== edit));
    } catch (error) {
      appendToolMessage(`Apply failed for ${edit.path}: ${error}`);
    }
  };

  return (
    <div className="ai-panel side-panel-content">
      <div className="panel-title-row">
        <h3>Hime Copilot</h3>
        <button onClick={onOpenSettings}>Settings</button>
      </div>
      <p className="settings-hint">NVIDIA NIM powered assistant. Context: {contextSummary}</p>
      {projectContext?.files?.length > 0 && (
        <p className="settings-hint">Project context loaded: {projectContext.files.length} file(s), {projectContext.chunks?.length || 0} chunk(s), {projectContext.symbols?.length || 0} symbol(s), {projectContext.imports?.length || 0} import(s){projectContext.truncated ? ' (truncated)' : ''}.</p>
      )}
      <div className="ai-actions wrap">
        <button onClick={testConnection} disabled={isLoading || !canUseNim}>Test NIM</button>
        <button onClick={readActiveFile}>Read file</button>
        <button onClick={() => sendPrompt(activePath ? `Explain ${activePath} and identify risky code.` : 'Explain the current project structure.') } disabled={isLoading}>Explain</button>
        <button onClick={runChecks} disabled={isLoading}>Run checks</button>
        <button onClick={() => { setMessages([]); setPendingEdits([]); }} disabled={isLoading || messages.length === 0}>Clear</button>
      </div>
      <div className="ai-tool-row">
        <input value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && searchProject()} aria-label="Search project" />
        <button onClick={searchProject}>Search</button>
      </div>
      {!canUseNim && (
        <div className="empty-state compact">Add your NVIDIA API key in Settings &gt; AI Copilot to enable chat.</div>
      )}
      <div className="ai-chat-log">
        {messages.length === 0 ? (
          <div className="empty-state compact">Ask about the current file, selected code, or project architecture.</div>
        ) : messages.map((message, index) => (
          <div key={message.id || `${message.role}-${index}`} className={`ai-message ${message.role}`}>
            <strong>{message.role === 'user' ? 'You' : message.role === 'tool' ? 'Tool' : 'Hime Copilot'}{message.streaming ? ' typing…' : ''}</strong>
            <pre>{message.content}</pre>
          </div>
        ))}
      </div>
      {pendingEdits.length > 0 && (
        <div className="ai-diff-preview">
          <strong>Generated edit preview</strong>
          {pendingEdits.map((edit, index) => (
            <div key={`${edit.path}-${index}`} className="ai-edit-card">
              <div className="panel-title-row"><span>{edit.path}</span><button onClick={() => applyEdit(edit)}>Apply</button></div>
              <pre>{compactDiff(activePath === edit.path ? activeFileContent : '', edit.content)}</pre>
            </div>
          ))}
        </div>
      )}
      <textarea
        value={prompt}
        onChange={(e) => setPrompt(e.target.value)}
        onKeyDown={(e) => { if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') sendPrompt(); }}
        aria-label="Ask Hime Copilot"
        rows={5}
        disabled={isLoading}
      />
      <button className="primary-panel-button" onClick={() => sendPrompt()} disabled={isLoading || !prompt.trim()}>
        {isLoading ? 'Working...' : 'Send to NIM'}
      </button>
      <p className="settings-hint">{status}</p>
    </div>
  );
}

export default AiPanel;
