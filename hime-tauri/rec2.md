# Top Menu (Tool Strip) Implementation Guide

**For the dumb AI:** This document provides COMPLETE, step-by-step instructions to implement each tool strip feature. Copy-paste the code exactly as shown.

---

## CURRENT STATE

The tool strip is in `App.jsx` around line 290:
```jsx
<div className="tool-strip">
  <div className="tool-strip-icon active" title="Explorer">📁</div>
  <div className="tool-strip-icon" onClick={() => setIsPaletteOpen(true)} title="Search Files (Ctrl+P)">🔍</div>
  <div className="tool-strip-icon" onClick={() => editorRef.current?.focus() || editorRef.current?.trigger('anyString', 'actions.find')} title="Find (Ctrl+F)">🔎</div>
  <div className="tool-strip-icon" onClick={() => editorRef.current?.focus() || editorRef.current?.trigger('anyString', 'editor.action.startFindReplaceAction')} title="Replace (Ctrl+H)">♻️</div>
  <div style={{ flex: 1 }}></div>
  <div className="tool-strip-icon" style={{ color: 'var(--disabled-text)' }}>⚙️</div>
</div>
```

**What's broken:**
1. Explorer icon - ONLY visually active, doesn't toggle sidebar
2. Find icon - Monaco trigger string is WRONG
3. Replace icon - Monaco trigger string is WRONG
4. Settings icon - Does NOTHING

---

## FEATURE 1: Explorer Toggle (Sidebar Show/Hide)

### What it should do
- Click 📁 icon toggles sidebar visibility
- Sidebar collapses to 0 width (or minimal width)
- Resizer handle should also hide when collapsed
- Click again to restore previous width

### Implementation Steps

#### Step 1: Add sidebar state
In `App.jsx`, find the state declarations (around line 200). ADD:
```jsx
// ADD THIS after other useState hooks
const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
const [lastSidebarWidth, setLastSidebarWidth] = useState(250); // Remember width when collapsed
```

#### Step 2: Update sidebar width logic
Find this code (around line 204-206):
```jsx
const [sidebarWidth, setSidebarWidth] = useState(250);
const [terminalHeight, setTerminalHeight] = useState(200);
```
REPLACE with:
```jsx
const [sidebarWidth, setSidebarWidth] = useState(250);
const [terminalHeight, setTerminalHeight] = useState(200);

// Derived sidebar width that respects collapsed state
const effectiveSidebarWidth = sidebarCollapsed ? 0 : sidebarWidth;
```

#### Step 3: Update ide-container style
Find the return statement with `<div className="ide-container"` (around line 298). CHANGE:
```jsx
// FROM:
<div className="ide-container" style={{
  '--sidebar-width': `${sidebarWidth}px`,
  '--terminal-height': `${terminalHeight}px`
}}>

// TO:
<div className="ide-container" style={{
  '--sidebar-width': `${effectiveSidebarWidth}px`,
  '--terminal-height': `${terminalHeight}px`
}}>
```

#### Step 4: Make Explorer icon functional
Find the tool-strip section (around line 305). CHANGE:
```jsx
// FROM:
<div className="tool-strip-icon active" title="Explorer">📁</div>

// TO:
<div 
  className="tool-strip-icon active" 
  title="Toggle Explorer (Ctrl+B)"
  onClick={() => {
    if (sidebarCollapsed) {
      setSidebarWidth(lastSidebarWidth);
      setSidebarCollapsed(false);
    } else {
      setLastSidebarWidth(sidebarWidth);
      setSidebarCollapsed(true);
    }
  }}
>
  📁
</div>
```

#### Step 5: Hide resizer when collapsed
In `App.css`, find `.resizer-h` (around line 102). ADD:
```css
.resizer-h {
  position: absolute;
  top: 0;
  right: -3px;
  width: 6px;
  height: 100%;
  cursor: col-resize;
  z-index: 1000;
  transition: background-color 0.2s;
  /* ADD THIS: */
  display: none;
}

.sidebar:hover .resizer-h,
.sidebar.resizable .resizer-h {
  display: block;
}

/* Also add this class to sidebar */
.sidebar {
  /* existing styles */
  transition: width 0.15s ease, opacity 0.15s ease;
  opacity: 1;
}

.sidebar.collapsed {
  opacity: 0;
  overflow: hidden;
}
```

Then in `App.jsx`, find the sidebar div (around line 327). CHANGE:
```jsx
// FROM:
<div className="sidebar">

// TO:
<div 
  className={`sidebar ${sidebarCollapsed ? 'collapsed' : 'resizable'}`}
  style={{ overflowY: sidebarCollapsed ? 'hidden' : 'auto' }}
>
```

#### Step 6: Add keyboard shortcut
Find the useEffect for global key down (around line 230). ADD:
```jsx
const handleGlobalKeyDown = (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === 'p') {
    e.preventDefault();
    setIsPaletteOpen(prev => !prev);
  }
  // ADD THIS:
  if ((e.ctrlKey || e.metaKey) && e.key === 'b') {
    e.preventDefault();
    if (sidebarCollapsed) {
      setSidebarWidth(lastSidebarWidth);
      setSidebarCollapsed(false);
    } else {
      setLastSidebarWidth(sidebarWidth);
      setSidebarCollapsed(true);
    }
  }
};
```

#### Step 7: Fix tool strip icon active state
Add CSS to show which tool is active:
```css
.tool-strip-icon {
  /* existing styles */
}

.tool-strip-icon.active {
  color: var(--accent-color) !important;
  background-color: rgba(53, 116, 240, 0.1);
}

.tool-strip-icon:not(.active):hover {
  color: var(--text-color);
  background-color: var(--sidebar-hover);
}
```

#### Step 8: Update Explorer icon active state
In App.jsx, the Explorer icon should be active when sidebar is visible:
```jsx
<div 
  className={`tool-strip-icon ${!sidebarCollapsed ? 'active' : ''}`}
  title="Toggle Explorer (Ctrl+B)"
  onClick={() => {
    if (sidebarCollapsed) {
      setSidebarWidth(lastSidebarWidth);
      setSidebarCollapsed(false);
    } else {
      setLastSidebarWidth(sidebarWidth);
      setSidebarCollapsed(true);
    }
  }}
>
  📁
</div>
```

---

## FEATURE 2: Find in File (Ctrl+F)

### What it should do
- Open Monaco's native Find widget
- Ctrl+F should trigger it
- Arrow keys navigate matches
- Enter jumps to next match
- Escape closes it

### Implementation Steps

#### Step 1: Add Find state
Add to App.jsx state (around line 200):
```jsx
const [findIsOpen, setFindIsOpen] = useState(false);
```

#### Step 2: Add keyboard shortcut
Update the global key down handler (around line 230). ADD:
```jsx
const handleGlobalKeyDown = (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === 'p') {
    e.preventDefault();
    setIsPaletteOpen(prev => !prev);
  }
  if ((e.ctrlKey || e.metaKey) && e.key === 'b') {
    e.preventDefault();
    // ... existing sidebar toggle
  }
  // ADD THIS:
  if ((e.ctrlKey || e.metaKey) && e.key === 'f') {
    e.preventDefault();
    if (editorRef.current) {
      editorRef.current.focus();
      editorRef.current.trigger(' editor', 'actions.find');
      setFindIsOpen(true);
    }
  }
  // Close find with Escape
  if (e.key === 'Escape' && findIsOpen) {
    e.preventDefault();
    editorRef.current?.trigger('editor', 'closeFindWidget');
    setFindIsOpen(false);
  }
};
```

#### Step 3: Fix the Find icon trigger
Find the Find icon in tool-strip (around line 308). CHANGE:
```jsx
// FROM:
<div className="tool-strip-icon" onClick={() => editorRef.current?.focus() || editorRef.current?.trigger('anyString', 'actions.find')} title="Find (Ctrl+F)">🔎</div>

// TO:
<div 
  className={`tool-strip-icon ${findIsOpen ? 'active' : ''}`}
  onClick={() => {
    if (editorRef.current) {
      editorRef.current.focus();
      editorRef.current.trigger('editor', 'actions.find');
      setFindIsOpen(true);
    }
  }}
  title="Find (Ctrl+F)"
>
  🔎
</div>
```

#### Step 4: Listen for Find widget close
Add to `handleEditorDidMount` (around line 250):
```jsx
const handleEditorDidMount = (editor, monaco) => {
  editorRef.current = editor;
  monacoRef.current = monaco;

  // Listen for find widget close
  editor.onDidDisposeFindWidget(() => {
    setFindIsOpen(false);
  });

  // ... rest of existing code
};
```

#### Step 5: Verify Monaco commands
Monaco Editor's actual command IDs are:
- Open Find: `actions.find`
- Close Find: `closeFindWidget`
- Find Next: `editor.action.nextMatchFindAction`
- Find Previous: `editor.action.previousMatchFindAction`

The correct trigger syntax is:
```js
editor.trigger('keyboard', 'actions.find');  // OR
editor.trigger('editor', 'actions.find');    // Both work
```

---

## FEATURE 3: Replace (Ctrl+H)

### What it should do
- Open Monaco's native Replace widget
- Ctrl+H should trigger it
- Shows find and replace inputs
- Works with find matches

### Implementation Steps

#### Step 1: Add Replace state
Add to App.jsx state:
```jsx
const [replaceIsOpen, setReplaceIsOpen] = useState(false);
```

#### Step 2: Add keyboard shortcut
Update the global key down handler. ADD:
```jsx
if ((e.ctrlKey || e.metaKey) && e.key === 'h') {
  e.preventDefault();
  if (editorRef.current) {
    editorRef.current.focus();
    editorRef.current.trigger('editor', 'editor.action.startFindReplaceAction');
    setReplaceIsOpen(true);
  }
}
```

#### Step 3: Fix the Replace icon trigger
Find the Replace icon in tool-strip. CHANGE:
```jsx
// FROM:
<div className="tool-strip-icon" onClick={() => editorRef.current?.focus() || editorRef.current?.trigger('anyString', 'editor.action.startFindReplaceAction')} title="Replace (Ctrl+H)">♻️</div>

// TO:
<div 
  className={`tool-strip-icon ${replaceIsOpen ? 'active' : ''}`}
  onClick={() => {
    if (editorRef.current) {
      editorRef.current.focus();
      editorRef.current.trigger('editor', 'editor.action.startFindReplaceAction');
      setReplaceIsOpen(true);
    }
  }}
  title="Replace (Ctrl+H)"
>
  ♻️
</div>
```

#### Step 4: Listen for Replace widget close
Add to `handleEditorDidMount`:
```jsx
editor.onDidDisposeReplaceWidget(() => {
  setReplaceIsOpen(false);
});
```

#### Step 5: Close on Escape
Update global key down handler:
```jsx
if (e.key === 'Escape') {
  if (replaceIsOpen) {
    e.preventDefault();
    editorRef.current?.trigger('editor', 'closeFindWidget');
    setReplaceIsOpen(false);
  }
  if (findIsOpen) {
    e.preventDefault();
    editorRef.current?.trigger('editor', 'closeFindWidget');
    setFindIsOpen(false);
  }
  if (isPaletteOpen) {
    setIsPaletteOpen(false);
  }
}
```

---

## FEATURE 4: Settings Panel

### What it should do
- Click ⚙️ opens a settings modal/panel
- Settings include: Theme (Dark/Light/System), Font Size, Project Root
- Settings persist using existing `save_settings`/`load_settings` commands
- Settings apply immediately

### Implementation Steps

#### Step 1: Create Settings Component
Create new file: `src/components/SettingsPanel.jsx`

**COPY EVERYTHING BELOW INTO THIS NEW FILE:**

```jsx
import React, { useState, useEffect } from 'react';
import { invoke } from "@tauri-apps/api/core";
import './SettingsPanel.css';

const SettingsPanel = ({ isOpen, onClose, currentSettings, onSettingsChange }) => {
  const [settings, setSettings] = useState(currentSettings);
  const [availableThemes, setAvailableThemes] = useState(['darcula', 'light', 'system']);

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
    if (key === 'font_size') {
      onSettingsChange(newSettings);
    }
  };

  const handleSave = async () => {
    try {
      await invoke("save_settings", { settings });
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
                  <option key={theme} value={theme}>
                    {theme.charAt(0).toUpperCase() + theme.slice(1)}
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
                    // TODO: Add file picker
                    const path = await invoke('open_file_picker');
                    if (path) handleChange('last_project', path);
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
```

#### Step 2: Create SettingsPanel.css
Create new file: `src/components/SettingsPanel.css`

**COPY EVERYTHING BELOW INTO THIS NEW FILE:**

```css
.settings-overlay {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background: rgba(0, 0, 0, 0.5);
  backdrop-filter: blur(2px);
  display: flex;
  justify-content: center;
  align-items: center;
  z-index: 2000;
  animation: fadeIn 0.15s ease-out;
}

@keyframes fadeIn {
  from { opacity: 0; }
  to { opacity: 1; }
}

.settings-panel {
  background: var(--header-bg);
  border: 1px solid var(--border-color);
  border-radius: 8px;
  width: 500px;
  max-width: 90vw;
  max-height: 80vh;
  overflow-y: auto;
  box-shadow: 0 10px 40px rgba(0,0,0,0.5);
  animation: slideUp 0.15s ease-out;
}

@keyframes slideUp {
  from { transform: translateY(20px); opacity: 0; }
  to { transform: translateY(0); opacity: 1; }
}

.settings-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 12px 16px;
  border-bottom: 1px solid var(--border-color);
}

.settings-header h2 {
  margin: 0;
  font-size: 16px;
  font-weight: 600;
  color: var(--text-color);
}

.settings-close {
  background: none;
  border: none;
  color: var(--disabled-text);
  font-size: 20px;
  cursor: pointer;
  padding: 4px 8px;
  border-radius: 4px;
  line-height: 1;
}

.settings-close:hover {
  color: var(--text-color);
  background: var(--sidebar-hover);
}

.settings-content {
  padding: 16px;
}

.settings-section {
  margin-bottom: 20px;
}

.settings-section h3 {
  margin: 0 0 12px 0;
  font-size: 13px;
  font-weight: 600;
  color: var(--text-color);
  text-transform: uppercase;
  letter-spacing: 0.5px;
}

.settings-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 8px 0;
  border-bottom: 1px solid transparent;
}

.settings-row:hover {
  border-bottom-color: var(--border-color);
}

.settings-row label {
  font-size: 13px;
  color: var(--text-color);
  cursor: pointer;
}

.settings-row select,
.settings-row input[type="text"] {
  background: var(--window-bg);
  border: 1px solid var(--border-color);
  color: var(--text-color);
  font-size: 13px;
  padding: 6px 10px;
  border-radius: 4px;
  outline: none;
  transition: border-color 0.15s;
  width: 180px;
}

.settings-row select:focus,
.settings-row input[type="text"]:focus {
  border-color: var(--accent-color);
}

.font-size-controls {
  display: flex;
  align-items: center;
  gap: 12px;
}

.font-size-controls button {
  width: 28px;
  height: 28px;
  background: var(--window-bg);
  border: 1px solid var(--border-color);
  color: var(--text-color);
  font-size: 16px;
  cursor: pointer;
  border-radius: 4px;
}

.font-size-controls button:hover {
  background: var(--sidebar-hover);
  border-color: var(--accent-color);
}

.font-size-value {
  min-width: 40px;
  text-align: center;
  font-weight: 600;
  color: var(--text-color);
}

.project-root-row {
  display: flex;
  gap: 8px;
  width: 100%;
}

.project-root-row input[type="text"] {
  flex: 1;
  width: auto;
}

.browser-button {
  padding: 6px 12px;
  background: var(--accent-color);
  color: white;
  border: none;
  border-radius: 4px;
  font-size: 12px;
  cursor: pointer;
  white-space: nowrap;
}

.browser-button:hover {
  background: #2a5db0;
}

.settings-hint {
  font-size: 11px;
  color: var(--disabled-text);
  margin: 8px 0 0 0;
  padding-left: 4px;
}

.settings-footer {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  padding: 12px 16px;
  border-top: 1px solid var(--border-color);
}

.settings-button {
  padding: 8px 16px;
  border: none;
  border-radius: 4px;
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  transition: background-color 0.15s;
}

.settings-button.primary {
  background: var(--accent-color);
  color: white;
}

.settings-button.primary:hover {
  background: #2a5db0;
}

.settings-button.secondary {
  background: var(--window-bg);
  color: var(--text-color);
  border: 1px solid var(--border-color);
}

.settings-button.secondary:hover {
  background: var(--sidebar-hover);
}
```

#### Step 3: Add Settings state to App.jsx
In App.jsx, add state near other useState hooks (around line 200):
```jsx
const [isSettingsOpen, setIsSettingsOpen] = useState(false);
const [settings, setSettings] = useState({
  theme: 'darcula',
  font_size: 13,
  last_project: ''
});
```

#### Step 4: Load settings on startup
Add useEffect to load settings when app starts (around line 210):
```jsx
// Load settings on mount
useEffect(() => {
  async function loadAppSettings() {
    try {
      if (window.__TAURI_INTERNALS__) {
        const loadedSettings = await invoke("load_settings");
        setSettings(loadedSettings);
        
        // Apply font size to editor if already mounted
        if (loadedSettings.font_size && editorRef.current) {
          editorRef.current.updateOptions({
            fontSize: loadedSettings.font_size
          });
        }
      }
    } catch (error) {
      console.error("Failed to load settings:", error);
    }
  }
  loadAppSettings();
}, []);
```

#### Step 5: Add settings change handler
Add this function in App.jsx:
```jsx
const handleSettingsChange = (newSettings) => {
  setSettings(newSettings);
  
  // Apply font size immediately
  if (newSettings.font_size && editorRef.current) {
    editorRef.current.updateOptions({
      fontSize: newSettings.font_size
    });
  }
  
  // TODO: Apply theme changes
  // This requires adding theme classes to body or updating CSS variables
};
```

#### Step 6: Make Settings icon functional
Find the Settings icon in tool-strip. CHANGE:
```jsx
// FROM:
<div style={{ flex: 1 }}></div>
<div className="tool-strip-icon" style={{ color: 'var(--disabled-text)' }}>⚙️</div>

// TO:
<div style={{ flex: 1 }}></div>
<div 
  className={`tool-strip-icon ${isSettingsOpen ? 'active' : ''}`}
  onClick={() => setIsSettingsOpen(true)}
  title="Settings (Ctrl+,)"
>
  ⚙️
</div>
```

#### Step 7: Add keyboard shortcut for Settings
Update the global key down handler:
```jsx
if ((e.ctrlKey || e.metaKey) && e.key === ',') {
  e.preventDefault();
  setIsSettingsOpen(true);
}
```

#### Step 8: Import and render SettingsPanel
At top of App.jsx, add import:
```jsx
import SettingsPanel from "./components/SettingsPanel";
```

Find the return statement, add SettingsPanel before CommandPalette:
```jsx
return (
  <div className="ide-container" style={{
    '--sidebar-width': `${effectiveSidebarWidth}px`,
    '--terminal-height': `${terminalHeight}px`
  }}>
    <SettingsPanel
      isOpen={isSettingsOpen}
      onClose={() => setIsSettingsOpen(false)}
      currentSettings={settings}
      onSettingsChange={handleSettingsChange}
    />
    
    <CommandPalette
      isOpen={isPaletteOpen}
      onClose={() => setIsPaletteOpen(false)}
      files={flattenedFiles}
      onSelect={handleFileClick}
    />
    
    {/* ... rest of JSX */}
```

#### Step 9: Add Rust command for file picker
In `src-tauri/src/lib.rs`, add:
```rust
#[tauri::command]
async fn open_file_picker() -> Result<String, String> {
    use tauri::api::dialog::FileDialogBuilder;
    
    FileDialogBuilder::new()
        .set_title("Select Project Root")
        .pick_folder()
        .path()
        .map(|p| p.to_string_lossy().into_owned())
        .map_err(|e| e.to_string())
}
```

Add to invoke_handler in `run()`:
```rust
invoke_handler(tauri::generate_handler![
    // ... existing commands
    open_file_picker,
])
```

---

## FEATURE 5: Theme Switching

### What it should do
- Switch between Dark (Darcula), Light, and System themes
- Update CSS variables for each theme
- Apply to entire IDE including Monaco editor

### Implementation Steps

#### Step 1: Define theme CSS variables
In `App.css`, EXPAND the :root section:
```css
:root {
  /* ===== DARCOLA (Dark) Theme ===== */
  --window-bg: #1E1F22;
  --secondary-bg: #1E1F22;
  --header-bg: #2B2D30;
  --tool-strip-bg: #1E1F22;
  --border-color: #393B40;
  --text-color: #DFE1E5;
  --disabled-text: #6F737A;
  --accent-color: #3574F0;
  --editor-bg: #2B2D30;
  --editor-fg: #BCBEC4;
  --line-highlight: #323438;
  --selection-bg: #2E436E;
  --sidebar-hover: #2E3135;
  --tab-inactive: #1E1F22;
  --tab-selected: #2B2D30;
}

/* Light Theme */
[data-theme="light"] {
  --window-bg: #FFFFFF;
  --secondary-bg: #F5F5F5;
  --header-bg: #E8E8E8;
  --tool-strip-bg: #F5F5F5;
  --border-color: #D9D9D9;
  --text-color: #24292E;
  --disabled-text: #6E7681;
  --accent-color: #0969DA;
  --editor-bg: #FFFFFF;
  --editor-fg: #24292E;
  --line-highlight: #F1F3F5;
  --selection-bg: #0366D6;
  --sidebar-hover: #E8E8E8;
  --tab-inactive: #F5F5F5;
  --tab-selected: #FFFFFF;
}

/* System Theme - will inherit from OS */
[data-theme="system"] {
  /* Use prefers-color-scheme */
  --window-bg: #1E1F22;
  --text-color: #DFE1E5;
}

@media (prefers-color-scheme: light) {
  [data-theme="system"] {
    --window-bg: #FFFFFF;
    --text-color: #24292E;
    /* ... all light theme variables */
  }
}
```

Also update body and #root:
```css
body {
  margin: 0;
  display: flex;
  place-items: center;
  min-width: 320px;
  min-height: 100vh;
  overflow: hidden;
  color: var(--text-color);
  background-color: var(--window-bg);
}

#root {
  width: 100vw;
  height: 100vh;
  display: flex;
  flex-direction: column;
  color: var(--text-color);
  background-color: var(--window-bg);
}
```

#### Step 2: Update Monaco theme based on settings
In `handleSettingsChange` function in App.jsx, ADD:
```jsx
const handleSettingsChange = (newSettings) => {
  setSettings(newSettings);
  
  // Apply font size immediately
  if (newSettings.font_size && editorRef.current) {
    editorRef.current.updateOptions({
      fontSize: newSettings.font_size
    });
  }
  
  // Apply theme immediately
  if (newSettings.theme && editorRef.current) {
    let monacoTheme = 'vs-dark';
    if (newSettings.theme === 'light') {
      monacoTheme = 'vs-light';
    } else if (newSettings.theme === 'system') {
      const isDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
      monacoTheme = isDark ? 'vs-dark' : 'vs-light';
    }
    
    // Change body theme attribute
    document.body.setAttribute('data-theme', newSettings.theme);
    
    // Update Monaco theme
    monacoRef.current?.editor.setTheme(monacoTheme);
  }
};
```

#### Step 3: Initialize theme on mount
In `handleEditorDidMount`, ADD after editor is set:
```jsx
const handleEditorDidMount = (editor, monaco) => {
  editorRef.current = editor;
  monacoRef.current = monaco;

  // Set theme based on current settings
  let monacoTheme = 'vs-dark';
  if (settings.theme === 'light') {
    monacoTheme = 'vs-light';
  } else if (settings.theme === 'system') {
    const isDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    monacoTheme = isDark ? 'vs-dark' : 'vs-light';
  }
  document.body.setAttribute('data-theme', settings.theme);
  editor.setTheme(monacoTheme);

  // ... rest of existing code
};
```

#### Step 4: Add theme switch to SettingsPanel
In `SettingsPanel.jsx`, UPDATE the theme select options:
```jsx
const availableThemes = [
  { value: 'darcula', label: 'Dark (Darcula)' },
  { value: 'light', label: 'Light' },
  { value: 'system', label: 'System' }
];

// In the select element:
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
```

---

## FEATURE 6: Keyboard Shortcuts Display

### What it should do
- Show available keyboard shortcuts in a tooltip or modal
- Ctrl+K Ctrl+S to open shortcuts list
- Searchable list of all commands

### Implementation Steps

#### Step 1: Create keyboard shortcuts data
Create new file: `src/keybindings.js`

```jsx
// src/keybindings.js
export const keybindings = [
  {
    category: 'File',
    shortcuts: [
      { keys: 'Ctrl+N', description: 'New File', implemented: false },
      { keys: 'Ctrl+O', description: 'Open File', implemented: false },
      { keys: 'Ctrl+S', description: 'Save', implemented: true },
      { keys: 'Ctrl+Shift+S', description: 'Save As', implemented: false },
    ]
  },
  {
    category: 'Edit',
    shortcuts: [
      { keys: 'Ctrl+Z', description: 'Undo', implemented: true },
      { keys: 'Ctrl+Y', description: 'Redo', implemented: true },
      { keys: 'Ctrl+F', description: 'Find', implemented: true },
      { keys: 'Ctrl+H', description: 'Replace', implemented: true },
      { keys: 'Ctrl+/', description: 'Toggle Line Comment', implemented: true },
    ]
  },
  {
    category: 'View',
    shortcuts: [
      { keys: 'Ctrl+B', description: 'Toggle Sidebar', implemented: true },
      { keys: 'Ctrl+P', description: 'Search Files', implemented: true },
      { keys: 'Ctrl+\`' , description: 'Toggle Terminal', implemented: false },
      { keys: 'Ctrl+Shift+P', description: 'Command Palette', implemented: false },
    ]
  },
  {
    category: 'Settings',
    shortcuts: [
      { keys: 'Ctrl+,', description: 'Open Settings', implemented: true },
      { keys: 'Ctrl+K Ctrl+S', description: 'Open Keyboard Shortcuts', implemented: false },
    ]
  }
];

export default keybindings;
```

#### Step 2: Create KeyboardShortcutsPanel
Create: `src/components/KeyboardShortcutsPanel.jsx`

```jsx
import React, { useState } from 'react';
import keybindings from '../keybindings';
import './KeyboardShortcutsPanel.css';

const KeyboardShortcutsPanel = ({ isOpen, onClose }) => {
  const [searchQuery, setSearchQuery] = useState('');

  const filtered = keybindings
    .map(category => ({
      ...category,
      shortcuts: category.shortcuts.filter(s => 
        s.description.toLowerCase().includes(searchQuery.toLowerCase()) ||
        s.keys.toLowerCase().includes(searchQuery.toLowerCase())
      )
    }))
    .filter(category => category.shortcuts.length > 0);

  const totalShortcuts = filtered.reduce((sum, cat) => sum + cat.shortcuts.length, 0);

  if (!isOpen) return null;

  return (
    <div className="shortcuts-overlay" onClick={onClose}>
      <div className="shortcuts-panel" onClick={e => e.stopPropagation()}>
        <div className="shortcuts-header">
          <h2>Keyboard Shortcuts</h2>
          <input
            type="text"
            placeholder="Search shortcuts..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="shortcuts-search"
          />
          <button className="shortcuts-close" onClick={onClose}>×</button>
        </div>

        <div className="shortcuts-content">
          {filtered.length === 0 ? (
            <p className="shortcuts-empty">No shortcuts found</p>
          ) : (
            <table className="shortcuts-table">
              <tbody>
                {filtered.map(category => (
                  <React.Fragment key={category.category}>
                    <tr className="shortcuts-category">
                      <td colSpan={2}>
                        <h3>{category.category}</h3>
                      </td>
                    </tr>
                    {category.shortcuts.map(shortcut => (
                      <tr key={shortcut.keys} className="shortcuts-row">
                        <td className="shortcuts-keys">
                          <kbd>{shortcut.keys.split('+').map(k => <span key={k}>{k}</span>)}</kbd>
                        </td>
                        <td className="shortcuts-desc">{shortcut.description}</td>
                      </tr>
                    ))}
                  </React.Fragment>
                ))}
              </tbody>
            </table>
          )}
        </div>

        <div className="shortcuts-footer">
          <span>{totalShortcuts} shortcuts</span>
          <button className="shortcuts-button" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
};

export default KeyboardShortcutsPanel;
```

Create: `src/components/KeyboardShortcutsPanel.css`

```css
.shortcuts-overlay {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  background: rgba(0, 0, 0, 0.6);
  backdrop-filter: blur(2px);
  display: flex;
  justify-content: center;
  align-items: center;
  z-index: 2000;
}

.shortcuts-panel {
  background: var(--header-bg);
  border: 1px solid var(--border-color);
  border-radius: 8px;
  width: 700px;
  max-width: 90vw;
  max-height: 80vh;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  box-shadow: 0 10px 40px rgba(0,0,0,0.5);
}

.shortcuts-header {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 16px;
  border-bottom: 1px solid var(--border-color);
}

.shortcuts-header h2 {
  margin: 0;
  font-size: 16px;
  font-weight: 600;
  color: var(--text-color);
  flex: 1;
}

.shortcuts-search {
  flex: 1;
  max-width: 300px;
  padding: 6px 12px;
  background: var(--window-bg);
  border: 1px solid var(--border-color);
  color: var(--text-color);
  font-size: 13px;
  border-radius: 4px;
  outline: none;
}

.shortcuts-search::placeholder {
  color: var(--disabled-text);
}

.shortcuts-close {
  background: none;
  border: none;
  color: var(--disabled-text);
  font-size: 20px;
  cursor: pointer;
  padding: 4px;
  line-height: 1;
}

.shortcuts-close:hover {
  color: var(--text-color);
}

.shortcuts-content {
  padding: 0;
  overflow-y: auto;
  flex: 1;
}

.shortcuts-empty {
  text-align: center;
  padding: 40px 20px;
  color: var(--disabled-text);
  margin: 0;
}

.shortcuts-table {
  width: 100%;
  border-collapse: collapse;
}

.shortcuts-category h3 {
  margin: 0;
  padding: 8px 16px;
  font-size: 11px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.5px;
  color: var(--disabled-text);
  background: var(--window-bg);
  text-align: left;
  border-bottom: 1px solid var(--border-color);
}

.shortcuts-row {
  padding: 6px 16px;
  border-bottom: 1px solid transparent;
}

.shortcuts-row:hover {
  border-bottom-color: var(--border-color);
  background: rgba(255,255,255,0.02);
}

.shortcuts-keys {
  width: 200px;
  min-width: 200px;
  font-family: monospace;
  font-size: 12px;
}

.shortcuts-keys kbd {
  display: inline-flex;
  gap: 4px;
  padding: 2px 6px;
  background: var(--window-bg);
  border: 1px solid var(--border-color);
  border-radius: 3px;
  font-family: inherit;
  font-size: 11px;
  font-weight: 600;
  color: var(--text-color);
}

.shortcuts-keys kbd span:first-child {
  border-right: 1px solid var(--border-color);
  padding-right: 6px;
  margin-right: 4px;
}

.shortcuts-desc {
  color: var(--text-color);
  font-size: 13px;
}

.shortcuts-row.implemented-false .shortcuts-desc::after {
  content: ' (Not implemented)';
  color: var(--disabled-text);
  font-style: italic;
}

.shortcuts-footer {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 8px 16px;
  border-top: 1px solid var(--border-color);
  background: var(--header-bg);
}

.shortcuts-footer span {
  color: var(--disabled-text);
  font-size: 12px;
}

.shortcuts-button {
  padding: 6px 12px;
  background: var(--accent-color);
  color: white;
  border: none;
  border-radius: 4px;
  font-size: 12px;
  cursor: pointer;
}

.shortcuts-button:hover {
  background: #2a5db0;
}
```

#### Step 3: Add to App.jsx
Import and state:
```jsx
import KeyboardShortcutsPanel from "./components/KeyboardShortcutsPanel";

// Add state
const [isShortcutsOpen, setIsShortcutsOpen] = useState(false);
```

Render in return:
```jsx
<KeyboardShortcutsPanel
  isOpen={isShortcutsOpen}
  onClose={() => setIsShortcutsOpen(false)}
/>
```

Add keyboard shortcut:
```jsx
const handleGlobalKeyDown = (e) => {
  // ... existing shortcuts
  
  // Ctrl+K then Ctrl+S for shortcuts
  if (e.ctrlKey || e.metaKey) {
    if (e.key === 'k') {
      // Start listening for S
      const timer = setTimeout(() => {
        setIsPaletteOpen(true); // Fallback to file search
      }, 500);
      const handleKeyUp = (e2) => {
        clearTimeout(timer);
        if (e2.ctrlKey || e2.metaKey) {
          if (e2.key === 's' || e2.key === 'S') {
            e2.preventDefault();
            setIsShortcutsOpen(true);
          }
        }
        document.removeEventListener('keyup', handleKeyUp);
      };
      document.addEventListener('keyup', handleKeyUp);
    }
  }
};

// Cleanup listener on unmount
useEffect(() => {
  return () => {
    document.removeEventListener('keyup', handleKeyUp);
  };
}, []);
```

---

## FEATURE 7: New File/Folder Buttons in Toolbar

The New File (📄+) and New Folder (📁+) buttons are currently in the sidebar header. They should ALSO be in the tool strip for discoverability.

### Implementation Steps

#### Step 1: Add icons to tool strip
In App.jsx, find tool-strip section (around line 305). CHANGE:
```jsx
<div className="tool-strip">
  <div className={`tool-strip-icon ${!sidebarCollapsed ? 'active' : ''}`} title="Toggle Explorer (Ctrl+B)" onClick={/* ... */}>📁</div>
  <div className="tool-strip-icon" onClick={() => setIsPaletteOpen(true)} title="Search Files (Ctrl+P)">🔍</div>
  
  {/* ADD THESE TWO: */}
  <div className="tool-strip-icon" onClick={() => handleNewFile(".")} title="New File (Ctrl+N)">📄</div>
  <div className="tool-strip-icon" onClick={() => handleNewFolder(".")} title="New Folder">📁</div>
  
  <div className={`tool-strip-icon ${findIsOpen ? 'active' : ''}`} onClick={/* ... */}>🔎</div>
  <div className={`tool-strip-icon ${replaceIsOpen ? 'active' : ''}`} onClick={/* ... */}>♻️</div>
  
  <div style={{ flex: 1 }}></div>
  <div className={`tool-strip-icon ${isSettingsOpen ? 'active' : ''}`} onClick={() => setIsSettingsOpen(true)}>⚙️</div>
</div>
```

#### Step 2: Add keyboard shortcuts
In global key down handler, ADD:
```jsx
if ((e.ctrlKey || e.metaKey) && e.key === 'n') {
  e.preventDefault();
  handleNewFile(".");
}

// Note: Ctrl+Shift+N for folder (Shift+N might conflict)
if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key === 'N') {
  e.preventDefault();
  handleNewFolder(".");
}
```

Update keybindings.js:
```js
{
  category: 'File',
  shortcuts: [
    { keys: 'Ctrl+N', description: 'New File', implemented: true },
    { keys: 'Ctrl+Shift+N', description: 'New Folder', implemented: true },
    // ...
  ]
}
```

---

## FEATURE 8: Drag and Drop for Files

### What it should do
- Drag files from file explorer to editor to open them
- Drop files from OS into the IDE to open them

### Implementation Steps

#### Step 1: Add drag and drop to TreeItem
In `App.jsx`, find TreeItem component. ADD drag handlers:
```jsx
const TreeItem = ({ item, onFileClick, activePath, onDelete, onRename, onNewFile, onNewFolder }) => {
  const [isOpen, setIsOpen] = useState(false);
  const [isHovered, setIsHovered] = useState(false);
  const isDirectory = item.type === "directory";

  const handleClick = () => {
    if (isDirectory) {
      setIsOpen(!isOpen);
    } else {
      onFileClick(item.path);
    }
  };

  const handleDragStart = (e) => {
    if (item.type === 'file') {
      e.dataTransfer.setData('text/plain', item.path);
      e.dataTransfer.effectAllowed = 'copy';
    }
  };

  const handleDragOver = (e) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  };

  return (
    <div 
      draggable={item.type === 'file'}
      onDragStart={handleDragStart}
      style={{ marginLeft: "10px" }}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
    >
      <div 
        onClick={handleClick}
        onDrop={(e) => {
          e.preventDefault();
          const path = e.dataTransfer.getData('text/plain');
          if (path) onFileClick(path);
        }}
        onDragOver={handleDragOver}
        style={{
          padding: "4px 8px",
          fontSize: "12px",
          color: "var(--text-color)",
          cursor: "pointer",
          backgroundColor: activePath === item.path ? "var(--sidebar-hover)" : "transparent",
          display: "flex",
          alignItems: "center",
          whiteSpace: "nowrap",
          overflow: "hidden",
        }}
      >
        {/* ... existing content */}
      </div>
      {/* ... rest of component */}
    </div>
  );
};
```

#### Step 2: Add drop zone to editor area
In `App.jsx`, find editor-area div. CHANGE:
```jsx
<div 
  className="editor-area"
  onDrop={(e) => {
    e.preventDefault();
    const path = e.dataTransfer.getData('text/plain');
    if (path) handleFileClick(path);
  }}
  onDragOver={(e) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  }}
>
  {/* existing content */}
</div>
```

#### Step 3: Style for drag feedback
In `App.css`, ADD:
```css
.tab.dragging {
  opacity: 0.5;
}

.editor-area.drag-over {
  border: 2px dashed var(--accent-color);
  border-radius: 4px;
}
```

In `App.jsx`, add state and handlers for editor area:
```jsx
const [isDragOverEditor, setIsDragOverEditor] = useState(false);

// In editor-area:
<div 
  className={`editor-area ${isDragOverEditor ? 'drag-over' : ''}`}
  onDrop={(e) => {
    e.preventDefault();
    setIsDragOverEditor(false);
    const path = e.dataTransfer.getData('text/plain');
    if (path) handleFileClick(path);
  }}
  onDragOver={(e) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    setIsDragOverEditor(true);
  }}
  onDragLeave={() => setIsDragOverEditor(false)}
  onDragEnd={() => setIsDragOverEditor(false)}
>
```

---

## FEATURE 9: File Type Icons

### What it should do
- Show different icons for different file types
- JavaScript, TypeScript, Rust, CSS, JSON, etc.

### Implementation Steps

#### Step 1: Create icon mapping
In `App.jsx`, REPLACE the `getLanguageFromExtension` with an enhanced version:
```jsx
const getIconFromExtension = (path) => {
  const ext = path.split('.').pop().toLowerCase();
  const icons = {
    // Folders
    '': '📁',
    
    // Code
    'rs': '🦀',
    'js': '',
    'jsx': '',
    'ts': '',
    'tsx': '',
    'py': '🐍',
    'go': '🐹',
    'java': '☕',
    'c': '📜',
    'cpp': '📜',
    'h': '📜',
    'hpp': '📜',
    'php': '🐘',
    'rb': '💎',
    'swift': '🍎',
    'kt': '🤖',
    'scala': '🔥',
    
    // Web
    'html': '',
    'css': '',
    'scss': '',
    'less': '',
    'json': '',
    'xml': '',
    
    // Config
    'toml': '',
    'yaml': '',
    'yml': '',
    'md': '',
    'txt': '',
    
    // Images
    'png': '',
    'jpg': '',
    'jpeg': '',
    'gif': '',
    'svg': '',
    
    // Binary/Data
    'pdf': '',
    'zip': '',
    'db': '',
    
    // Default
    'default': ''
  };
  return icons[ext] || icons['default'];
};

// Keep getLanguageFromExtension as is for syntax highlighting
const getLanguageFromExtension = (path) => {
  // ... existing implementation
};
```

Note: The icons use Nerd Font symbols. To use these, you need a Nerd Font like FiraCode, JetBrains Mono, etc. Add this to your HTML head:
```html
<link href="https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@400;500&display=swap" rel="stylesheet">
```

Or use emoji alternatives:
```jsx
const icons = {
  rs: '🦀',
  js: '🧩',
  ts: '💙',
  html: '🌐',
  css: '🎨',
  json: '📋',
  md: '📝',
  default: '📄'
};
```

#### Step 2: Use icons in TreeItem
In `TreeItem` component, CHANGE the file type icon:
```jsx
<span style={{ marginRight: "6px" }}>
  {isDirectory ? "📁" : getIconFromExtension(item.path)}
</span>
```

#### Step 3: Also use in tabs
In the tab rendering in App.jsx, CHANGE:
```jsx
<span className="tab-name">{getIconFromExtension(file.path)} {file.path.split('/').pop()}</span>
```

---

## FINAL CHECKLIST

After implementing all features, verify:

### Tool Strip
- [ ] 📁 Toggles sidebar (click and Ctrl+B)
- [ ] 🔍 Opens command palette (click and Ctrl+P)
- [ ] 🔎 Opens find widget (click and Ctrl+F)
- [ ] ♻️ Opens replace widget (click and Ctrl+H)
- [ ] ⚙️ Opens settings panel (click and Ctrl+,)
- [ ] Icons show active state when feature is open
- [ ] Icons have proper hover effects

### Sidebar
- [ ] Collapses completely when hidden
- [ ] Remember width when collapsed/restored
- [ ] Resizer works smoothly
- [ ] File icons show correct type

### Settings
- [ ] Opens modal with tabs
- [ ] Theme switcher works (dark/light/system)
- [ ] Font size controls work
- [ ] Project root can be set
- [ ] Settings persist between sessions

### Editor
- [ ] Find (Ctrl+F) works
- [ ] Replace (Ctrl+H) works
- [ ] Escape closes find/replace
- [ ] Theme changes apply to Monaco
- [ ] Drag and drop files works

### Keyboard Shortcuts
- [ ] Ctrl+B - Toggle sidebar
- [ ] Ctrl+P - Search files
- [ ] Ctrl+F - Find
- [ ] Ctrl+H - Replace
- [ ] Ctrl+, - Settings
- [ ] Escape - Close overlays
- [ ] Ctrl+K Ctrl+S - Keyboard shortcuts list

---

## FILES TO CREATE

1. `src/components/SettingsPanel.jsx` - Settings modal component
2. `src/components/SettingsPanel.css` - Settings modal styles
3. `src/components/KeyboardShortcutsPanel.jsx` - Shortcuts list component
4. `src/components/KeyboardShortcutsPanel.css` - Shortcuts list styles
5. `src/keybindings.js` - Keyboard shortcut definitions

## FILES TO MODIFY

1. `src/App.jsx` - Add all state, handlers, and components
2. `src/App.css` - Add theme variables, overlay styles, resizer fixes
3. `src-tauri/src/lib.rs` - Add `open_file_picker` command
4. `src/components/Terminal.jsx` - Optional: Make collapsible
5. `src/components/TreeItem.jsx` - Add drag and drop (if extracted to separate file)

---

## TESTING CHECKLIST

For each feature, test:

1. **Explorer Toggle**
   - Click icon → sidebar hides
   - Click again → sidebar reappears with previous width
   - Ctrl+B works
   - Resizer hidden when collapsed
   - Content area expands to fill space

2. **Find**
   - Ctrl+F opens Monaco find
   - Icon shows active
   - Escape closes it
   - Find next/previous works
   - Matches highlight in editor

3. **Replace**
   - Ctrl+H opens Monaco replace
   - Icon shows active
   - Escape closes it
   - Replace all works
   - Preserve case option works

4. **Settings**
   - Ctrl+, opens settings
   - Icon shows active
   - Theme switcher changes colors
   - Font size controls update editor
   - Settings save and persist

5. **Keyboard Shortcuts List**
   - Ctrl+K then Ctrl+S opens list
   - Search filters shortcuts
   - Click on shortcut to copy
   - Shows which are implemented

6. **Drag and Drop**
   - Drag file from tree → opens in editor
   - Drop on editor area → opens file
   - Drop on another folder → move file (future)
   - Visual feedback during drag

7. **File Icons**
   - Different icons for different file types
   - Falls back to default for unknown types
   - Icons visible in file tree
   - Icons visible in tabs

---

## COMMON PITFALLS

1. **Monaco Commands Not Working**
   - Wrong trigger syntax: Use `editor.trigger('editor', 'actions.find')` NOT `trigger('anyString', ...)`
   - Editor not focused: Call `editor.focus()` first
   - Command doesn't exist: Check Monaco docs for exact command ID

2. **State Not Updating**
   - Forgot to call setter function: `setState(newValue)` not just `state = newValue`
   - State in closure: Use `useCallback` or `useRef` for latest value
   - Missing dependency in useEffect: Add all used variables to dependency array

3. **Styles Not Applying**
   - Specificity issues: Use `!important` temporarily to debug
   - Wrong class name: Check devtools
   - CSS not imported: Verify import in component file

4. **Tauri Commands Not Registered**
   - Forgot to add to `generate_handler!` macro
   - Rust command has wrong signature (missing parameters)
   - CORS issues with dev server: Check tauri.conf.json CSP

5. **Z-Index Wars**
   - Overlays appearing under content
   - Solution: Use z-index > 100 for modals (2000 is safe)
   - Check parent elements have proper position (relative/absolute/fixed)

---

## SUMMARY

This document provides COMPLETE implementation guides for all tool strip features. 

**For the dumb AI:** 
1. Copy code EXACTLY as shown
2. Create files in correct locations
3. Test each feature after implementation
4. If stuck, check the "Common Pitfalls" section

**Total features to implement:** 9
**New files to create:** 5
**Existing files to modify:** 5
**Estimated time for human:** 4-6 hours
**Estimated time for AI:** 1-2 hours (with good context)
