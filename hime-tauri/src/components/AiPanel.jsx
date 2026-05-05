import { useMemo, useState } from 'react';
import { invoke } from '@tauri-apps/api/core';

function AiPanel({ activePath, activeFileContent, settings, hasNimCredentials, onOpenSettings }) {
  const [prompt, setPrompt] = useState('Explain the current file and suggest one improvement.');
  const [messages, setMessages] = useState([]);
  const [isLoading, setIsLoading] = useState(false);
  const [status, setStatus] = useState('Ready');

  const canUseNim = Boolean(hasNimCredentials);
  const contextSummary = useMemo(() => {
    if (!activePath) return 'No active file selected.';
    const length = activeFileContent?.length || 0;
    return `${activePath} · ${length.toLocaleString()} characters`;
  }, [activePath, activeFileContent]);

  const sendPrompt = async () => {
    if (!prompt.trim() || isLoading) return;
    if (!window.__TAURI_INTERNALS__) {
      setMessages(prev => [...prev, { role: 'assistant', content: 'AI Copilot requires the Tauri app runtime.' }]);
      return;
    }
    if (!canUseNim) {
      setStatus('Add your NVIDIA API key in Settings > AI Copilot.');
      return;
    }

    const userMessage = { role: 'user', content: prompt.trim() };
    const fileContext = activePath
      ? `\n\nActive file: ${activePath}\n\n${(activeFileContent || '').slice(0, 12000)}`
      : '';
    setMessages(prev => [...prev, userMessage]);
    setPrompt('');
    setIsLoading(true);
    setStatus('Thinking with NVIDIA NIM...');

    try {
      const response = await invoke('nim_chat_completion', {
        request: {
          model: settings.nim_model,
          temperature: settings.nim_temperature,
          max_output_length: settings.nim_max_output_length,
          messages: [
            {
              role: 'system',
              content: 'You are Hime Copilot, an IDE assistant. Be concise, practical, and do not invent project facts. When suggesting code edits, explain risks first.',
            },
            {
              role: 'user',
              content: `${userMessage.content}${fileContext}`,
            },
          ],
        },
      });
      setMessages(prev => [...prev, { role: 'assistant', content: response.content || '(empty response)' }]);
      setStatus('Ready');
    } catch (error) {
      setStatus(String(error));
      setMessages(prev => [...prev, { role: 'assistant', content: `Error: ${error}` }]);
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

  return (
    <div className="ai-panel side-panel-content">
      <div className="panel-title-row">
        <h3>Hime Copilot</h3>
        <button onClick={onOpenSettings}>Settings</button>
      </div>
      <p className="settings-hint">NVIDIA NIM powered assistant. Context: {contextSummary}</p>
      <div className="ai-actions">
        <button onClick={testConnection} disabled={isLoading || !canUseNim}>Test NIM</button>
        <button onClick={() => setMessages([])} disabled={isLoading || messages.length === 0}>Clear</button>
      </div>
      {!canUseNim && (
        <div className="empty-state compact">Add your NVIDIA API key in Settings &gt; AI Copilot to enable chat.</div>
      )}
      <div className="ai-chat-log">
        {messages.length === 0 ? (
          <div className="empty-state compact">Ask about the current file, selected code, or project architecture.</div>
        ) : messages.map((message, index) => (
          <div key={`${message.role}-${index}`} className={`ai-message ${message.role}`}>
            <strong>{message.role === 'user' ? 'You' : 'Hime Copilot'}</strong>
            <pre>{message.content}</pre>
          </div>
        ))}
      </div>
      <textarea
        value={prompt}
        onChange={(e) => setPrompt(e.target.value)}
        aria-label="Ask Hime Copilot"
        rows={5}
        disabled={isLoading}
      />
      <button className="primary-panel-button" onClick={sendPrompt} disabled={isLoading || !prompt.trim()}>
        {isLoading ? 'Working...' : 'Send to NIM'}
      </button>
      <p className="settings-hint">{status}</p>
    </div>
  );
}

export default AiPanel;
