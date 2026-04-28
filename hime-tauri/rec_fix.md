# UI Fixes for Hime Native

## Critical Layout Issues

### 1. Grid Layout Overlap
**Problem:** `ide-container` uses CSS Grid but `terminal-panel` spans columns 2-4, overlapping the sidebar resizer.
**Location:** `App.css` lines 38-42
**Fix:**
```css
.ide-container {
  display: grid;
  grid-template-columns: 50px var(--sidebar-width, 250px) 1fr;
  grid-template-rows: 1fr var(--terminal-height, 200px) 30px;
  grid-template-areas: 
    "tool-strip sidebar editor"
    "tool-strip terminal terminal"
    "status-bar status-bar status-bar";
  width: 100%;
  height: 100%;
}

.tool-strip { grid-area: tool-strip; }
.sidebar { grid-area: sidebar; }
.editor-area { grid-area: editor; }
.terminal-panel { grid-area: terminal; }
.status-bar { grid-area: status-bar; }
```

### 2. Overflow Containment
**Problem:** Editor area and terminal don't constrain content, creating double scrollbars.
**Location:** `App.css` - `.editor-area`, `.terminal-panel`
**Fix:**
```css
.ide-container {
  overflow: hidden;
}

.editor-area {
  overflow: hidden;
  min-width: 0; /* Prevents flex item overflow */
}

.terminal-panel {
  overflow: hidden;
  min-height: 50px;
}
```

---

## Visual Polish Fixes

### 3. Smooth Resizing
**Problem:** Resizer drag is janky with no transition.
**Location:** `App.jsx` - mousemove handler
**Fix:**
```css
.sidebar {
  transition: width 0.1s ease;
}

.terminal-panel {
  transition: height 0.1s ease;
}
```
And in App.jsx, add `e.preventDefault()` to mousemove:
```jsx
const handleMouseMove = (e) => {
  e.preventDefault(); // Add this
  if (isResizingSidebar.current) {
    const newWidth = Math.max(150, Math.min(600, e.clientX - 50));
    setSidebarWidth(newWidth);
  } else if (isResizingTerminal.current) {
    const newHeight = Math.max(50, Math.min(600, window.innerHeight - e.clientY - 30));
    setTerminalHeight(newHeight);
  }
};
```

### 4. Command Palette Positioning
**Problem:** Fixed `padding-top: 80px` breaks on small screens.
**Location:** `App.css` lines 156-165
**Fix:**
```css
.command-palette-overlay {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  bottom: 0;
  display: flex;
  justify-content: center;
  align-items: center; /* Changed from flex-start */
  padding: 20px;
  box-sizing: border-box;
}

.command-palette {
  max-height: 80vh; /* Add this */
  max-width: 90vw; /* Add this */
}
```

### 5. Tab Bar Improvements
**Problem:** Tabs wrap awkwardly and don't shrink properly.
**Location:** `App.css` lines 107-135
**Fix:**
```css
.tab-bar {
  display: flex;
  overflow-x: auto;
  white-space: nowrap; /* Add this */
  flex-shrink: 0; /* Add this */
  border-bottom: 1px solid var(--border-color);
  scrollbar-width: thin;
}

.tab {
  display: flex;
  align-items: center;
  padding: 0 12px;
  height: 38px;
  background-color: var(--tab-inactive);
  border-right: 1px solid var(--border-color);
  color: var(--disabled-text);
  font-size: 12px;
  cursor: pointer;
  user-select: none;
  min-width: 80px; /* Add this */
  max-width: 250px; /* Add this */
  flex-shrink: 1; /* Add this */
  position: relative;
}

.tab.active {
  background-color: var(--tab-selected);
  color: var(--text-color);
  border-bottom: 2px solid var(--accent-color); /* Add accent border */
}
```

### 6. Scrollbar Consistency
**Problem:** Editor uses custom scrollbars, sidebar uses browser default.
**Location:** `App.css` - global
**Fix:**
```css
/* Add to :root or globally */
::-webkit-scrollbar {
  width: 8px;
  height: 8px;
}

::-webkit-scrollbar-track {
  background: var(--window-bg);
}

::-webkit-scrollbar-thumb {
  background: var(--border-color);
  border-radius: 4px;
}

::-webkit-scrollbar-thumb:hover {
  background: var(--disabled-text);
}
```

---

## UX Problems

### 7. File Tree Virtualization
**Problem:** `TreeItem` renders ALL files recursively; freezes on large projects.
**Location:** `App.jsx` - `TreeItem` component
**Fix:** Implement virtual scrolling:
```bash
npm install react-window
```
Then wrap file tree in `FixedSizeList` or use a library like `react-virtualized`.

Alternative quick fix - lazy load directories:
```jsx
const TreeItem = ({ item, onFileClick, activePath, onDelete, onRename, onNewFile, onNewFolder, depth = 0 }) => {
  const [isOpen, setIsOpen] = useState(false);
  const [childrenLoaded, setChildrenLoaded] = useState(false);
  
  // Only load children when directory is opened
  useEffect(() => {
    if (isOpen && item.type === 'directory' && !childrenLoaded && !item.children) {
      // Load children via invoke
      invoke('read_dir', { path: item.path }).then(tree => {
        // Update item with children
      });
    }
  }, [isOpen]);
  
  // ... rest of component
}
```

### 8. Modal Blocking / Click-Away
**Problem:** Command palette overlay blocks all clicks even when closed.
**Location:** `App.jsx` - CommandPalette overlay
**Fix:**
```css
.command-palette-overlay {
  pointer-events: auto; /* When open */
}
```
And add to App.jsx:
```jsx
<div 
  className="command-palette-overlay" 
  onClick={onClose}
  style={{ pointerEvents: isOpen ? 'auto' : 'none' }}
>
```

### 9. Terminal Header Fake Close Button
**Problem:** Terminal panel has `×` button that does nothing.
**Location:** `Terminal.jsx` line 68
**Fix:** Add toggle functionality:
```jsx
const TerminalComponent = () => {
  const [isVisible, setIsVisible] = useState(true);
  
  if (!isVisible) return null;
  
  return (
    <div style={{ width: '100%', height: 'calc(100% - 25px)', backgroundColor: '#2B2D30' }}>
      <div style={{ 
        padding: '5px 15px', 
        fontSize: '11px', 
        borderBottom: '1px solid var(--border-color)', 
        color: 'var(--disabled-text)', 
        display: 'flex', 
        justifyContent: 'space-between' 
      }}>
        <span>TERMINAL</span>
        <span 
          style={{ cursor: 'pointer' }} 
          onClick={() => setIsVisible(false)}
        >
          ×
        </span>
      </div>
      <div ref={terminalRef} style={{ width: '100%', height: '100%', padding: '5px' }} />
    </div>
  );
}
```

### 10. Loading States
**Problem:** File operations show no spinner/indicator.
**Location:** App.jsx - file CRUD handlers
**Fix:**
```jsx
const [loadingStates, setLoadingStates] = useState({});

const handleFileClick = async (path) => {
  setLoadingStates(prev => ({ ...prev, [path]: true }));
  try {
    // ... existing code
  } finally {
    setLoadingStates(prev => ({ ...prev, [path]: false }));
  }
};

// In TreeItem, add loading indicator:
{loadingStates[item.path] && (
  <span style={{ marginRight: '6px' }}>⏳</span>
)}
```

---

## Actual Bugs

### 11. TreeItem Hover Flickering
**Problem:** `onMouseEnter/onMouseLeave` on wrapper div, but hover actions on inner div causes flickering.
**Location:** `App.jsx` - `TreeItem` component
**Fix:** Move hover handlers to the inner div:
```jsx
<div style={{ marginLeft: "10px" }}>
  <div 
    onClick={handleClick}
    onMouseEnter={() => setIsHovered(true)}
    onMouseLeave={() => setIsHovered(false)}
    style={{
      padding: "4px 8px",
      // ... rest of styles
    }}
  >
    {/* ... content including hovered actions */}
  </div>
</div>
```

### 12. Terminal Initial Size Flash
**Problem:** `fitAddon.fit()` called on mount, but container may not be sized yet.
**Location:** `Terminal.jsx` lines 24-26
**Fix:** Use `setTimeout` to defer first fit:
```jsx
useEffect(() => {
  const term = new Terminal({ /* ... */ });
  const fitAddon = new FitAddon();
  term.loadAddon(fitAddon);
  term.open(terminalRef.current);
  
  // Defer first fit
  setTimeout(() => fitAddon.fit(), 100);
  
  // Rest of code...
}, []);
```

### 13. Resizer Z-Index Too Low
**Problem:** Resizers (z-index: 10) can be covered by content.
**Location:** `App.css` lines 102-115
**Fix:**
```css
.resizer-h, .resizer-v {
  z-index: 1000; /* Increased from 10 */
}
```

---

## Design System Inconsistencies

### 14. Spacing System
**Problem:** Random values used: 4px, 6px, 8px, 10px, 12px, 15px, 20px, 25px, 30px.
**Fix:** Define spacing scale in CSS variables:
```css
:root {
  /* Spacing scale */
  --space-xxs: 4px;
  --space-xs: 6px;
  --space-sm: 8px;
  --space-md: 12px;
  --space-lg: 16px;
  --space-xl: 20px;
  --space-xxl: 24px;
}
```
Then use consistently:
```css
.tab {
  padding: 0 var(--space-md);
  height: var(--space-xxl);
}
```

### 15. Color System Inconsistency
**Problem:** Some elements use hardcoded colors (e.g., `#2B2D30`) instead of CSS variables.
**Fix:** Audit all hardcoded colors and replace with variables. Add missing variables:
```css
:root {
  /* Add these */
  --tab-inactive: #1E1F22;
  --tab-selected: #2B2D30;
  --tab-hover: #2E3135;
  --accent-color: #3574F0;
  --success-color: #4CAF50;
  --warning-color: #FFA900;
  --error-color: #F44336;
}
```

---

## Tab Bar Specific Fixes

### 16. Tab Close Button Hit Area
**Problem:** Close button `×` has tiny hit area.
**Location:** `App.css` lines 128-135
**Fix:**
```css
.close-btn {
  font-size: 14px;
  padding: 4px 8px; /* Increased padding */
  border-radius: 4px;
  opacity: 0.6;
  margin-left: 4px;
  line-height: 1;
}

.close-btn:hover {
  opacity: 1;
  background-color: rgba(255, 255, 255, 0.1);
}
```

### 17. Tab Overflow Indicator
**Problem:** No visual hint when tabs overflow.
**Fix:** Add shadow or border when scrolling:
```css
.tab-bar {
  position: relative;
  scrollbar-width: thin;
}

.tab-bar::after {
  content: '';
  position: absolute;
  right: 0;
  top: 0;
  bottom: 0;
  width: 20px;
  background: linear-gradient(to left, var(--window-bg), transparent);
  pointer-events: none;
  opacity: 0;
  transition: opacity 0.2s;
}

.tab-bar:not(:hover)::after {
  opacity: 1;
}

.tab-bar:not(:hover)::after {
  opacity: 0;
}

.tab-bar:hover::after {
  opacity: 1;
}
```

---

## Status Bar Fixes

### 18. Status Bar Item Alignment
**Problem:** Status bar items don't have consistent sizing.
**Location:** `App.jsx` lines 420-430
**Fix:**
```css
.status-bar-item {
  display: flex;
  align-items: center;
  gap: 5px;
  cursor: pointer;
  padding: 0 10px;
  height: 100%;
  min-width: 60px; /* Add this */
  justify-content: center; /* Add this */
}
```

### 19. Git Branch Dynamic Detection
**Problem:** Git branch is hardcoded to "main".
**Location:** `App.jsx` line 425
**Fix:** Add Rust command to detect git branch:
```rust
// In lib.rs
#[tauri::command]
fn get_git_branch(path: String) -> Result<String, String> {
    use std::process::Command;
    let output = Command::new("git")
        .arg("-C")
        .arg(path)
        .arg("branch")
        .arg("--show-current")
        .output()
        .map_err(|e| e.to_string())?;
    
    String::from_utf8(output.stdout)
        .map_err(|e| e.to_string())?
        .trim()
        .to_string()
        .pipe(Ok)
}
```
Then in App.jsx, call it and display dynamically.

---

## Responsive Design Fixes

### 20. Small Screen Support
**Problem:** Layout breaks on screens < 800px wide.
**Location:** `App.css` - global layout
**Fix:**
```css
@media (max-width: 800px) {
  .ide-container {
    grid-template-columns: 50px 1fr;
  }
  
  /* Hide sidebar or make it toggleable */
  .sidebar {
    display: none;
  }
  
  .tool-strip {
    grid-row: 1;
  }
  
  .terminal-panel {
    grid-column: 1 / 3;
  }
}
```

### 21. Terminal Minimum Size
**Problem:** Terminal can be resized to 0px height.
**Location:** `App.jsx` - mouseup handler
**Fix:**
```jsx
const handleMouseMove = (e) => {
  e.preventDefault();
  if (isResizingSidebar.current) {
    const newWidth = Math.max(150, Math.min(400, e.clientX - 50));
    setSidebarWidth(newWidth);
  } else if (isResizingTerminal.current) {
    // Add minimum of 50px and maximum of 50% of window
    const newHeight = Math.max(50, Math.min(window.innerHeight * 0.5, window.innerHeight - e.clientY - 30));
    setTerminalHeight(newHeight);
  }
};
```

---

## Editor Fixes

### 22. Monaco Editor Padding
**Problem:** Editor content touches edges with no breathing room.
**Location:** `App.jsx` - Editor options
**Fix:**
```jsx
<Editor
  options={{
    // ... existing options
    padding: { top: 10, bottom: 10, left: 10, right: 10 },
    scrollBeyondLastLine: false,
    scrollBeyondLastColumn: 0,
  }}
/>
```

### 23. Editor Font Fallback
**Problem:** "JetBrains Mono" may not be installed on all systems.
**Location:** `App.jsx` - Editor options
**Fix:**
```jsx
fontFamily: '"JetBrains Mono", "Fira Code", "Cascadia Code", "Source Code Pro", monospace',
```

---

## Performance Optimizations

### 24. Debounce File Tree Loading
**Problem:** Every file operation triggers a full tree reload.
**Location:** `App.jsx` - CRUD handlers
**Fix:**
```jsx
const debounce = (fn, delay) => {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), delay);
  };
};

const debouncedRefreshTree = useCallback(debounce(async () => {
  const tree = await invoke("read_dir", { path: "." });
  setFileTree(tree);
}, 300), []);

// Use debouncedRefreshTree in all CRUD operations
```

### 25. Memoize TreeItem
**Problem:** Every TreeItem re-renders when parent re-renders.
**Location:** `App.jsx` - TreeItem component
**Fix:**
```jsx
const TreeItem = React.memo(({
  item, 
  onFileClick, 
  activePath, 
  onDelete, 
  onRename, 
  onNewFile, 
  onNewFolder 
}) => {
  // ... existing component
});
```

---

## Priority List

### High Priority (Fix First - Breaking Issues)
1. ✅ **flattenedFiles undefined** - FIXED
2. Grid layout overlap (Critical)
3. Overflow containment (Critical)
4. Resizer z-index (Blocks usage)
5. File tree virtualization (Performance)

### Medium Priority (UX Issues)
6. Smooth resizing
7. Command palette positioning
8. Tab bar improvements
9. Terminal close button
10. Loading states

### Low Priority (Polish)
11. Scrollbar consistency
12. Design system spacing
13. Color system
14. Tab close hit area
15. Status bar alignment

### Future Enhancements
16. Git branch detection
17. Responsive design
18. Editor padding
19. Font fallback
