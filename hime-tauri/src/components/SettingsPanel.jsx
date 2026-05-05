import React, { useState, useEffect } from 'react';
import { invoke } from "@tauri-apps/api/core";
import './SettingsPanel.css';

const SettingsPanel = ({ isOpen, onClose, currentSettings, onSettingsChange }) => {
  const [settings, setSettings] = useState(currentSettings);
  const [availableThemes, setAvailableThemes] = useState([
    { value: 'darcula', label: 'Dark (Darcula)' },
    { value: 'light', label: 'Light' },
    { value: 'system', label: 'System' }
  ]);

  // Sync with external changes
  useEffect(() => {
    if (isOpen) {
      setSettings(currentSettings);
    }
  }, [isOpen, currentSettings]);

  const handleChange = (key, value) => {
    const newSettings = { ...settings, [key]: value };
    setSettings(newSettings);
    // Apply immediately for some settings
    if (key === 'font_size' || key === 'theme') {
      onSettingsChange(newSettings);
    }
  };

  const handleSave = async () => {
    try {
      if (window.__TAURI_INTERNALS__) {
        await invoke("save_settings", { settings });
      }
      onSettingsChange(settings);
      onClose();
    } catch (error) {
      console.error("Failed to save settings:", error);
      alert(`Error saving settings: ${error}`);
    }
  };

  const handleReset = () => {
    const defaultSettings = {
      theme: 'darcula',
      font_size: 13,
      last_project: '',
      nim_base_url: 'https://integrate.api.nvidia.com/v1',
      nim_model: 'meta/llama-3.1-70b-instruct',
      nim_api_key: '',
      nim_inline_enabled: false,
      nim_max_output_length: 512,
      nim_temperature: 0.2,
    };
    setSettings(defaultSettings);
  };

  if (!isOpen) return null;

  return (
    <div className="settings-overlay" onClick={onClose}>
      <div className="settings-panel" onClick={e => e.stopPropagation()}>
        <div className="settings-header">
          <h2>Settings</h2>
          <button className="settings-close" onClick={onClose}>×</button>
        </div>

        <div className="settings-content">
          {/* THEME SECTION */}
          <div className="settings-section">
            <h3>Appearance</h3>
            <div className="settings-row">
              <label>Theme</label>
              <select 
                value={settings.theme}
                onChange={(e) => handleChange('theme', e.target.value)}
              >
                {availableThemes.map(theme => (
                  <option key={theme.value} value={theme.value}>
                    {theme.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* FONT SECTION */}
          <div className="settings-section">
            <h3>Editor</h3>
            <div className="settings-row">
              <label>Font Size</label>
              <div className="font-size-controls">
                <button 
                  onClick={() => handleChange('font_size', Math.max(8, settings.font_size - 1))}
                >
                  -
                </button>
                <span className="font-size-value">{settings.font_size}px</span>
                <button 
                  onClick={() => handleChange('font_size', Math.min(32, settings.font_size + 1))}
                >
                  +
                </button>
              </div>
            </div>
          </div>

          {/* PROJECT SECTION */}
          <div className="settings-section">
            <h3>Project</h3>
            <div className="settings-row">
              <label>Project Root</label>
              <div className="project-root-row">
                <input 
                  type="text"
                  value={settings.last_project || '.'}
                  onChange={(e) => handleChange('last_project', e.target.value)}
                  placeholder="."
                />
                <button 
                  className="browser-button"
                  onClick={async () => {
                    if (window.__TAURI_INTERNALS__) {
                      const path = await invoke('open_file_picker');
                      if (path) handleChange('last_project', path);
                    }
                  }}
                >
                  Browse...
                </button>
              </div>
            </div>
            <p className="settings-hint">
              Restart required for project root changes to take effect
            </p>
          </div>

          {/* AI COPILOT SECTION */}
          <div className="settings-section">
            <h3>AI Copilot · NVIDIA NIM</h3>
            <div className="settings-row vertical">
              <label>NVIDIA API Key</label>
              <input
                type="password"
                value={settings.nim_api_key || ''}
                onChange={(e) => handleChange('nim_api_key', e.target.value)}
                placeholder="nvapi-..."
                autoComplete="off"
              />
            </div>
            <div className="settings-row vertical">
              <label>NIM Base URL</label>
              <input
                type="text"
                value={settings.nim_base_url || 'https://integrate.api.nvidia.com/v1'}
                onChange={(e) => handleChange('nim_base_url', e.target.value)}
                placeholder="https://integrate.api.nvidia.com/v1"
              />
            </div>
            <div className="settings-row vertical">
              <label>Default Model</label>
              <input
                type="text"
                value={settings.nim_model || 'meta/llama-3.1-70b-instruct'}
                onChange={(e) => handleChange('nim_model', e.target.value)}
                placeholder="meta/llama-3.1-70b-instruct"
              />
            </div>
            <div className="settings-row">
              <label>Inline Ghost Suggestions</label>
              <input
                type="checkbox"
                checked={Boolean(settings.nim_inline_enabled)}
                onChange={(e) => handleChange('nim_inline_enabled', e.target.checked)}
              />
            </div>
            <div className="settings-row">
              <label>Max Output Length</label>
              <input
                type="number"
                min="64"
                max="4096"
                value={settings.nim_max_output_length || 512}
                onChange={(e) => handleChange('nim_max_output_length', Number(e.target.value))}
              />
            </div>
            <div className="settings-row">
              <label>Temperature</label>
              <input
                type="number"
                min="0"
                max="2"
                step="0.1"
                value={settings.nim_temperature ?? 0.2}
                onChange={(e) => handleChange('nim_temperature', Number(e.target.value))}
              />
            </div>
            <p className="settings-hint">
              The key is saved in the app settings file and is only sent from the Tauri backend to NVIDIA NIM.
            </p>
          </div>
        </div>

        <div className="settings-footer">
          <button className="settings-button secondary" onClick={handleReset}>
            Reset to Defaults
          </button>
          <button className="settings-button primary" onClick={handleSave}>
            Save & Close
          </button>
        </div>
      </div>
    </div>
  );
};

export default SettingsPanel;
