import { useState, useEffect, useMemo, useRef } from 'react';
import { invoke } from "@tauri-apps/api/core";
import { getModelCapabilityBadges } from '../utils/nimModels';
import './SettingsPanel.css';

const panes = [
  { id: 'ai', label: 'AI', icon: '🤖' },
  { id: 'editor', label: 'Editor', icon: '⌨️' },
  { id: 'appearance', label: 'Appearance', icon: '🎨' },
  { id: 'project', label: 'Project', icon: '📁' },
  { id: 'system', label: 'System', icon: '⚙️' },
];

const availableThemes = [
  { value: 'darcula', label: 'Dark (Darcula)' },
  { value: 'light', label: 'Light' },
  { value: 'system', label: 'System' }
];

const inlineCompletionLanguages = [
  { id: 'rust', label: 'Rust' },
  { id: 'javascript', label: 'JavaScript' },
  { id: 'typescript', label: 'TypeScript' },
  { id: 'html', label: 'HTML' },
  { id: 'css', label: 'CSS' },
  { id: 'json', label: 'JSON' },
  { id: 'markdown', label: 'Markdown' },
  { id: 'toml', label: 'TOML' },
];

const defaultInlineCompletionLanguages = inlineCompletionLanguages.map(language => language.id);

const defaultSystemSettings = {
  app_autosave_enabled: false,
  app_format_on_save: true,
  app_restore_workspace: true,
  app_restore_layout: true,
  app_file_watcher_enabled: true,
  app_confirm_delete: true,
  app_terminal_history_enabled: true,
  app_reduce_motion: false,
  app_eslint_fix_on_save: false,
  app_perf_monitor_enabled: false,
};

const defaultSettings = {
  theme: 'darcula',
  font_size: 13,
  last_project: '',
  nim_base_url: 'https://integrate.api.nvidia.com/v1',
  nim_model: 'meta/llama-3.1-70b-instruct',
  nim_api_key: '',
  nim_inline_enabled: true,
  nim_inline_languages: defaultInlineCompletionLanguages,
  nim_inline_debounce_ms: 2500,
  nim_inline_timeout_ms: 7000,
  nim_inline_max_tokens: 96,
  nim_max_output_length: 512,
  nim_temperature: 0.2,
  nim_thinking_enabled: false,
  app_perf_monitor_enabled: false,
  ...defaultSystemSettings,
};

const withInlineDefaults = (settings = {}) => ({
  ...settings,
  ...Object.fromEntries(Object.entries(defaultSystemSettings).map(([key, value]) => [key, settings[key] ?? value])),
  nim_inline_enabled: settings.nim_inline_enabled ?? true,
  nim_inline_languages: Array.isArray(settings.nim_inline_languages) ? settings.nim_inline_languages : defaultInlineCompletionLanguages,
  nim_inline_debounce_ms: settings.nim_inline_debounce_ms ?? 2500,
  nim_inline_timeout_ms: settings.nim_inline_timeout_ms ?? 7000,
  nim_inline_max_tokens: settings.nim_inline_max_tokens ?? 96,
});

const groupModels = (models) => models.reduce((groups, model) => {
  const category = model.category || 'Other';
  groups[category] = [...(groups[category] || []), model];
  return groups;
}, {});

const SettingsPanel = ({ isOpen, onClose, currentSettings, onSettingsChange, nimModels = [], nimModelStatus = 'Not loaded', onRefreshNimModels, standalone = false }) => {
  const [settings, setSettings] = useState(() => withInlineDefaults(currentSettings));
  const [activePane, setActivePane] = useState('ai');
  const [settingsSearchQuery, setSettingsSearchQuery] = useState('');
  const [modelSort, setModelSort] = useState('speed');
  const [modelErrorLog, setModelErrorLog] = useState(null);
  const [copyLogStatus, setCopyLogStatus] = useState('');
  const [healthReport, setHealthReport] = useState(null);
  const [healthStatus, setHealthStatus] = useState('Not run yet');
  const [healthCopyStatus, setHealthCopyStatus] = useState('');
  const [recommendationStatus, setRecommendationStatus] = useState('');
  const [panelSize, setPanelSize] = useState(() => {
    try { return JSON.parse(window.localStorage.getItem('hime.settingsPanelSize') || 'null') || { width: 920, height: 720 }; }
    catch { return { width: 920, height: 720 }; }
  });
  const resizeRef = useRef(null);

  useEffect(() => {
    if (isOpen) setSettings(withInlineDefaults(currentSettings));
  }, [isOpen, currentSettings]);

  useEffect(() => {
    window.localStorage.setItem('hime.settingsPanelSize', JSON.stringify(panelSize));
  }, [panelSize]);

  useEffect(() => {
    const handleMouseMove = (event) => {
      if (!resizeRef.current) return;
      const { startX, startY, startWidth, startHeight, direction } = resizeRef.current;
      const dx = event.clientX - startX;
      const dy = event.clientY - startY;
      const nextWidth = direction.includes('w') ? startWidth - dx : direction.includes('e') ? startWidth + dx : startWidth;
      const nextHeight = direction.includes('n') ? startHeight - dy : direction.includes('s') ? startHeight + dy : startHeight;
      setPanelSize({
        width: Math.max(620, Math.min(window.innerWidth - 40, nextWidth)),
        height: Math.max(420, Math.min(window.innerHeight - 40, nextHeight)),
      });
    };
    const handleMouseUp = () => {
      resizeRef.current = null;
      document.body.style.cursor = 'default';
      document.body.style.userSelect = '';
    };
    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, []);

  const sortedModelGroups = useMemo(() => {
    const sorted = [...nimModels].sort((a, b) => {
      if (modelSort === 'alpha') return a.id.localeCompare(b.id);
      const aSpeed = a.latencyMs ?? Number.POSITIVE_INFINITY;
      const bSpeed = b.latencyMs ?? Number.POSITIVE_INFINITY;
      return aSpeed - bSpeed || a.id.localeCompare(b.id);
    });
    return groupModels(sorted);
  }, [nimModels, modelSort]);

  const recommendedModel = useMemo(() => {
    return [...nimModels]
      .filter(model => model.status === 'ok' && Number.isFinite(model.latencyMs))
      .sort((a, b) => a.latencyMs - b.latencyMs || a.id.localeCompare(b.id))[0] || null;
  }, [nimModels]);

  const handleChange = (key, value) => {
    const newSettings = withInlineDefaults({ ...settings, [key]: value });
    setSettings(newSettings);
    if (key === 'font_size' || key === 'theme' || key === 'nim_model' || key.startsWith('nim_inline_') || key.startsWith('app_')) onSettingsChange(newSettings);
  };

  const handleInlineLanguageToggle = (languageId, enabled) => {
    const currentLanguages = Array.isArray(settings.nim_inline_languages) ? settings.nim_inline_languages : defaultInlineCompletionLanguages;
    const nextLanguages = enabled
      ? [...new Set([...currentLanguages, languageId])]
      : currentLanguages.filter(item => item !== languageId);
    handleChange('nim_inline_languages', nextLanguages);
  };

  const handleSave = async () => {
    try {
      if (window.__TAURI_INTERNALS__) await invoke("save_settings", { settings });
      onSettingsChange(settings);
      onClose();
    } catch (error) {
      console.error("Failed to save settings:", error);
      alert(`Error saving settings: ${error}`);
    }
  };

  const handleUseBestAvailableModel = async () => {
    if (!recommendedModel) return;
    const newSettings = { ...settings, nim_model: recommendedModel.id };
    setSettings(newSettings);
    onSettingsChange(newSettings);
    setRecommendationStatus('Saving recommended model...');
    try {
      if (window.__TAURI_INTERNALS__) await invoke("save_settings", { settings: newSettings });
      setRecommendationStatus(`Saved ${recommendedModel.id} as the active model.`);
      window.setTimeout(() => setRecommendationStatus(''), 2400);
    } catch (error) {
      console.error("Failed to save recommended model:", error);
      setRecommendationStatus(`Save failed: ${error}`);
    }
  };

  const handleReset = () => {
    setSettings(withInlineDefaults(defaultSettings));
  };

  const handleResetSetting = (key) => {
    if (!(key in defaultSettings)) return;
    handleChange(key, Array.isArray(defaultSettings[key]) ? [...defaultSettings[key]] : defaultSettings[key]);
  };

  const handleExportSettings = async () => {
    await copyTextToClipboard(JSON.stringify(settings, null, 2));
  };

  const handleImportSettings = () => {
    const raw = window.prompt('Paste exported Hime settings JSON');
    if (!raw) return;
    try {
      const imported = withInlineDefaults(JSON.parse(raw));
      setSettings(imported);
      onSettingsChange(imported);
    } catch (error) {
      alert(`Invalid settings JSON: ${error}`);
    }
  };

  const renderResetButton = (key) => (
    <button
      type="button"
      className="setting-reset-button"
      onClick={() => handleResetSetting(key)}
      title={`Reset ${key} to default`}
    >
      Reset
    </button>
  );

  const isSearchingSettings = settingsSearchQuery.trim().length > 0;
  const normalizedSettingsSearch = settingsSearchQuery.trim().toLowerCase();
  const settingMatches = (...terms) => !normalizedSettingsSearch || terms.some(term => String(term || '').toLowerCase().includes(normalizedSettingsSearch));
  const paneMatches = (paneId) => settingMatches(paneId, panes.find(pane => pane.id === paneId)?.label);
  const showPane = (paneId, ...terms) => !isSearchingSettings ? activePane === paneId : settingMatches(...terms) || paneMatches(paneId);

  const copyTextToClipboard = async (text) => {
    if (window.navigator?.clipboard?.writeText && window.isSecureContext) {
      await window.navigator.clipboard.writeText(text);
      return;
    }

    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.top = '-9999px';
    document.body.appendChild(textarea);
    textarea.select();
    try {
      if (!document.execCommand('copy')) throw new Error('Copy command was rejected');
    } finally {
      document.body.removeChild(textarea);
    }
  };

  const handleCopyModelLog = async (model = modelErrorLog) => {
    const logText = model?.error || 'No error details returned.';
    const reason = model?.unavailableReason || model?.unsupportedReason || '';
    const payload = `Model: ${model?.id || 'unknown'}\nStatus: ${model?.status || 'error'}${reason ? `\nReason: ${reason}` : ''}\n\n${logText}`;
    try {
      await copyTextToClipboard(payload);
      setCopyLogStatus('Copied');
      window.setTimeout(() => setCopyLogStatus(''), 1800);
    } catch (error) {
      setCopyLogStatus(`Copy failed: ${error}`);
    }
  };

  const handleRunHealthCheck = async () => {
    setHealthStatus('Running health checks...');
    setHealthCopyStatus('');
    try {
      if (!window.__TAURI_INTERNALS__) {
        const rows = [
          { id: 'api-key', label: 'API key configured', status: settings.nim_api_key ? 'pass' : 'fail', summary: settings.nim_api_key ? 'API key is present in this form.' : 'API key is missing.', fix: 'Paste an NVIDIA API key and save settings before running full desktop checks.', log: 'Browser preview cannot call native NIM health checks.' },
          { id: 'base-url', label: 'Base URL reachable', status: 'warn', summary: 'Native check unavailable in browser preview.', fix: 'Run the Tauri app to validate network reachability.', log: settings.nim_base_url || 'No base URL configured.' },
        ];
        setHealthReport({ rows, logs: rows.map(row => `[${row.id}] ${row.status.toUpperCase()} ${row.summary}\nFix: ${row.fix}\n${row.log}`).join('\n\n') });
        setHealthStatus('Preview checks complete');
        return;
      }
      const report = await invoke('nim_settings_health_check');
      setHealthReport(report);
      const failCount = report.rows?.filter(row => row.status === 'fail').length || 0;
      const warnCount = report.rows?.filter(row => row.status === 'warn').length || 0;
      setHealthStatus(failCount ? `${failCount} failing check(s), ${warnCount} warning(s)` : warnCount ? `${warnCount} warning(s)` : 'All checks passed');
    } catch (error) {
      const message = String(error);
      setHealthReport({ rows: [{ id: 'health-command', label: 'Health dashboard', status: 'fail', summary: 'Health check command failed.', fix: 'Save settings, verify the app is up to date, then rerun.', log: message }], logs: message });
      setHealthStatus('Health check failed');
    }
  };

  const handleCopyHealthLogs = async () => {
    try {
      await copyTextToClipboard(healthReport?.logs || 'No health logs available.');
      setHealthCopyStatus('Copied');
      window.setTimeout(() => setHealthCopyStatus(''), 1800);
    } catch (error) {
      setHealthCopyStatus(`Copy failed: ${error}`);
    }
  };

  if (!isOpen) return null;

  const startResize = (event, direction) => {
    event.preventDefault();
    resizeRef.current = { direction, startX: event.clientX, startY: event.clientY, startWidth: panelSize.width, startHeight: panelSize.height };
    document.body.style.cursor = `${direction}-resize`;
    document.body.style.userSelect = 'none';
  };

  const panel = (
      <div className="settings-panel settings-panel-wide" style={{ width: panelSize.width, height: panelSize.height }} onClick={e => e.stopPropagation()}>
        <div className="settings-header">
          <h2>Settings</h2>
          <div className="settings-search">
            <span aria-hidden="true">⌕</span>
            <input
              type="search"
              value={settingsSearchQuery}
              onChange={(event) => setSettingsSearchQuery(event.target.value)}
              placeholder="Search settings"
              aria-label="Search settings"
            />
            {settingsSearchQuery && <button type="button" onClick={() => setSettingsSearchQuery('')} aria-label="Clear settings search">×</button>}
          </div>
          <button className="settings-close" onClick={onClose}>×</button>
        </div>

        <div className="settings-body">
          <nav className="settings-nav">
            {panes.map(pane => (
              <button key={pane.id} className={activePane === pane.id ? 'active' : ''} onClick={() => setActivePane(pane.id)} disabled={isSearchingSettings && !paneMatches(pane.id)}>
                <span>{pane.icon}</span>{pane.label}
              </button>
            ))}
          </nav>

          <div className="settings-content settings-pane-content">
            {isSearchingSettings && <p className="settings-search-summary">Showing settings that match “{settingsSearchQuery.trim()}”. Clear search to return to one section at a time.</p>}
            {showPane('ai', 'copilot', 'nvidia', 'nim', 'api key', 'base url', 'model', 'inline', 'health', 'temperature', 'thinking') && (
              <div className="settings-section">
                <h3>AI Copilot · NVIDIA NIM</h3>
                <p className="settings-section-description">Configure NIM credentials, model selection, inline completion behavior, and Copilot diagnostics.</p>
                <div className="settings-row vertical">
                  <label>NVIDIA API Key</label>
                  <div className="settings-control-with-reset"><input type="password" value={settings.nim_api_key || ''} onChange={(e) => handleChange('nim_api_key', e.target.value)} placeholder="nvapi-..." autoComplete="off" />{renderResetButton('nim_api_key')}</div>
                </div>
                <div className="settings-row vertical">
                  <label>NIM Base URL</label>
                  <div className="settings-control-with-reset"><input type="text" value={settings.nim_base_url || 'https://integrate.api.nvidia.com/v1'} onChange={(e) => handleChange('nim_base_url', e.target.value)} />{renderResetButton('nim_base_url')}</div>
                </div>
	                <div className="model-toolbar">
	                  <div>
                      <strong>Available models</strong>
                      <p>{nimModelStatus}</p>
                      {recommendedModel && (
                        <p className="model-recommendation-summary">
                          Fastest working chat model: <strong>{recommendedModel.id}</strong> · {recommendedModel.latencyMs}ms
                        </p>
                      )}
                    </div>
	                  <select value={modelSort} onChange={(e) => setModelSort(e.target.value)}>
	                    <option value="speed">Rank by speed</option>
	                    <option value="alpha">Alphabetical</option>
	                  </select>
	                  <button
                      type="button"
                      className="model-use-best-button"
                      onClick={handleUseBestAvailableModel}
                      disabled={!recommendedModel || settings.nim_model === recommendedModel.id}
                      title={recommendedModel ? `Select and save ${recommendedModel.id}` : 'Refresh models to find a working chat model'}
                    >
                      Use best available model
                    </button>
	                  <button onClick={onRefreshNimModels}>Refresh</button>
	                </div>
                  {recommendationStatus && <p className="settings-hint model-recommendation-status">{recommendationStatus}</p>}
	                <div className="model-groups">
                  {Object.entries(sortedModelGroups).length === 0 ? (
                    <div className="settings-hint">No models loaded yet. Save your API key, then Refresh.</div>
                  ) : Object.entries(sortedModelGroups).map(([category, models]) => (
                    <div className="model-group" key={category}>
                      <h4>{category}</h4>
                      {models.map(model => {
                            const capabilityBadges = model.capabilityBadges?.length ? model.capabilityBadges : getModelCapabilityBadges(model);
                            return (
                        <div
                          key={model.id}
	                          className={`model-card ${settings.nim_model === model.id ? 'selected' : ''} ${recommendedModel?.id === model.id ? 'recommended' : ''} ${['unsupported', 'unavailable', 'network'].includes(model.status) ? 'unsupported' : ''}`}
                          onClick={() => !['unsupported', 'unavailable', 'network'].includes(model.status) && handleChange('nim_model', model.id)}
                          title={model.unsupportedReason || model.unavailableReason || model.error || model.id}
                        >
	                          <span className="model-name">
                              <span>{model.id}</span>
                              <span className="model-capability-badges" aria-label={`Capabilities and status for ${model.id}`}>
                                {recommendedModel?.id === model.id && <span className="model-badge recommended" title="Fastest working chat model from the latest ping results">Recommended</span>}
                                {capabilityBadges.map(badge => <span key={badge.label} className={`model-badge ${badge.kind}`} title={badge.tooltip}>{badge.label}</span>)}
                              </span>
                            </span>
                          <div className="model-card-meta">
                            <small className={['error', 'unavailable', 'network'].includes(model.status) ? 'error' : model.status === 'unsupported' ? 'unsupported' : ''}>{model.status === 'ok' ? `${model.latencyMs}ms` : model.status}</small>
                            {(['error', 'unavailable', 'network'].includes(model.status)) && (
                              <>
                                <button
                                  type="button"
                                  className="model-log-button"
                                  title={model.error || 'No error details returned.'}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setModelErrorLog(model);
                                    setCopyLogStatus('');
                                  }}
                                >
                                  Logs
                                </button>
                                <button
                                  type="button"
                                  className="model-log-button model-log-copy-button"
                                  title="Copy this model error log"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setModelErrorLog(model);
                                    handleCopyModelLog(model);
                                  }}
                                >
                                  Copy
                                </button>
                              </>
                            )}
                          </div>
                        </div>
                      );
                    })}
                    </div>
                  ))}
                </div>
                {modelErrorLog && (
                  <div className="model-error-log">
                    <div>
                      <strong>Error logs: {modelErrorLog.id}</strong>
                      <div className="model-error-log-actions">
                        {copyLogStatus && <span>{copyLogStatus}</span>}
                        <button type="button" className="model-error-copy" onClick={() => handleCopyModelLog()}>Copy logs</button>
                        <button type="button" aria-label="Close model error logs" onClick={() => setModelErrorLog(null)}>×</button>
                      </div>
                    </div>
                    <pre>{modelErrorLog.error || 'No error details returned.'}</pre>
                  </div>
                )}
                <div className="inline-controls-card">
                  <div className="settings-row">
                    <label>Inline Ghost Suggestions</label>
                    <div className="settings-control-with-reset"><input type="checkbox" checked={Boolean(settings.nim_inline_enabled)} onChange={(e) => handleChange('nim_inline_enabled', e.target.checked)} />{renderResetButton('nim_inline_enabled')}</div>
                  </div>
                  <div className="settings-row vertical">
                    <label>Enabled languages</label>
                    <div className="inline-language-grid">
                      {inlineCompletionLanguages.map(language => (
                        <label key={language.id} className="inline-language-toggle">
                          <input
                            type="checkbox"
                            checked={(settings.nim_inline_languages || defaultInlineCompletionLanguages).includes(language.id)}
                            onChange={(e) => handleInlineLanguageToggle(language.id, e.target.checked)}
                          />
                          <span>{language.label}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                  <div className="settings-row"><label>Debounce / latency</label><div className="settings-control-with-reset"><input type="number" min="250" max="10000" step="250" value={settings.nim_inline_debounce_ms ?? 2500} onChange={(e) => handleChange('nim_inline_debounce_ms', Number(e.target.value))} />{renderResetButton('nim_inline_debounce_ms')}</div></div>
                  <div className="settings-row"><label>Request timeout</label><div className="settings-control-with-reset"><input type="number" min="1000" max="30000" step="500" value={settings.nim_inline_timeout_ms ?? 7000} onChange={(e) => handleChange('nim_inline_timeout_ms', Number(e.target.value))} />{renderResetButton('nim_inline_timeout_ms')}</div></div>
                  <div className="settings-row"><label>Inline max tokens</label><div className="settings-control-with-reset"><input type="number" min="16" max="512" step="8" value={settings.nim_inline_max_tokens ?? 96} onChange={(e) => handleChange('nim_inline_max_tokens', Number(e.target.value))} />{renderResetButton('nim_inline_max_tokens')}</div></div>
                  <p className="settings-hint">Conservative defaults: 2.5s debounce, 7s timeout, and 96 tokens. Accept inline suggestions with Tab, accept next word with Ctrl/Cmd+Right, or accept next line with Ctrl/Cmd+Down.</p>
                </div>
                <div className="settings-row"><label>Max Output Length</label><div className="settings-control-with-reset"><input type="number" min="64" max="4096" value={settings.nim_max_output_length || 512} onChange={(e) => handleChange('nim_max_output_length', Number(e.target.value))} />{renderResetButton('nim_max_output_length')}</div></div>
                <div className="settings-row"><label>Temperature</label><div className="settings-control-with-reset"><input type="number" min="0" max="2" step="0.1" value={settings.nim_temperature ?? 0.2} onChange={(e) => handleChange('nim_temperature', Number(e.target.value))} />{renderResetButton('nim_temperature')}</div></div>
                <div className="settings-row"><label>Show Thinking / Reasoning</label><div className="settings-control-with-reset"><input type="checkbox" checked={Boolean(settings.nim_thinking_enabled)} onChange={(e) => handleChange('nim_thinking_enabled', e.target.checked)} />{renderResetButton('nim_thinking_enabled')}</div></div>
                <p className="settings-hint">For supported NIM reasoning models, this sends chat_template_kwargs.enable_thinking/thinking and displays reasoning in a collapsible Thinking section.</p>
                <div className="health-dashboard">
                  <div className="health-dashboard-header">
                    <div>
                      <h4>Copilot Health</h4>
                      <p>{healthStatus}</p>
                    </div>
                    <div className="health-actions">
                      {healthCopyStatus && <span>{healthCopyStatus}</span>}
                      <button type="button" onClick={handleRunHealthCheck}>Run checks</button>
                      <button type="button" onClick={handleCopyHealthLogs} disabled={!healthReport}>Copy logs</button>
                    </div>
                  </div>
                  <div className="health-rows">
                    {(healthReport?.rows?.length ? healthReport.rows : [
                      { id: 'api-key', label: 'API key configured', status: settings.nim_api_key ? 'pass' : 'fail', summary: settings.nim_api_key ? 'API key is present in this form.' : 'API key is not configured.', fix: 'Paste an NVIDIA API key, save settings, then run checks.' },
                      { id: 'base-url', label: 'Base URL reachable', status: 'warn', summary: 'Not checked yet.', fix: 'Run checks to verify the NIM /models endpoint.' },
                      { id: 'model', label: 'Selected model works', status: 'warn', summary: settings.nim_model || 'No model selected.', fix: 'Run checks or select a model marked available.' },
                      { id: 'streaming', label: 'Streaming works', status: 'warn', summary: 'Not checked yet.', fix: 'Run checks to validate streaming chat completions.' },
                      ...(settings.nim_thinking_enabled ? [{ id: 'thinking', label: 'Thinking support', status: 'warn', summary: 'Not checked yet.', fix: 'Run checks to detect reasoning fields or disable thinking.' }] : []),
                    ]).map(row => (
                      <div className={`health-row ${row.status}`} key={row.id}>
                        <span className="health-badge">{row.status}</span>
                        <div>
                          <strong>{row.label}</strong>
                          <p>{row.summary}</p>
                          <small>Recommended fix: {row.fix}</small>
                        </div>
                      </div>
                    ))}
                  </div>
                  {healthReport?.logs && <pre className="health-log-preview">{healthReport.logs}</pre>}
                </div>
              </div>
            )}

            {showPane('editor', 'font size', 'save behavior', 'format', 'eslint', 'inline completion') && (
              <div className="settings-section settings-card-grid">
                <h3>Editor</h3>
                <p className="settings-section-description">Tune text rendering, save-time automation, and inline completion latency.</p>
                <div className="settings-card">
                  <h4>Text</h4>
                  <div className="settings-row">
                    <label>Font Size</label>
                    <div className="font-size-controls">
                      <button type="button" onClick={() => handleChange('font_size', Math.max(8, Number(settings.font_size || 13) - 1))}>-</button>
                      <span className="font-size-value">{settings.font_size || 13}px</span>
                      <button type="button" onClick={() => handleChange('font_size', Math.min(32, Number(settings.font_size || 13) + 1))}>+</button>
                      {renderResetButton('font_size')}
                    </div>
                  </div>
                  <p className="settings-hint">Controls the Monaco editor font size immediately.</p>
                </div>

                <div className="settings-card">
                  <h4>Save behavior</h4>
                  <div className="settings-row"><label>Autosave dirty files after typing pauses</label><div className="settings-control-with-reset"><input type="checkbox" checked={Boolean(settings.app_autosave_enabled)} onChange={(e) => handleChange('app_autosave_enabled', e.target.checked)} />{renderResetButton('app_autosave_enabled')}</div></div>
                  <div className="settings-row"><label>Format document before save</label><div className="settings-control-with-reset"><input type="checkbox" checked={Boolean(settings.app_format_on_save)} onChange={(e) => handleChange('app_format_on_save', e.target.checked)} />{renderResetButton('app_format_on_save')}</div></div>
                  <div className="settings-row"><label>Run ESLint fix on save for JS/TS files</label><div className="settings-control-with-reset"><input type="checkbox" checked={Boolean(settings.app_eslint_fix_on_save)} onChange={(e) => handleChange('app_eslint_fix_on_save', e.target.checked)} />{renderResetButton('app_eslint_fix_on_save')}</div></div>
                  <p className="settings-hint">For the lightest typing feel, leave autosave off or keep format-on-save disabled while editing large files.</p>
                </div>

                <div className="settings-card">
                  <h4>Performance monitor</h4>
                  <div className="settings-row"><label>Show input latency meter in status bar</label><input type="checkbox" checked={Boolean(settings.app_perf_monitor_enabled)} onChange={(e) => handleChange('app_perf_monitor_enabled', e.target.checked)} /></div>
                  <p className="settings-hint">Disabled by default. When enabled, typing latency is sampled with one coalesced animation-frame probe and status updates are throttled.</p>
                </div>

                <div className="settings-card">
                  <h4>Inline completion</h4>
                  <div className="settings-row"><label>Inline Ghost Suggestions</label><div className="settings-control-with-reset"><input type="checkbox" checked={Boolean(settings.nim_inline_enabled)} onChange={(e) => handleChange('nim_inline_enabled', e.target.checked)} />{renderResetButton('nim_inline_enabled')}</div></div>
                  <div className="settings-row"><label>Trigger debounce</label><div className="settings-control-with-reset"><input type="number" min="250" max="10000" step="250" value={settings.nim_inline_debounce_ms ?? 2500} onChange={(e) => handleChange('nim_inline_debounce_ms', Number(e.target.value))} />{renderResetButton('nim_inline_debounce_ms')}</div></div>
                  <p className="settings-hint">Inline completion is triggered after Space or Enter, then waits for this debounce before requesting AI.</p>
                </div>
              </div>
            )}

            {showPane('appearance', 'theme', 'color', 'motion', 'reduce ui motion') && (
              <div className="settings-section settings-card-grid">
                <h3>Appearance</h3>
                <p className="settings-section-description">Adjust color theme and motion preferences. Appearance changes apply immediately when supported.</p>
                <div className="settings-card">
                  <h4>Theme</h4>
                  <div className="settings-row">
                    <label>Color Theme</label>
                    <div className="settings-control-with-reset"><select value={settings.theme || 'darcula'} onChange={(e) => handleChange('theme', e.target.value)}>
                      {availableThemes.map(theme => <option key={theme.value} value={theme.value}>{theme.label}</option>)}
                    </select>{renderResetButton('theme')}</div>
                  </div>
                  <div className="theme-preview-grid" aria-label="Theme previews">
                    {availableThemes.map(theme => (
                      <button
                        type="button"
                        key={theme.value}
                        className={`theme-preview-card ${(settings.theme || 'darcula') === theme.value ? 'selected' : ''}`}
                        onClick={() => handleChange('theme', theme.value)}
                      >
                        <span className={`theme-swatch ${theme.value}`} />
                        <span>{theme.label}</span>
                      </button>
                    ))}
                  </div>
                  <p className="settings-hint">Theme changes apply immediately to the editor and shell.</p>
                </div>

                <div className="settings-card">
                  <h4>Motion</h4>
                  <div className="settings-row"><label>Reduce UI motion</label><div className="settings-control-with-reset"><input type="checkbox" checked={Boolean(settings.app_reduce_motion)} onChange={(e) => handleChange('app_reduce_motion', e.target.checked)} />{renderResetButton('app_reduce_motion')}</div></div>
                  <p className="settings-hint">Reduces hover movement and animated transitions for a calmer interface.</p>
                </div>
              </div>
            )}
            {showPane('project', 'project root', 'workspace', 'last project', 'multi-root', 'tasks', 'environment', 'trust', 'hime config') && (
              <div className="settings-section settings-card-grid">
                <h3>Project</h3>
                <p className="settings-section-description">Configure the current project, workspace restore behavior, `.hime` project metadata, and workspace safety.</p>

                <div className="settings-card">
                  <h4>Project root</h4>
                  <div className="settings-row vertical">
                    <label>Project Root</label>
                    <div className="settings-control-with-reset">
                      <input type="text" value={settings.last_project || '.'} onChange={(e) => handleChange('last_project', e.target.value)} />
                      {renderResetButton('last_project')}
                    </div>
                  </div>
                  <p className="settings-hint">Restart or reopen the workspace after changing the project root.</p>
                </div>

                <div className="settings-card">
                  <h4>Workspace restore</h4>
                  <div className="settings-row"><label>Restore editor session on launch</label><div className="settings-control-with-reset"><input type="checkbox" checked={Boolean(settings.app_restore_workspace)} onChange={(e) => handleChange('app_restore_workspace', e.target.checked)} />{renderResetButton('app_restore_workspace')}</div></div>
                  <div className="settings-row"><label>Restore panel layout</label><div className="settings-control-with-reset"><input type="checkbox" checked={Boolean(settings.app_restore_layout)} onChange={(e) => handleChange('app_restore_layout', e.target.checked)} />{renderResetButton('app_restore_layout')}</div></div>
                  <div className="settings-row"><label>Watch project files for external changes</label><div className="settings-control-with-reset"><input type="checkbox" checked={Boolean(settings.app_file_watcher_enabled)} onChange={(e) => handleChange('app_file_watcher_enabled', e.target.checked)} />{renderResetButton('app_file_watcher_enabled')}</div></div>
                  <p className="settings-hint">These settings control how Hime reopens and monitors your workspace.</p>
                </div>

                <div className="settings-card">
                  <h4>.hime workspace config</h4>
                  <div className="settings-row"><label>Workspace settings scope</label><select value="user" disabled><option>User settings active</option><option>Workspace (.hime)</option></select></div>
                  <div className="settings-row"><label>Multi-root workspaces</label><span className="settings-static-value">Backend supported, UI wiring in progress</span></div>
                  <div className="settings-row"><label>Project tasks</label><span className="settings-static-value">Stored in .hime config</span></div>
                  <div className="settings-row"><label>Project environment variables</label><span className="settings-static-value">Stored in .hime config</span></div>
                  <p className="settings-hint">Backend commands exist for `.hime` config, roots, tasks, env, and trust. This panel now surfaces the project area instead of hiding it under System.</p>
                </div>

                <div className="settings-card">
                  <h4>Workspace trust</h4>
                  <div className="settings-row"><label>Trust unknown workspaces before running scripts</label><input type="checkbox" checked readOnly /></div>
                  <div className="settings-row"><label>Confirm destructive file operations</label><div className="settings-control-with-reset"><input type="checkbox" checked={Boolean(settings.app_confirm_delete)} onChange={(e) => handleChange('app_confirm_delete', e.target.checked)} />{renderResetButton('app_confirm_delete')}</div></div>
                  <p className="settings-hint">Trust and permission checks protect task execution, shell commands, and destructive project operations.</p>
                </div>
              </div>
            )}
            {showPane('system', 'startup', 'workspace', 'files', 'safety', 'terminal', 'performance', 'accessibility') && (
              <div className="settings-section system-settings-grid">
                <h3>System</h3>
                <p className="settings-section-description">Control launch restore behavior, file safety, terminal context capture, and accessibility defaults.</p>
                <div className="system-settings-card">
                  <h4>Startup & Workspace</h4>
                  <div className="settings-row"><label>Restore editor session on launch</label><div className="settings-control-with-reset"><input type="checkbox" checked={Boolean(settings.app_restore_workspace)} onChange={(e) => handleChange('app_restore_workspace', e.target.checked)} />{renderResetButton('app_restore_workspace')}</div></div>
                  <div className="settings-row"><label>Restore panel layout</label><div className="settings-control-with-reset"><input type="checkbox" checked={Boolean(settings.app_restore_layout)} onChange={(e) => handleChange('app_restore_layout', e.target.checked)} />{renderResetButton('app_restore_layout')}</div></div>
                  <div className="settings-row"><label>Watch project files for external changes</label><div className="settings-control-with-reset"><input type="checkbox" checked={Boolean(settings.app_file_watcher_enabled)} onChange={(e) => handleChange('app_file_watcher_enabled', e.target.checked)} />{renderResetButton('app_file_watcher_enabled')}</div></div>
                  <p className="settings-hint">File watching starts on next launch after changing this setting.</p>
                </div>

                <div className="system-settings-card">
                  <h4>Files & Safety</h4>
                  <div className="settings-row"><label>Confirm before deleting files</label><div className="settings-control-with-reset"><input type="checkbox" checked={Boolean(settings.app_confirm_delete)} onChange={(e) => handleChange('app_confirm_delete', e.target.checked)} />{renderResetButton('app_confirm_delete')}</div></div>
                  <div className="settings-row"><label>Autosave dirty files on edit</label><div className="settings-control-with-reset"><input type="checkbox" checked={Boolean(settings.app_autosave_enabled)} onChange={(e) => handleChange('app_autosave_enabled', e.target.checked)} />{renderResetButton('app_autosave_enabled')}</div></div>
                  <div className="settings-row"><label>Format document before save</label><div className="settings-control-with-reset"><input type="checkbox" checked={Boolean(settings.app_format_on_save)} onChange={(e) => handleChange('app_format_on_save', e.target.checked)} />{renderResetButton('app_format_on_save')}</div></div>
                  <div className="settings-row"><label>Run ESLint fix on save for JS/TS files</label><div className="settings-control-with-reset"><input type="checkbox" checked={Boolean(settings.app_eslint_fix_on_save)} onChange={(e) => handleChange('app_eslint_fix_on_save', e.target.checked)} />{renderResetButton('app_eslint_fix_on_save')}</div></div>
                  <p className="settings-hint">Autosave uses the existing editor save flow. Format-on-save runs Monaco formatting before writing the file.</p>
                </div>

                <div className="system-settings-card">
                  <h4>Terminal & Copilot Context</h4>
                  <div className="settings-row"><label>Capture bounded terminal history for Copilot</label><div className="settings-control-with-reset"><input type="checkbox" checked={Boolean(settings.app_terminal_history_enabled)} onChange={(e) => handleChange('app_terminal_history_enabled', e.target.checked)} />{renderResetButton('app_terminal_history_enabled')}</div></div>
                  <p className="settings-hint">When enabled, Hime keeps a small in-memory terminal output buffer so Copilot can explain recent terminal errors. Secrets are not intentionally captured, but avoid pasting sensitive values into terminals.</p>
                </div>

                <div className="system-settings-card">
                  <h4>Performance & Accessibility</h4>
                  <div className="settings-row"><label>Reduce UI motion</label><div className="settings-control-with-reset"><input type="checkbox" checked={Boolean(settings.app_reduce_motion)} onChange={(e) => handleChange('app_reduce_motion', e.target.checked)} />{renderResetButton('app_reduce_motion')}</div></div>
                  <div className="settings-row"><label>Built-in performance monitor</label><div className="settings-control-with-reset"><input type="checkbox" checked={Boolean(settings.app_perf_monitor_enabled)} onChange={(e) => handleChange('app_perf_monitor_enabled', e.target.checked)} />{renderResetButton('app_perf_monitor_enabled')}</div></div>
                  <p className="settings-hint">Reduces hover movement and animated transitions for a calmer interface.</p>
                </div>

                <div className="system-settings-card">
                  <h4>User vs Workspace Settings</h4>
                  <p className="settings-hint">User settings are saved globally. Workspace `.hime` settings, multi-root projects, env, tasks, AI and LSP overrides are shown here once backend storage commands are available.</p>
                  <div className="settings-row"><label>Settings scope</label><select value="user" disabled><option>User</option><option>Workspace (.hime)</option></select></div>
                  <div className="settings-row"><button onClick={handleExportSettings}>Export / copy settings</button><button onClick={handleImportSettings}>Import settings</button></div>
                </div>

                <div className="system-settings-card">
                  <h4>Workspace Trust & Security</h4>
                  <div className="settings-row"><label>Prompt before running project scripts</label><input type="checkbox" checked readOnly /></div>
                  <div className="settings-row"><label>Confirm destructive operations</label><input type="checkbox" checked={Boolean(settings.app_confirm_delete)} onChange={(e) => handleChange('app_confirm_delete', e.target.checked)} /></div>
                  <div className="settings-row"><label>Secrets redaction in AI/terminal context</label><input type="checkbox" checked readOnly /></div>
                  <p className="settings-hint">Permission model, persisted trust state, audit log storage, and redaction helpers require backend commands. Frontend prompts and read-only safety toggles are visible now.</p>
                </div>

                <div className="system-settings-card">
                  <h4>About, Release & Changelog</h4>
                  <p className="settings-hint">Hime Native IDE v1.0.0. Packaging metadata, auto-update, crash reports, portable/signing status, and release checklist automation depend on backend/build integration.</p>
                  <details><summary>Changelog UI</summary><ul><li>Frontend roadmap UI pass: search replace apply preview, editor polish, LSP actions, debugger, git, settings, performance, workspace, security, packaging placeholders.</li></ul></details>
                </div>
              </div>
            )}
          </div>
        </div>

        <div className="settings-footer">
          <button className="settings-button secondary" onClick={handleReset}>Reset to Defaults</button>
          <button className="settings-button primary" onClick={handleSave}>Save & Close</button>
        </div>
        {['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'].map(direction => (
          <div
            key={direction}
            className={`settings-resize-handle resize-${direction}`}
            title={`Resize ${direction.toUpperCase()}`}
            onMouseDown={(event) => startResize(event, direction)}
          />
        ))}
      </div>
  );

  if (standalone) return <div className="settings-window-root">{panel}</div>;

  return (
    <div className="settings-overlay" onClick={onClose}>
      {panel}
    </div>
  );
};

export default SettingsPanel;
