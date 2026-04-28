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
      last_project: ''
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
