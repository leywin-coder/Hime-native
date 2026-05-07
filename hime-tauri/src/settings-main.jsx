import React, { useCallback, useEffect, useState } from 'react';
import ReactDOM from 'react-dom/client';
import { invoke } from '@tauri-apps/api/core';
import { getCurrentWindow } from '@tauri-apps/api/window';
import SettingsPanel from './components/SettingsPanel';
import ErrorBoundary from './components/ErrorBoundary';
import { getNimPingFailureStatus, toNimModelView } from './utils/nimModels';
import './App.css';

const defaultSettings = {
  theme: 'darcula',
  font_size: 13,
  last_project: '',
  nim_base_url: 'https://integrate.api.nvidia.com/v1',
  nim_model: 'meta/llama-3.1-70b-instruct',
  nim_api_key: '',
  nim_inline_enabled: true,
  nim_inline_languages: ['rust', 'javascript', 'typescript', 'html', 'css', 'json', 'markdown', 'toml'],
  nim_inline_debounce_ms: 2500,
  nim_inline_timeout_ms: 7000,
  nim_inline_max_tokens: 96,
  nim_max_output_length: 512,
  nim_temperature: 0.2,
  nim_thinking_enabled: false,
};

function SettingsWindowApp() {
  const [settings, setSettings] = useState(defaultSettings);
  const [nimModels, setNimModels] = useState([]);
  const [nimModelStatus, setNimModelStatus] = useState('Not loaded');

  const loadSettings = useCallback(async () => {
    if (!window.__TAURI_INTERNALS__) return;
    const loaded = await invoke('load_settings');
    if (loaded) setSettings({ ...defaultSettings, ...loaded });
  }, []);

  const pingModel = useCallback(async (model, currentSettings) => {
    const started = Date.now();
    try {
      await invoke('nim_chat_completion', {
        request: {
          model: model.id,
          messages: [
            { role: 'system', content: 'Reply with exactly: ok' },
            { role: 'user', content: 'ping' },
          ],
          max_output_length: 4,
          temperature: 0,
        }
      });
      return { ...model, latencyMs: Date.now() - started, status: 'ok' };
    } catch (error) {
      const failure = getNimPingFailureStatus(error);
      return { ...model, latencyMs: null, status: failure.status, unavailableReason: failure.reason, error: String(error) };
    }
  }, []);

  const refreshNimModels = useCallback(async () => {
    if (!window.__TAURI_INTERNALS__) return;
    setNimModelStatus('Fetching available models...');
    try {
      const models = await invoke('nim_health_check');
      const initial = (models || []).map(toNimModelView);
      setNimModels(initial);
      if (!initial.length) {
        setNimModelStatus('No models returned for this API key.');
        return;
      }
      const pingable = initial.filter(model => model.chatSupported);
      const skipped = initial.length - pingable.length;
      if (!pingable.length) {
        setNimModelStatus(`Fetched ${initial.length} model(s), but none look chat-compatible. Skipped ${skipped}.`);
        return;
      }
      let completed = 0;
      setNimModelStatus(`Fetched ${initial.length} model(s). Pinging ${pingable.length} chat model(s), skipping ${skipped} unsupported...`);
      const results = await Promise.all(pingable.map(async model => {
        const result = await pingModel(model, settings);
        completed += 1;
        setNimModels(prev => prev.map(item => item.id === result.id ? result : item));
        setNimModelStatus(`Pinging chat models: ${completed}/${pingable.length} complete, ${skipped} skipped...`);
        return result;
      }));
      setNimModelStatus(`Ready: ${results.filter(model => model.status === 'ok').length}/${pingable.length} chat model(s) responded. Skipped ${skipped} unsupported.`);
    } catch (error) {
      setNimModels([]);
      setNimModelStatus(String(error));
    }
  }, [pingModel, settings]);

  useEffect(() => {
    loadSettings().then(refreshNimModels).catch(error => setNimModelStatus(String(error)));
  }, [loadSettings, refreshNimModels]);

  return (
    <SettingsPanel
      standalone
      isOpen
      onClose={() => getCurrentWindow().close()}
      currentSettings={settings}
      onSettingsChange={setSettings}
      nimModels={nimModels}
      nimModelStatus={nimModelStatus}
      onRefreshNimModels={refreshNimModels}
    />
  );
}

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ErrorBoundary>
      <SettingsWindowApp />
    </ErrorBoundary>
  </React.StrictMode>
);
