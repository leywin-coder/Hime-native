# Hime Native IDE - Menu System Specification

This document defines the rich functionality for the top menu bar items in the Hime Native IDE.

## 1. Global Menu Styles (CSS)
Ensure these classes are defined in `App.css`:

```css
.top-menu-bar {
  display: flex;
  background: var(--header-bg);
  border-bottom: 1px solid var(--border-color);
  padding: 0 8px;
  height: 30px;
  align-items: center;
  user-select: none;
}

.menu-item {
  padding: 4px 10px;
  cursor: default;
  font-size: 13px;
  color: var(--text-color);
  position: relative;
}

.menu-item:hover, .menu-item.active {
  background: var(--sidebar-hover);
  border-radius: 4px;
}

.dropdown-menu {
  position: absolute;
  top: 100%;
  left: 0;
  background-color: var(--header-bg);
  border: 1px solid var(--border-color);
  border-radius: 4px;
  z-index: 1001;
  padding: 4px 0;
  min-width: 220px;
  box-shadow: 0 4px 12px rgba(0,0,0,0.5);
}

.dropdown-item {
  padding: 6px 12px;
  font-size: 12px;
  cursor: pointer;
  display: flex;
  justify-content: space-between;
  align-items: center;
  color: var(--text-color);
}

.dropdown-item:hover {
  background-color: var(--accent-color);
  color: white;
}

.dropdown-item .shortcut {
  color: var(--disabled-text);
  font-size: 11px;
  margin-left: 20px;
}

.dropdown-item:hover .shortcut {
  color: rgba(255,255,255,0.8);
}

.menu-divider {
  height: 1px;
  background: var(--border-color);
  margin: 4px 0;
}
```

## 2. Menu Structure & Actions

### File Menu
- **New File...** (`Ctrl+N`) -> `handleNewFile(".")`
- **New Window** (`Ctrl+Shift+N`) -> (Optional: Open new Tauri window)
- (Divider)
- **Open File...** (`Ctrl+O`) -> `handleOpenFilePicker()`
- **Open Folder...** -> `open_file_picker` (Rust command)
- (Divider)
- **Save** (`Ctrl+S`) -> `handleSave()`
- **Save As...** (`Ctrl+Shift+S`) -> (Implement Save As logic)
- **Save All** -> (Loop through all tabs and save)
- (Divider)
- **Settings** (`Ctrl+,`) -> `setIsSettingsOpen(true)`
- **Keyboard Shortcuts** (`Ctrl+K Ctrl+S`) -> `setIsShortcutsOpen(true)`
- (Divider)
- **Close Editor** (`Ctrl+W`) -> `handleCloseTab(activeTabIndex)`
- **Exit** -> `appWindow.close()`

### Edit Menu
- **Undo** (`Ctrl+Z`) -> `editor.trigger('source', 'undo')`
- **Redo** (`Ctrl+Y`) -> `editor.trigger('source', 'redo')`
- (Divider)
- **Cut** (`Ctrl+X`) -> `document.execCommand('cut')`
- **Copy** (`Ctrl+C`) -> `document.execCommand('copy')`
- **Paste** (`Ctrl+V`) -> `document.execCommand('paste')`
- (Divider)
- **Find** (`Ctrl+F`) -> `editor.trigger('actions', 'actions.find')`
- **Replace** (`Ctrl+H`) -> `editor.trigger('actions', 'editor.action.startFindReplaceAction')`

### Selection Menu
- **Select All** (`Ctrl+A`) -> `editor.setSelection(editor.getModel().getFullModelRange())`
- **Expand Selection** (`Shift+Alt+Right`) -> `editor.trigger('actions', 'editor.action.smartSelect.expand')`
- **Shrink Selection** (`Shift+Alt+Left`) -> `editor.trigger('actions', 'editor.action.smartSelect.shrink')`
- (Divider)
- **Copy Line Up** (`Shift+Alt+Up`) -> `editor.trigger('actions', 'editor.action.copyLinesUpAction')`
- **Copy Line Down** (`Shift+Alt+Down`) -> `editor.trigger('actions', 'editor.action.copyLinesDownAction')`
- **Move Line Up** (`Alt+Up`) -> `editor.trigger('actions', 'editor.action.moveLinesUpAction')`
- **Move Line Down** (`Alt+Down`) -> `editor.trigger('actions', 'editor.action.moveLinesDownAction')`

### View Menu
- **Command Palette...** (`Ctrl+Shift+P`) -> `setIsPaletteOpen(true)`
- (Divider)
- **Explorer** (`Ctrl+B`) -> `setSidebarCollapsed(!sidebarCollapsed)`
- **Terminal** (`Ctrl+``) -> `setTerminalHeight(terminalHeight === 0 ? 200 : 0)`
- (Divider)
- **Zoom In** (`Ctrl+=`) -> `handleFontChange(settings.font_size + 1)`
- **Zoom Out** (`Ctrl+-`) -> `handleFontChange(settings.font_size - 1)`
- **Reset Zoom** (`Ctrl+0`) -> `handleFontChange(14)`
- (Divider)
- **Toggle Word Wrap** (`Alt+Z`) -> `editor.updateOptions({ wordWrap: 'on/off' })`

### Go Menu
- **Go to File...** (`Ctrl+P`) -> `setIsPaletteOpen(true)`
- **Go to Symbol...** (`Ctrl+Shift+O`) -> `editor.trigger('actions', 'editor.action.gotoSymbol')`
- (Divider)
- **Go to Line...** (`Ctrl+G`) -> `editor.trigger('actions', 'editor.action.gotoLine')`
- (Divider)
- **Next Problem** (`F8`) -> `editor.trigger('actions', 'editor.action.marker.next')`
- **Previous Problem** (`Shift+F8`) -> `editor.trigger('actions', 'editor.action.marker.prev')`

### Run Menu
- **Start Debugging** (`F5`) -> (Implement debugger logic)
- **Run Without Debugging** (`Ctrl+F5`) -> (Send run command to terminal)
- (Divider)
- **Toggle Breakpoint** (`F9`) -> (Implement breakpoint logic)

### Terminal Menu
- **New Terminal** (`Ctrl+Shift+``) -> (Open new terminal instance)
- **Run Active File** -> (Get current file path and execute in terminal)
- **Run Selected Text** -> (Get selection and send to terminal)

### Help Menu
- **Welcome** -> (Show welcome tab)
- **Documentation** -> (Open web browser to docs)
- **Show All Commands** -> `setIsPaletteOpen(true)`
- (Divider)
- **About Hime Native** -> (Show version/credits modal)

## 3. Implementation Logic (React Pattern)

In `App.jsx`, use a `menus` object to render dynamically:

```jsx
const menus = {
  file: [
    { label: 'New File...', shortcut: 'Ctrl+N', action: () => handleNewFile(".") },
    { type: 'divider' },
    { label: 'Save', shortcut: 'Ctrl+S', action: handleSave },
    // ...
  ],
  edit: [
    { label: 'Undo', shortcut: 'Ctrl+Z', action: () => editorRef.current?.trigger('source', 'undo') },
    // ...
  ]
};
```
