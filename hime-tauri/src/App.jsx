import { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import Editor, { DiffEditor } from "@monaco-editor/react";
import "./App.css";
import TerminalComponent from "./components/Terminal";
import SettingsPanel from "./components/SettingsPanel";
import KeyboardShortcutsPanel from "./components/KeyboardShortcutsPanel";

// ... (getLanguageFromExtension and TreeItem components remain the same)

const getIconFromExtension = (path) => {
  const ext = path.split('.').pop().toLowerCase();
  const icons = {
    // Folders
    '': '📁',
    
    // Code
    'rs': '🦀',
    'js': '🧩',
    'jsx': '🧩',
    'ts': '💙',
    'tsx': '💙',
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
    'html': '🌐',
    'css': '🎨',
    'scss': '🎨',
    'less': '🎨',
    'json': '📋',
    'xml': '📋',
    
    // Config
    'toml': '⚙️',
    'yaml': '⚙️',
    'yml': '⚙️',
    'md': '📝',
    'txt': '📝',
    
    // Images
    'png': '🖼️',
    'jpg': '🖼️',
    'jpeg': '🖼️',
    'gif': '🖼️',
    'svg': '🖼️',
    
    // Binary/Data
    'pdf': '📕',
    'zip': '📦',
    'db': '🗄️',
    
    // Default
    'default': '📄'
  };
  return icons[ext] || icons['default'];
};

const getLanguageFromExtension = (path) => {
  const ext = path.split('.').pop().toLowerCase();
  switch (ext) {
    case 'rs': return 'rust';
    case 'js': return 'javascript';
    case 'jsx': return 'javascript';
    case 'ts': return 'typescript';
    case 'tsx': return 'typescript';
    case 'html': return 'html';
    case 'css': return 'css';
    case 'json': return 'json';
    case 'md': return 'markdown';
    case 'toml': return 'toml';
    default: return 'plaintext';
  }
};

const TreeItem = ({ item, onFileClick, activePath, onDelete, onRename, onNewFile, onNewFolder, onLoadChildren }) => {
  const [isOpen, setIsOpen] = useState(false);
  const [isHovered, setIsHovered] = useState(false);
  const isDirectory = item.type === "directory";

  const handleClick = () => {
    if (isDirectory) {
      if (!isOpen && !item.children && onLoadChildren) onLoadChildren(item.path);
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
        <span style={{ marginRight: "6px", width: "14px", display: "inline-block" }}>
          {isDirectory ? (isOpen ? "▼" : "▶") : ""}
        </span>
        <span style={{ marginRight: "6px" }}>
          {isDirectory ? "📁" : getIconFromExtension(item.path)}
        </span>
        <span style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis" }}>{item.name}</span>
        
        {isHovered && (
          <div style={{ display: 'flex', gap: '4px', opacity: 0.7 }}>
            {isDirectory && (
              <>
                <span onClick={(e) => { e.stopPropagation(); onNewFile(item.path); }} title="New File" style={{ fontSize: '10px' }}>📄+</span>
                <span onClick={(e) => { e.stopPropagation(); onNewFolder(item.path); }} title="New Folder" style={{ fontSize: '10px' }}>📁+</span>
              </>
            )}
            <span onClick={(e) => { e.stopPropagation(); onRename(item.path); }} title="Rename" style={{ fontSize: '10px' }}>✏️</span>
            <span onClick={(e) => { e.stopPropagation(); onDelete(item.path); }} title="Delete" style={{ fontSize: '10px' }}>🗑️</span>
          </div>
        )}
      </div>
      {isDirectory && isOpen && item.children && (
        <div>
          {item.children.map((child) => (
            <TreeItem 
              key={child.path} 
              item={child} 
              onFileClick={onFileClick} 
              activePath={activePath}
              onDelete={onDelete}
              onRename={onRename}
              onNewFile={onNewFile}
              onNewFolder={onNewFolder}
              onLoadChildren={onLoadChildren}
            />
          ))}
        </div>
      )}
    </div>
  );
};

const CommandPalette = ({ isOpen, onClose, files, commands, onSelect, mode }) => {
  const [query, setQuery] = useState("");
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef(null);

  const filteredItems = useMemo(() => {
    const commandItems = commands.map(command => ({ ...command, type: 'command' }));
    const fileItems = files.map(file => ({ type: 'file', label: file.split('/').pop(), detail: file, path: file, icon: '📄' }));
    const sourceItems = mode === 'commands' ? commandItems : [...commandItems, ...fileItems];
    if (!query) return sourceItems.slice(0, 20);
    const lowQuery = query.toLowerCase();
    return sourceItems
      .filter(item => `${item.label} ${item.detail || ''}`.toLowerCase().includes(lowQuery))
      .sort((a, b) => {
        const aName = a.label.toLowerCase();
        const bName = b.label.toLowerCase();
        const aStarts = aName.startsWith(lowQuery);
        const bStarts = bName.startsWith(lowQuery);
        if (aStarts && !bStarts) return -1;
        if (!aStarts && bStarts) return 1;
        if (a.type === 'command' && b.type !== 'command') return -1;
        if (a.type !== 'command' && b.type === 'command') return 1;
        return (a.detail || a.label).length - (b.detail || b.label).length;
      })
      .slice(0, 20);
  }, [files, commands, mode, query]);

  useEffect(() => {
    if (isOpen) {
      setQuery(mode === 'commands' ? '' : '');
      setSelectedIndex(0);
      setTimeout(() => inputRef.current?.focus(), 10);
    }
  }, [isOpen, mode]);

  const runSelected = (item) => {
    if (!item) return;
    if (item.type === 'command') item.action();
    else onSelect(item.path);
    onClose();
  };

  const handleKeyDown = (e) => {
    if (e.key === "ArrowDown") {
      setSelectedIndex(prev => (prev + 1) % Math.max(1, filteredItems.length));
      e.preventDefault();
    } else if (e.key === "ArrowUp") {
      setSelectedIndex(prev => (prev - 1 + filteredItems.length) % Math.max(1, filteredItems.length));
      e.preventDefault();
    } else if (e.key === "Enter") {
      runSelected(filteredItems[selectedIndex]);
    } else if (e.key === "Escape") {
      onClose();
    }
  };

  if (!isOpen) return null;

  return (
    <div className="command-palette-overlay" onClick={onClose}>
      <div className="command-palette" onClick={e => e.stopPropagation()}>
        <input
          ref={inputRef}
          className="command-palette-input"
          placeholder={mode === 'commands' ? 'Run command (Ctrl+Shift+P)' : 'Search files and commands (Ctrl+P)'}
          value={query}
          onChange={e => { setQuery(e.target.value); setSelectedIndex(0); }}
          onKeyDown={handleKeyDown}
        />
        <div className="command-palette-list">
          {filteredItems.map((item, index) => (
            <div
              key={`${item.type}:${item.detail || item.label}`}
              className={`command-palette-item ${index === selectedIndex ? 'selected' : ''}`}
              onMouseEnter={() => setSelectedIndex(index)}
              onClick={() => runSelected(item)}
            >
              <span style={{ fontSize: '14px' }}>{item.icon || (item.type === 'command' ? '⚡' : '📄')}</span>
              <div style={{ display: 'flex', flexDirection: 'column' }}>
                <span className="file-name">{item.label}</span>
                <span className="file-path">{item.detail || (item.type === 'command' ? 'Command' : item.path)}</span>
              </div>
            </div>
          ))}
          {filteredItems.length === 0 && (
            <div style={{ padding: '20px', textAlign: 'center', color: 'var(--disabled-text)', fontSize: '12px' }}>
              No commands or files matching "{query}"
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

function App() {
  const [fileTree, setFileTree] = useState([]);
  const [openFiles, setOpenFiles] = useState([]); // Array of { path, isDirty }
  const [activeTabIndex, setActiveTabIndex] = useState(-1);
  const [isPaletteOpen, setIsPaletteOpen] = useState(false);
  const [paletteMode, setPaletteMode] = useState('mixed');
  const [sidebarWidth, setSidebarWidth] = useState(250);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [lastSidebarWidth, setLastSidebarWidth] = useState(250);
  const [terminalHeight, setTerminalHeight] = useState(200);
  const [terminalCollapsed, setTerminalCollapsed] = useState(false);
  const [lastTerminalHeight, setLastTerminalHeight] = useState(200);
  const [cursorPos, setCursorPos] = useState({ ln: 1, col: 1 });
  
  const [findIsOpen, setFindIsOpen] = useState(false);
  const [replaceIsOpen, setReplaceIsOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isShortcutsOpen, setIsShortcutsOpen] = useState(false);
  const [settings, setSettings] = useState({
    theme: 'darcula',
    font_size: 13,
    last_project: ''
  });
  const [isDragOverEditor, setIsDragOverEditor] = useState(false);
  const [activePanel, setActivePanel] = useState('explorer');
  const [projectRoot, setProjectRoot] = useState('');
  const [projectSearchQuery, setProjectSearchQuery] = useState('');
  const [projectSearchResults, setProjectSearchResults] = useState([]);
  const [problems, setProblems] = useState([]);
  const [gitFiles, setGitFiles] = useState([]);
  const [gitDiffText, setGitDiffText] = useState('');
  const [taskCommand, setTaskCommand] = useState('npm run build');
  const [taskOutput, setTaskOutput] = useState(null);
  const [isTaskRunning, setIsTaskRunning] = useState(false);
  const [detectedTasks, setDetectedTasks] = useState([]);
  const [formatOnSave, setFormatOnSave] = useState(true);
  const [showGitDiffEditor, setShowGitDiffEditor] = useState(false);
  const [gitOriginal, setGitOriginal] = useState('');
  const [gitModified, setGitModified] = useState('');
  const [terminals, setTerminals] = useState([{ id: 'default', title: 'Terminal 1' }]);
  const [activeTerminalId, setActiveTerminalId] = useState('default');
  const [debugSession, setDebugSession] = useState(null);
  const [debugEvents, setDebugEvents] = useState([]);

  const effectiveSidebarWidth = sidebarCollapsed ? 0 : sidebarWidth;
  const effectiveTerminalHeight = terminalCollapsed ? 0 : terminalHeight;

  const flattenedFiles = useMemo(() => {
    const flatten = (items) => {
      let result = [];
      items.forEach(item => {
        if (item.type === 'file') {
          result.push(item.path);
        } else if (item.type === 'directory' && item.children) {
          result.push(...flatten(item.children));
        }
      });
      return result;
    };
    return flatten(fileTree);
  }, [fileTree]);

  const editorRef = useRef(null);
  const monacoRef = useRef(null);
  const modelsRef = useRef(new Map());
  const pendingRequests = useRef(new Map());
  const requestIdCounter = useRef(1);
  const activeLanguageServer = useRef(null);
  const isResizingSidebar = useRef(false);
  const isResizingTerminal = useRef(false);

  const activePath = activeTabIndex >= 0 ? openFiles[activeTabIndex].path : null;

  const languageServers = {
    rust: { command: 'rust-analyzer', extensions: ['rs'] },
    typescript: { command: 'typescript-language-server', args: ['--stdio'], extensions: ['ts', 'tsx', 'js', 'jsx'] },
    python: { command: 'pyright-langserver', args: ['--stdio'], extensions: ['py'] },
  };

  const getServerForPath = (path) => {
    const ext = path.split('.').pop()?.toLowerCase();
    return Object.entries(languageServers).find(([, cfg]) => cfg.extensions.includes(ext))?.[1] || languageServers.rust;
  };

  const refreshGitStatus = async () => {
    if (!window.__TAURI_INTERNALS__) return;
    try {
      setGitFiles(await invoke('git_status'));
    } catch (error) {
      console.error('Failed to load git status:', error);
    }
  };

  const loadGitDiff = async (path = null) => {
    if (!window.__TAURI_INTERNALS__) return;
    try {
      const diff = await invoke('git_diff', { path });
      setGitDiffText(diff);
      setGitOriginal('');
      setGitModified(diff);
      setShowGitDiffEditor(true);
      setActivePanel('source');
    } catch (error) {
      console.error('Failed to load git diff:', error);
    }
  };

  const runProjectSearch = async () => {
    if (!window.__TAURI_INTERNALS__ || projectSearchQuery.trim().length < 2) return;
    try {
      setProjectSearchResults(await invoke('search_project', { query: projectSearchQuery }));
    } catch (error) {
      console.error('Project search failed:', error);
    }
  };

  const runTask = async (command = taskCommand) => {
    if (!window.__TAURI_INTERNALS__ || !command.trim()) return;
    setIsTaskRunning(true);
    setTaskOutput({ code: null, stdout: '', stderr: `Running: ${command}\n` });
    setActivePanel('tasks');
    try {
      await invoke('run_task_stream', { command });
    } catch (error) {
      setTaskOutput({ code: -1, stdout: '', stderr: String(error) });
      setIsTaskRunning(false);
    }
  };

  const fetchTree = async () => {
    try {
      if (window.__TAURI_INTERNALS__) {
        const tree = await invoke("read_dir_lazy", { path: "." });
        setFileTree(tree);
      } else {
        setFileTree([
          { name: "src", type: "directory", path: "src", children: [
            { name: "App.jsx", type: "file", path: "src/App.jsx" },
            { name: "App.css", type: "file", path: "src/App.css" }
          ]}
        ]);
      }
    } catch (error) {
      console.error("Failed to fetch tree:", error);
    }
  };

  const replaceTreeChildren = (items, path, children) => items.map(item => {
    if (item.path === path) return { ...item, children };
    if (item.children) return { ...item, children: replaceTreeChildren(item.children, path, children) };
    return item;
  });

  const loadTreeChildren = async (path) => {
    if (!window.__TAURI_INTERNALS__) return;
    try {
      const children = await invoke('read_dir_lazy', { path });
      setFileTree(prev => replaceTreeChildren(prev, path, children));
    } catch (error) {
      console.error('Failed to load folder:', error);
    }
  };

  const sendLspRequest = (method, params) => {
    if (!window.__TAURI_INTERNALS__) return Promise.resolve(null);
    
    const id = requestIdCounter.current++;
    const msg = JSON.stringify({ jsonrpc: "2.0", id, method, params });
    
    return new Promise((resolve, reject) => {
      pendingRequests.current.set(id, { resolve, reject });
      invoke("send_lsp_message", { message: msg }).catch(err => {
        pendingRequests.current.delete(id);
        reject(err);
      });
      
      // Timeout after 10 seconds to avoid memory leak
      setTimeout(() => {
        if (pendingRequests.current.has(id)) {
          pendingRequests.current.delete(id);
          reject("Request timeout");
        }
      }, 10000);
    });
  };

  const handleSettingsChange = useCallback((newSettings) => {
    setSettings(newSettings);
    
    // Apply font size immediately
    if (newSettings.font_size && editorRef.current) {
      editorRef.current.updateOptions({
        fontSize: newSettings.font_size
      });
    }
    
    // Apply theme immediately
    if (newSettings.theme && monacoRef.current) {
      let monacoTheme = 'hime-darcula';
      if (newSettings.theme === 'light') {
        monacoTheme = 'hime-light';
      } else if (newSettings.theme === 'system') {
        const isDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
        monacoTheme = isDark ? 'hime-darcula' : 'hime-light';
      }

      // Change body theme attribute
      document.body.setAttribute('data-theme', newSettings.theme);

      // Update Monaco theme
      monacoRef.current.editor.setTheme(monacoTheme);
    }  }, []);

 useEffect(() => {
    fetchTree();
    
    // Load settings on mount
    async function loadAppSettings() {
      try {
        if (window.__TAURI_INTERNALS__) {
          invoke('current_project_root').then(setProjectRoot).catch(console.error);
          refreshGitStatus();
          invoke('detect_tasks').then(setDetectedTasks).catch(console.error);
          invoke('start_file_watcher').catch(console.error);
          const loadedSettings = await invoke("load_settings");
          if (loadedSettings) {
            handleSettingsChange(loadedSettings);
          }
          const session = await invoke('load_workspace_session');
          if (session?.open_files?.length) {
            setTimeout(() => {
              session.open_files.slice(0, 8).forEach(path => handleFileClick(path));
            }, 500);
          }
        }
      } catch (error) {
        console.error("Failed to load settings:", error);
      }
    }
    loadAppSettings();

    let unlisten;
    let unlistenWatch;
    let unlistenTask;
    let unlistenTaskFinished;
    let unlistenDebug;
    if (window.__TAURI_INTERNALS__) {
      invoke("start_lsp", { serverPath: languageServers.rust.command }).catch(console.error);
      listen("lsp-message", (event) => {
        const msg = JSON.parse(event.payload);

        // Handle Response
        if (msg.id !== undefined) {
          const handler = pendingRequests.current.get(msg.id);
          if (handler) {
            pendingRequests.current.delete(msg.id);
            if (msg.error) handler.reject(msg.error);
            else handler.resolve(msg.result);
          }
          return;
        }

        // Handle Notifications
        if (msg.method === "textDocument/publishDiagnostics") {
          const { uri, diagnostics } = msg.params;
          const model = Array.from(modelsRef.current.values()).find(m => m.uri.toString() === uri);
          const path = model?.uri?.fsPath || uri.replace('file://', '');
          setProblems(prev => [
            ...prev.filter(problem => problem.uri !== uri),
            ...diagnostics.map(d => ({
              uri,
              path,
              severity: d.severity === 1 ? 'Error' : 'Warning',
              message: d.message,
              line: d.range.start.line + 1,
              column: d.range.start.character + 1,
            }))
          ]);
          if (model && monacoRef.current) {
            const markers = diagnostics.map(d => ({
              severity: d.severity === 1 ? 8 : 4,
              message: d.message,
              startLineNumber: d.range.start.line + 1,
              startColumn: d.range.start.character + 1,
              endLineNumber: d.range.end.line + 1,
              endColumn: d.range.end.character + 1,
            }));
            monacoRef.current.editor.setModelMarkers(model, "lsp", markers);
          }
        }
      }).then(u => unlisten = u);
      listen('workspace-changed', () => fetchTree()).then(u => unlistenWatch = u);
      listen('task-output', (event) => {
        setTaskOutput(prev => ({ ...(prev || { code: null, stdout: '', stderr: '' }), [event.payload.stream]: `${prev?.[event.payload.stream] || ''}${event.payload.data}` }));
      }).then(u => unlistenTask = u);
      listen('task-finished', (event) => {
        setIsTaskRunning(false);
        setTaskOutput(prev => ({ ...(prev || { stdout: '', stderr: '' }), code: event.payload.code }));
      }).then(u => unlistenTaskFinished = u);
      listen('debug-event', (event) => setDebugEvents(prev => [...prev, event.payload])).then(u => unlistenDebug = u);
    }
    return () => {
      unlisten && unlisten();
      unlistenWatch && unlistenWatch();
      unlistenTask && unlistenTask();
      unlistenTaskFinished && unlistenTaskFinished();
      unlistenDebug && unlistenDebug();
    };
  }, []);

  useEffect(() => {
    if (!window.__TAURI_INTERNALS__) return;
    const id = setTimeout(() => {
      invoke('save_workspace_session', {
        session: {
          open_files: openFiles.map(f => f.path),
          active_file: activePath,
          recent_projects: projectRoot ? [projectRoot] : [],
        }
      }).catch(console.error);
    }, 800);
    return () => clearTimeout(id);
  }, [openFiles, activePath, projectRoot]);

  const sendLspNotification = (method, params) => {
    if (window.__TAURI_INTERNALS__) {
      const msg = JSON.stringify({ jsonrpc: "2.0", method, params });
      invoke("send_lsp_message", { message: msg }).catch(console.error);
    }
  };

  const handleFileClick = async (path) => {
    const existingIndex = openFiles.findIndex(f => f.path === path);
    if (existingIndex !== -1) {
      setActiveTabIndex(existingIndex);
      const model = modelsRef.current.get(path);
      if (model && editorRef.current) editorRef.current.setModel(model);
      setIsPaletteOpen(false);
      return;
    }

    try {
      let content;
      if (window.__TAURI_INTERNALS__) {
        const server = getServerForPath(path);
        if (server?.command && activeLanguageServer.current !== server.command) {
          invoke("start_lsp", { serverPath: server.command }).catch(console.error);
          activeLanguageServer.current = server.command;
        }
        content = await invoke("open_file", { path });
      } else {
        content = `// Mock content for ${path}`;
      }

      const model = monacoRef.current.editor.createModel(
        content,
        getLanguageFromExtension(path),
        monacoRef.current.Uri.file(path)
      );
      modelsRef.current.set(path, model);
      
      const newFiles = [...openFiles, { path, isDirty: false }];
      setOpenFiles(newFiles);
      setActiveTabIndex(newFiles.length - 1);
      editorRef.current.setModel(model);
      setShowGitDiffEditor(false);
      setIsPaletteOpen(false);

      sendLspNotification("textDocument/didOpen", {
        textDocument: {
          uri: model.uri.toString(),
          languageId: getLanguageFromExtension(path),
          version: 1,
          text: content
        }
      });
    } catch (error) {
      console.error("Open file error:", error);
    }
  };

  const handleTabClick = (index) => {
    setActiveTabIndex(index);
    const path = openFiles[index].path;
    const model = modelsRef.current.get(path);
    if (model && editorRef.current) editorRef.current.setModel(model);
  };

  const handleCloseTab = (index) => {
    const file = openFiles[index];
    if (file.isDirty) {
      if (!window.confirm(`${file.path.split('/').pop()} has unsaved changes. Close anyway?`)) {
        return;
      }
    }

    const newFiles = openFiles.filter((_, i) => i !== index);
    setOpenFiles(newFiles);
    
    if (index === activeTabIndex) {
      if (newFiles.length > 0) {
        const nextIndex = Math.max(0, index - 1);
        setActiveTabIndex(nextIndex);
        const model = modelsRef.current.get(newFiles[nextIndex].path);
        if (model && editorRef.current) editorRef.current.setModel(model);
      } else {
        setActiveTabIndex(-1);
        if (editorRef.current) editorRef.current.setModel(null);
      }
    } else if (index < activeTabIndex) {
      setActiveTabIndex(activeTabIndex - 1);
    }
  };

  const handleNewFile = async (parentPath) => {
    const name = window.prompt("Enter file name:");
    if (name) {
      const path = parentPath === "." ? name : `${parentPath}/${name}`;
      try {
        await invoke("create_file", { path });
        fetchTree();
        handleFileClick(path);
      } catch (e) { alert(e); }
    }
  };

  const handleNewFolder = async (parentPath) => {
    const name = window.prompt("Enter folder name:");
    if (name) {
      const path = parentPath === "." ? name : `${parentPath}/${name}`;
      try {
        await invoke("create_dir", { path });
        fetchTree();
      } catch (e) { alert(e); }
    }
  };

  const handleDeleteItem = async (path) => {
    if (window.confirm(`Delete ${path}?`)) {
      try {
        await invoke("delete_file", { path });
        fetchTree();
        // Close tab if open
        const index = openFiles.findIndex(f => f.path === path);
        if (index !== -1) handleCloseTab(index);
      } catch (e) { alert(e); }
    }
  };

  const handleRenameItem = async (oldPath) => {
    const newName = window.prompt("Enter new name:", oldPath.split('/').pop());
    if (newName) {
      const parent = oldPath.includes('/') ? oldPath.substring(0, oldPath.lastIndexOf('/')) : ".";
      const newPath = parent === "." ? newName : `${parent}/${newName}`;
      try {
        await invoke("rename_file", { oldPath, newPath });
        fetchTree();
        
        // Update open files and models
        const index = openFiles.findIndex(f => f.path === oldPath);
        if (index !== -1) {
          const model = modelsRef.current.get(oldPath);
          modelsRef.current.delete(oldPath);
          
          const newModel = monacoRef.current.editor.createModel(
            model.getValue(),
            getLanguageFromExtension(newPath),
            monacoRef.current.Uri.file(newPath)
          );
          modelsRef.current.set(newPath, newModel);
          
          setOpenFiles(prev => prev.map(f => f.path === oldPath ? { ...f, path: newPath } : f));
          model.dispose();
          if (index === activeTabIndex) editorRef.current.setModel(newModel);
        }
      } catch (e) { alert(e); }
    }
  };

  useEffect(() => {
    const handleGlobalKeyDown = (e) => {
      // Command Palette (Ctrl+Shift+P)
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        openPalette('commands');
        return;
      }

      // Quick Open (Ctrl+P)
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        openPalette('mixed');
        return;
      }
      
      // Sidebar Toggle (Ctrl+B)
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

      // Find (Ctrl+F)
      if ((e.ctrlKey || e.metaKey) && e.key === 'f') {
        e.preventDefault();
        if (editorRef.current) {
          editorRef.current.focus();
          editorRef.current.trigger('editor', 'actions.find');
          setFindIsOpen(true);
        }
      }

      // Replace (Ctrl+H)
      if ((e.ctrlKey || e.metaKey) && e.key === 'h') {
        e.preventDefault();
        if (editorRef.current) {
          editorRef.current.focus();
          editorRef.current.trigger('editor', 'editor.action.startFindReplaceAction');
          setReplaceIsOpen(true);
        }
      }

      // Settings (Ctrl+,)
      if ((e.ctrlKey || e.metaKey) && e.key === ',') {
        e.preventDefault();
        setIsSettingsOpen(true);
      }

      // New File (Ctrl+N)
      if ((e.ctrlKey || e.metaKey) && e.key === 'n') {
        e.preventDefault();
        handleNewFile(".");
      }

      // Shortcuts (Ctrl+K then Ctrl+S)
      if (e.ctrlKey || e.metaKey) {
        if (e.key === 'k') {
          const handleKeyUp = (e2) => {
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

      // Escape close
      if (e.key === 'Escape') {
        if (isPaletteOpen) setIsPaletteOpen(false);
        if (isSettingsOpen) setIsSettingsOpen(false);
        if (isShortcutsOpen) setIsShortcutsOpen(false);
        if (findIsOpen || replaceIsOpen) {
          editorRef.current?.trigger('editor', 'closeFindWidget');
          setFindIsOpen(false);
          setReplaceIsOpen(false);
        }
      }
    };

    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, [sidebarCollapsed, sidebarWidth, lastSidebarWidth, isPaletteOpen, isSettingsOpen, isShortcutsOpen, findIsOpen, replaceIsOpen]);

  const handleSave = async () => {
    const model = editorRef.current?.getModel();
    if (!model) return;

    if (formatOnSave) {
      await editorRef.current?.getAction('editor.action.formatDocument')?.run().catch(() => {});
    }

    const path = model.uri.fsPath;
    const content = model.getValue();

    try {
      if (window.__TAURI_INTERNALS__) {
        await invoke("save_file", { path, content });
        console.log(`Saved ${path}`);
      } else {
        console.log(`Mock save: ${path}`);
      }
      
      // Reset dirty state
      setOpenFiles(prev => prev.map(f => 
        f.path === path ? { ...f, isDirty: false } : f
      ));
    } catch (error) {
      console.error("Failed to save file:", error);
      alert(`Error saving file: ${error}`);
    }
  };

  useEffect(() => {
    const handleMouseMove = (e) => {
      if (isResizingSidebar.current) {
        const newWidth = Math.max(150, Math.min(600, e.clientX - 50));
        setSidebarWidth(newWidth);
      } else if (isResizingTerminal.current) {
        const newHeight = Math.max(50, Math.min(600, window.innerHeight - e.clientY - 30));
        setTerminalHeight(newHeight);
      }
    };

    const handleMouseUp = () => {
      isResizingSidebar.current = false;
      isResizingTerminal.current = false;
      document.body.style.cursor = 'default';
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    return () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, []);

  const registeredLanguages = useRef(new Set());

  const mapLspKindToMonacoKind = (monaco, kind) => {
    const k = monaco.languages.CompletionItemKind;
    const mapping = {
      1: k.Text, 2: k.Method, 3: k.Function, 4: k.Constructor, 5: k.Field,
      6: k.Variable, 7: k.Class, 8: k.Interface, 9: k.Module, 10: k.Property,
      11: k.Unit, 12: k.Value, 13: k.Enum, 14: k.Keyword, 15: k.Snippet,
      16: k.Color, 17: k.File, 18: k.Reference, 19: k.Folder, 20: k.EnumMember,
      21: k.Constant, 22: k.Struct, 23: k.Event, 24: k.Operator, 25: k.TypeParameter,
    };
    return mapping[kind] || k.Text;
  };

  const handleEditorDidMount = (editor, monaco) => {
    editorRef.current = editor;
    monacoRef.current = monaco;

    // Define Custom Hime Themes
    monaco.editor.defineTheme('hime-darcula', {
      base: 'vs-dark',
      inherit: true,
      rules: [
        { token: 'keyword', foreground: 'cc7832' },
        { token: 'identifier', foreground: 'a9b7c6' },
        { token: 'string', foreground: '6a8759' },
        { token: 'number', foreground: '6897bb' },
        { token: 'comment', foreground: '808080', fontStyle: 'italic' },
        { token: 'tag', foreground: '569cd6' },
        { token: 'tag.js', foreground: '569cd6' },
        { token: 'tag.jsx', foreground: '569cd6' },
        { token: 'tag.ts', foreground: '569cd6' },
        { token: 'tag.tsx', foreground: '569cd6' },
        { token: 'delimiter', foreground: 'a9b7c6' },
        { token: 'delimiter.bracket', foreground: 'a9b7c6' },
        { token: 'delimiter.parenthesis', foreground: 'a9b7c6' },
        { token: 'delimiter.html', foreground: '808080' },
        { token: 'attribute.name', foreground: '9cdcfe' },
        { token: 'attribute.name.jsx', foreground: '9cdcfe' },
        { token: 'attribute.name.tsx', foreground: '9cdcfe' },
        { token: 'attribute.value', foreground: 'ce9178' },
      ],
      colors: {
        'editor.background': '#2B2D30',
      }
    });

    monaco.editor.defineTheme('hime-light', {
      base: 'vs',
      inherit: true,
      rules: [
        { token: 'keyword', foreground: '0000ff' },
        { token: 'string', foreground: 'a31515' },
        { token: 'comment', foreground: '008000', fontStyle: 'italic' },
        { token: 'tag', foreground: '0000ff' },
        { token: 'tag.js', foreground: '0000ff' },
        { token: 'tag.jsx', foreground: '0000ff' },
        { token: 'tag.tsx', foreground: '0000ff' },
        { token: 'attribute.name', foreground: 'ff0000' },
        { token: 'attribute.name.jsx', foreground: 'ff0000' },
        { token: 'attribute.name.tsx', foreground: 'ff0000' },
      ],
      colors: {
        'editor.background': '#FFFFFF',
      }
    });

    // Configure TypeScript/JavaScript for JSX
    monaco.languages.typescript.typescriptDefaults.setCompilerOptions({
      jsx: monaco.languages.typescript.JsxEmit.React,
      allowNonTsExtensions: true,
      target: monaco.languages.typescript.ScriptTarget.Latest,
    });
    
    monaco.languages.typescript.javascriptDefaults.setCompilerOptions({
      jsx: monaco.languages.typescript.JsxEmit.React,
      allowNonTsExtensions: true,
      target: monaco.languages.typescript.ScriptTarget.Latest,
    });

    // Apply current theme
    const theme = settings.theme === 'light' ? 'hime-light' : 'hime-darcula';
    monaco.editor.setTheme(theme);

    // Set initial theme and font from settings
    if (settings.font_size) {
      editor.updateOptions({ fontSize: settings.font_size });
    }
    
    let monacoTheme = 'hime-darcula';
    if (settings.theme === 'light') {
      monacoTheme = 'hime-light';
    } else if (settings.theme === 'system') {
      const isDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
      monacoTheme = isDark ? 'hime-darcula' : 'hime-light';
    }
    monaco.editor.setTheme(monacoTheme);

    // Register Completion Providers for all supported languages
    const languages = ['rust', 'javascript', 'typescript', 'html', 'css', 'json', 'markdown', 'toml'];
    languages.forEach(lang => {
      if (registeredLanguages.current.has(lang)) return;
      
      monaco.languages.registerCompletionItemProvider(lang, {
        triggerCharacters: ['.', ':', '>', '('],
        provideCompletionItems: async (model, position) => {
          try {
            const result = await sendLspRequest("textDocument/completion", {
              textDocument: { uri: model.uri.toString() },
              position: { line: position.lineNumber - 1, character: position.column - 1 }
            });

            if (!result) return { suggestions: [] };

            const items = Array.isArray(result) ? result : result.items;
            const word = model.getWordUntilPosition(position);
            
            return {
              suggestions: items.map(item => {
                const range = {
                  startLineNumber: position.lineNumber,
                  endLineNumber: position.lineNumber,
                  startColumn: word.startColumn,
                  endColumn: word.endColumn
                };

                if (item.textEdit) {
                  const editRange = item.textEdit.range || item.textEdit.replace;
                  if (editRange) {
                    range.startLineNumber = editRange.start.line + 1;
                    range.startColumn = editRange.start.character + 1;
                    range.endLineNumber = editRange.end.line + 1;
                    range.endColumn = editRange.end.character + 1;
                  }
                }

                return {
                  label: item.label,
                  kind: mapLspKindToMonacoKind(monaco, item.kind),
                  insertText: (item.textEdit ? item.textEdit.newText : (item.insertText || item.label)),
                  insertTextRules: item.insertTextFormat === 2 ? monaco.languages.CompletionItemInsertTextRule.InsertAsSnippet : 0,
                  documentation: typeof item.documentation === 'object' ? { value: item.documentation.value } : item.documentation,
                  detail: item.detail,
                  range: range,
                  sortText: item.sortText,
                  filterText: item.filterText,
                };
              })
            };
          } catch (e) {
            console.error("Completion error:", e);
            return { suggestions: [] };
          }
        }
      });
      monaco.languages.registerHoverProvider(lang, {
        provideHover: async (model, position) => {
          const result = await sendLspRequest('textDocument/hover', {
            textDocument: { uri: model.uri.toString() },
            position: { line: position.lineNumber - 1, character: position.column - 1 }
          }).catch(() => null);
          const value = typeof result?.contents === 'string' ? result.contents : (result?.contents || []).map(c => c.value || c).join('\n');
          return value ? { contents: [{ value }] } : null;
        }
      });
      monaco.languages.registerDefinitionProvider(lang, {
        provideDefinition: async (model, position) => {
          const result = await sendLspRequest('textDocument/definition', {
            textDocument: { uri: model.uri.toString() },
            position: { line: position.lineNumber - 1, character: position.column - 1 }
          }).catch(() => null);
          const loc = Array.isArray(result) ? result[0] : result;
          if (!loc?.uri || !loc.range) return null;
          return { uri: monaco.Uri.parse(loc.uri), range: new monaco.Range(loc.range.start.line + 1, loc.range.start.character + 1, loc.range.end.line + 1, loc.range.end.character + 1) };
        }
      });
      monaco.languages.registerRenameProvider(lang, {
        provideRenameEdits: async (model, position, newName) => {
          const edit = await sendLspRequest('textDocument/rename', {
            textDocument: { uri: model.uri.toString() },
            position: { line: position.lineNumber - 1, character: position.column - 1 },
            newName
          }).catch(() => null);
          if (!edit?.changes) return { edits: [] };
          return { edits: Object.entries(edit.changes).flatMap(([uri, edits]) => edits.map(e => ({ resource: monaco.Uri.parse(uri), edit: { range: new monaco.Range(e.range.start.line + 1, e.range.start.character + 1, e.range.end.line + 1, e.range.end.character + 1), text: e.newText } }))) };
        }
      });
      monaco.languages.registerDocumentFormattingEditProvider(lang, {
        provideDocumentFormattingEdits: async (model) => {
          const edits = await sendLspRequest('textDocument/formatting', {
            textDocument: { uri: model.uri.toString() },
            options: { tabSize: 2, insertSpaces: true }
          }).catch(() => []);
          return (edits || []).map(e => ({ range: new monaco.Range(e.range.start.line + 1, e.range.start.character + 1, e.range.end.line + 1, e.range.end.character + 1), text: e.newText }));
        }
      });
      registeredLanguages.current.add(lang);
    });

    // Track Cursor Position
    editor.onDidChangeCursorPosition((e) => {
      setCursorPos({ ln: e.position.lineNumber, col: e.position.column });
    });

    // LSP didChange (debounced)
    let debounceTimer;
    editor.onDidChangeModelContent(() => {
      // Mark as dirty
      const model = editor.getModel();
      if (model) {
        const path = model.uri.fsPath;
        setOpenFiles(prev => prev.map(f => 
          f.path === path ? { ...f, isDirty: true } : f
        ));
      }

      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        const model = editor.getModel();
        if (model) {
          sendLspNotification("textDocument/didChange", {
            textDocument: {
              uri: model.uri.toString(),
              version: (model.version || 0) + 1
            },
            contentChanges: [{ text: model.getValue() }]
          });
          model.version = (model.version || 0) + 1;
        }
      }, 500);
    });

    // Add Save Command (Ctrl+S / Cmd+S)
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, handleSave);
  };

  const handleFontChange = (newSize) => {
    const size = Math.max(6, Math.min(72, newSize));
    setSettings(prev => ({ ...prev, font_size: size }));
    editorRef.current?.updateOptions({ fontSize: size });
  };

  const handleOpenFilePicker = async () => {
    try {
      const path = await invoke("open_file_picker");
      if (path && path !== "Cancelled") {
        await invoke("set_project_root", { path });
        await fetchTree();
        setOpenFiles([]);
        setActiveTabIndex(-1);
        editorRef.current?.setModel(null);
        modelsRef.current.forEach(model => model.dispose());
        modelsRef.current.clear();
        handleSettingsChange({ ...settings, last_project: path });
      }
    } catch (e) { console.error(e); }
  };

  const handleSaveAll = async () => {
    for (let i = 0; i < openFiles.length; i++) {
      if (openFiles[i].isDirty) {
        const path = openFiles[i].path;
        const model = modelsRef.current.get(path);
        if (model) {
          await invoke("save_file", { path, content: model.getValue() });
          setOpenFiles(prev => prev.map((f, idx) => idx === i ? { ...f, isDirty: false } : f));
        }
      }
    }
  };

  const openPalette = (mode = 'mixed') => {
    setPaletteMode(mode);
    setIsPaletteOpen(true);
  };

  const openProblem = async (problem) => {
    await handleFileClick(problem.path);
    setTimeout(() => {
      editorRef.current?.setPosition({ lineNumber: problem.line, column: problem.column });
      editorRef.current?.revealLineInCenter(problem.line);
      editorRef.current?.focus();
    }, 50);
  };

  const addTerminal = () => {
    const id = `terminal-${Date.now()}`;
    setTerminals(prev => [...prev, { id, title: `Terminal ${prev.length + 1}` }]);
    setActiveTerminalId(id);
    setTerminalHeight(220);
  };

  const closeTerminal = (id) => {
    if (terminals.length <= 1) return;
    setTerminals(prev => prev.filter(t => t.id !== id));
    if (activeTerminalId === id) setActiveTerminalId(terminals.find(t => t.id !== id)?.id || 'default');
  };

  const startDebug = async () => {
    if (!window.__TAURI_INTERNALS__) return;
    setActivePanel('debug');
    const sessionId = await invoke('start_debug_session', { adapter: 'mock-dap' });
    setDebugSession(sessionId);
  };

  const openExternalLink = (url) => {
    if (window.__TAURI_INTERNALS__) {
      invoke("plugin:opener|open", { path: url }).catch(console.error);
    } else {
      window.open(url, '_blank');
    }
  };

  const writeToTerminal = (data) => {
    if (window.__TAURI_INTERNALS__) {
      invoke("write_to_terminal", { data }).catch(console.error);
    }
  };

  const handleRunFile = () => {
    const file = openFiles[activeTabIndex];
    if (file) {
      // Logic to run based on extension
      const ext = file.path.split('.').pop();
      let cmd = "";
      if (ext === 'js') cmd = `node ${file.path}`;
      else if (ext === 'py') cmd = `python ${file.path}`;
      else if (ext === 'rs') cmd = `cargo run`;
      
      if (cmd) {
        setTerminalHeight(200);
        setTimeout(() => writeToTerminal(cmd + "\r"), 100);
      } else {
        alert("No run configuration for this file type");
      }
    }
  };

  const [activeMenu, setActiveMenu] = useState(null);

  const menus = {
    file: {
      label: 'File',
      items: [
        { label: 'New File...', shortcut: 'Ctrl+N', action: () => handleNewFile(".") },
        { label: 'New Folder...', action: () => handleNewFolder(".") },
        { type: 'divider' },
        { label: 'Open Folder...', shortcut: 'Ctrl+O', action: handleOpenFilePicker },
        { type: 'divider' },
        { label: 'Save', shortcut: 'Ctrl+S', action: handleSave },
        { label: 'Save All', action: handleSaveAll },
        { type: 'divider' },
        { label: 'Settings', shortcut: 'Ctrl+,', action: () => setIsSettingsOpen(true) },
        { label: 'Keyboard Shortcuts', shortcut: 'Ctrl+K Ctrl+S', action: () => setIsShortcutsOpen(true) },
        { type: 'divider' },
        { label: 'Close Editor', shortcut: 'Ctrl+W', action: () => handleCloseTab(activeTabIndex) },
        { label: 'Exit', action: () => { if (window.__TAURI_INTERNALS__) { window.close(); } } },
      ]
    },
    edit: {
      label: 'Edit',
      items: [
        { label: 'Undo', shortcut: 'Ctrl+Z', action: () => editorRef.current?.trigger('source', 'undo') },
        { label: 'Redo', shortcut: 'Ctrl+Y', action: () => editorRef.current?.trigger('source', 'redo') },
        { type: 'divider' },
        { label: 'Cut', shortcut: 'Ctrl+X', action: () => { editorRef.current?.focus(); document.execCommand('cut'); } },
        { label: 'Copy', shortcut: 'Ctrl+C', action: () => { editorRef.current?.focus(); document.execCommand('copy'); } },
        { label: 'Paste', shortcut: 'Ctrl+V', action: () => { editorRef.current?.focus(); document.execCommand('paste'); } },
        { type: 'divider' },
        { label: 'Find', shortcut: 'Ctrl+F', action: () => editorRef.current?.trigger('actions', 'actions.find') },
        { label: 'Replace', shortcut: 'Ctrl+H', action: () => editorRef.current?.trigger('actions', 'editor.action.startFindReplaceAction') },
      ]
    },
    selection: {
      label: 'Selection',
      items: [
        { label: 'Select All', shortcut: 'Ctrl+A', action: () => editorRef.current?.setSelection(editorRef.current?.getModel().getFullModelRange()) },
        { type: 'divider' },
        { label: 'Copy Line Up', shortcut: 'Shift+Alt+Up', action: () => editorRef.current?.trigger('actions', 'editor.action.copyLinesUpAction') },
        { label: 'Copy Line Down', shortcut: 'Shift+Alt+Down', action: () => editorRef.current?.trigger('actions', 'editor.action.copyLinesDownAction') },
        { label: 'Move Line Up', shortcut: 'Alt+Up', action: () => editorRef.current?.trigger('actions', 'editor.action.moveLinesUpAction') },
        { label: 'Move Line Down', shortcut: 'Alt+Down', action: () => editorRef.current?.trigger('actions', 'editor.action.moveLinesDownAction') },
      ]
    },
    view: {
      label: 'View',
      items: [
        { label: 'Command Palette...', shortcut: 'Ctrl+Shift+P', action: () => openPalette('commands') },
        { type: 'divider' },
        { label: 'Toggle Explorer', shortcut: 'Ctrl+B', action: () => setSidebarCollapsed(!sidebarCollapsed) },
        { label: 'Toggle Terminal', shortcut: 'Ctrl+`', action: () => setTerminalHeight(terminalHeight === 0 ? 200 : 0) },
        { type: 'divider' },
        { label: 'Zoom In', shortcut: 'Ctrl+=', action: () => handleFontChange(settings.font_size + 1) },
        { label: 'Zoom Out', shortcut: 'Ctrl+-', action: () => handleFontChange(settings.font_size - 1) },
        { label: 'Reset Zoom', shortcut: 'Ctrl+0', action: () => handleFontChange(14) },
      ]
    },
    go: {
      label: 'Go',
      items: [
        { label: 'Go to File...', shortcut: 'Ctrl+P', action: () => openPalette('mixed') },
        { label: 'Go to Line...', shortcut: 'Ctrl+G', action: () => editorRef.current?.trigger('actions', 'editor.action.gotoLine') },
        { type: 'divider' },
        { label: 'Next Problem', shortcut: 'F8', action: () => editorRef.current?.trigger('actions', 'editor.action.marker.next') },
        { label: 'Previous Problem', shortcut: 'Shift+F8', action: () => editorRef.current?.trigger('actions', 'editor.action.marker.prev') },
      ]
    },
    run: {
      label: 'Run',
      items: [
        { label: 'Run Active File', shortcut: 'F5', action: handleRunFile },
        { label: 'Start Debugging', action: () => alert("Debugger coming soon in Hime Native v2.0") },
      ]
    },
    terminal: {
      label: 'Terminal',
      items: [
        { label: 'New Terminal', shortcut: 'Ctrl+Shift+`', action: () => { setTerminalHeight(200); } },
        { label: 'Clear Terminal', action: () => writeToTerminal("clear\r") },
      ]
    },
    help: {
      label: 'Help',
      items: [
        { label: 'Welcome', action: () => alert("Welcome to Hime Native IDE - The high performance code editor.") },
        { label: 'Documentation', action: () => openExternalLink("https://github.com/leywin/hime-native") },
        { label: 'Show All Commands', action: () => openPalette('commands') },
        { type: 'divider' },
        { label: 'About Hime Native', action: () => alert("Hime Native IDE v1.0.0\nBuilt with React, Tauri and Monaco.") },
      ]
    }
  };

  const paletteCommands = [
    { icon: '💾', label: 'File: Save', detail: 'Save active editor', action: handleSave },
    { icon: '💾', label: 'File: Save All', detail: 'Save every dirty tab', action: handleSaveAll },
    { icon: '📂', label: 'File: Open Folder', detail: 'Select project root', action: handleOpenFilePicker },
    { icon: '📄', label: 'File: New File', detail: 'Create file in project root', action: () => handleNewFile('.') },
    { icon: '📁', label: 'File: New Folder', detail: 'Create folder in project root', action: () => handleNewFolder('.') },
    { icon: '🔍', label: 'Search: Project Search', detail: 'Open search panel', action: () => { setActivePanel('search'); setSidebarCollapsed(false); } },
    { icon: '🌿', label: 'Git: Refresh Status', detail: 'Reload source control changes', action: () => { setActivePanel('source'); setSidebarCollapsed(false); refreshGitStatus(); } },
    { icon: '🌿', label: 'Git: Show Diff', detail: 'Show full working tree diff', action: () => loadGitDiff(null) },
    { icon: '⚠️', label: 'Problems: Show Problems', detail: 'Open diagnostics panel', action: () => { setActivePanel('problems'); setSidebarCollapsed(false); } },
    { icon: '▶️', label: 'Tasks: Run Current Task', detail: taskCommand, action: () => runTask() },
    { icon: '▶️', label: 'Tasks: npm run build', detail: 'Run frontend build', action: () => { setTaskCommand('npm run build'); runTask('npm run build'); } },
    { icon: '▶️', label: 'Tasks: cargo check', detail: 'Run Rust check', action: () => { setTaskCommand('cd src-tauri && cargo check'); runTask('cd src-tauri && cargo check'); } },
    { icon: '✨', label: `Editor: ${formatOnSave ? 'Disable' : 'Enable'} Format On Save`, detail: 'Toggle format before saving', action: () => setFormatOnSave(v => !v) },
    { icon: '🐞', label: 'Debug: Start Session', detail: 'Start DAP scaffold session', action: startDebug },
    { icon: '🖥️', label: 'Terminal: Clear', detail: 'Clear integrated terminal', action: () => writeToTerminal('clear\r') },
    { icon: '🖥️', label: 'Terminal: Show', detail: 'Expand terminal panel', action: () => setTerminalHeight(200) },
    { icon: '🎨', label: 'View: Toggle Sidebar', detail: 'Show or hide side bar', action: () => setSidebarCollapsed(!sidebarCollapsed) },
    { icon: '⚙️', label: 'Preferences: Open Settings', detail: 'Open Hime settings', action: () => setIsSettingsOpen(true) },
    { icon: '⌨️', label: 'Preferences: Keyboard Shortcuts', detail: 'Show keyboard shortcuts', action: () => setIsShortcutsOpen(true) },
    { icon: '🔧', label: 'LSP: Restart Rust Analyzer', detail: 'Restart rust-analyzer', action: () => invoke('start_lsp', { serverPath: 'rust-analyzer' }).catch(console.error) },
  ];

  const renderSidebarPanel = () => {
    if (activePanel === 'search') {
      return <div className="side-panel-content">
        <h3>SEARCH</h3>
        <div className="panel-row">
          <input value={projectSearchQuery} onChange={e => setProjectSearchQuery(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') runProjectSearch(); }} placeholder="Search project..." />
          <button onClick={runProjectSearch}>Go</button>
        </div>
        <div className="panel-list">
          {projectSearchResults.map((match, index) => <div key={`${match.path}:${match.line}:${index}`} className="panel-item" onClick={() => handleFileClick(match.path)}>
            <strong>{match.path}:{match.line}</strong>
            <span>{match.preview}</span>
          </div>)}
        </div>
      </div>;
    }
    if (activePanel === 'problems') {
      return <div className="side-panel-content">
        <h3>PROBLEMS <span>{problems.length}</span></h3>
        <div className="panel-list">
          {problems.length === 0 && <div className="panel-empty">No diagnostics yet</div>}
          {problems.map((problem, index) => <div key={`${problem.uri}:${index}`} className="panel-item" onClick={() => openProblem(problem)}>
            <strong>{problem.severity} · {problem.path}:{problem.line}</strong>
            <span>{problem.message}</span>
          </div>)}
        </div>
      </div>;
    }
    if (activePanel === 'source') {
      return <div className="side-panel-content">
        <h3>SOURCE CONTROL</h3>
        <button onClick={refreshGitStatus}>Refresh</button>
        <div className="panel-list">
          {gitFiles.length === 0 && <div className="panel-empty">No changes or not a git repo</div>}
          {gitFiles.map(file => <div key={file.path} className="panel-item" onClick={() => loadGitDiff(file.path)}>
            <strong>{file.status || 'M'} · {file.path}</strong>
          </div>)}
        </div>
        {gitDiffText && <pre className="diff-preview">{gitDiffText}</pre>}
      </div>;
    }
    if (activePanel === 'tasks') {
      return <div className="side-panel-content">
        <h3>TASKS</h3>
        <div className="panel-row">
          <input value={taskCommand} onChange={e => setTaskCommand(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') runTask(); }} />
          <button onClick={() => runTask()} disabled={isTaskRunning}>{isTaskRunning ? 'Running...' : 'Run'}</button>
        </div>
        <div className="quick-tasks">
          {(detectedTasks.length ? detectedTasks : ['npm run build', 'npm run lint', 'cd src-tauri && cargo check', 'cargo test', 'npm test']).map(cmd => <button key={cmd} onClick={() => { setTaskCommand(cmd); runTask(cmd); }}>{cmd}</button>)}
        </div>
        {taskOutput && <pre className="task-output">Exit {taskOutput.code ?? 'unknown'}\n{taskOutput.stdout}{taskOutput.stderr}</pre>}
      </div>;
    }
    if (activePanel === 'debug') {
      return <div className="side-panel-content">
        <h3>DEBUGGER / DAP</h3>
        <button onClick={startDebug}>{debugSession ? 'Restart Debug Session' : 'Start Debug Session'}</button>
        {debugSession && <button onClick={() => invoke('send_debug_request', { sessionId: debugSession, command: 'continue', arguments: {} }).catch(console.error)}>Continue</button>}
        <div className="panel-list">
          {debugEvents.map((event, index) => <pre key={index} className="task-output">{JSON.stringify(event, null, 2)}</pre>)}
        </div>
      </div>;
    }

    return <>
      <div className="sidebar-header">
        <span>PROJECT</span>
        <small title={projectRoot}>{projectRoot.split('/').pop()}</small>
        <div style={{ display: 'flex', gap: '8px' }}>
          <span onClick={() => handleNewFile(".")} title="New File" style={{ cursor: 'pointer' }}>📄+</span>
          <span onClick={() => handleNewFolder(".")} title="New Folder" style={{ cursor: 'pointer' }}>📁+</span>
        </div>
      </div>
      <div style={{ overflowY: 'auto', flex: 1 }}>
        {fileTree.map((item) => <TreeItem key={item.path} item={item} onFileClick={handleFileClick} activePath={activePath} onDelete={handleDeleteItem} onRename={handleRenameItem} onNewFile={handleNewFile} onNewFolder={handleNewFolder} onLoadChildren={loadTreeChildren} />)}
      </div>
    </>;
  };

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

      <KeyboardShortcutsPanel
        isOpen={isShortcutsOpen}
        onClose={() => setIsShortcutsOpen(false)}
      />

      <CommandPalette 
        isOpen={isPaletteOpen} 
        onClose={() => setIsPaletteOpen(false)}
        files={flattenedFiles}
        commands={paletteCommands}
        mode={paletteMode}
        onSelect={handleFileClick}
      />
      
      {/* Top Menu Bar */}
      <div className="top-menu-bar">
        {Object.entries(menus).map(([key, menu]) => (
          <div 
            key={key} 
            className={`menu-item ${activeMenu === key ? 'active' : ''}`}
            onClick={() => setActiveMenu(activeMenu === key ? null : key)}
          >
            {menu.label}
            {activeMenu === key && (
              <div className="dropdown-menu">
                {menu.items.map((item, i) => (
                  item.type === 'divider' ? (
                    <div key={i} className="menu-divider" />
                  ) : (
                    <div 
                      key={i} 
                      className="dropdown-item" 
                      onClick={(e) => {
                        e.stopPropagation();
                        item.action();
                        setActiveMenu(null);
                      }}
                    >
                      <span>{item.label}</span>
                      {item.shortcut && <span className="shortcut">{item.shortcut}</span>}
                    </div>
                  )
                ))}
              </div>
            )}
          </div>
        ))}
        {activeMenu && <div style={{ position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, zIndex: 1000 }} onClick={() => setActiveMenu(null)} />}
      </div>

      {/* Tool Strip */}
      <div className="tool-strip">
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
        <div className={`tool-strip-icon ${activePanel === 'search' ? 'active' : ''}`} onClick={() => { setActivePanel('search'); setSidebarCollapsed(false); }} title="Project Search">🔍</div>
        <div className={`tool-strip-icon ${activePanel === 'source' ? 'active' : ''}`} onClick={() => { setActivePanel('source'); setSidebarCollapsed(false); refreshGitStatus(); }} title="Source Control">🌿</div>
        <div className={`tool-strip-icon ${activePanel === 'problems' ? 'active' : ''}`} onClick={() => { setActivePanel('problems'); setSidebarCollapsed(false); }} title="Problems">⚠️</div>
        <div className={`tool-strip-icon ${activePanel === 'tasks' ? 'active' : ''}`} onClick={() => { setActivePanel('tasks'); setSidebarCollapsed(false); }} title="Tasks">▶️</div>
        <div className={`tool-strip-icon ${activePanel === 'debug' ? 'active' : ''}`} onClick={() => { setActivePanel('debug'); setSidebarCollapsed(false); }} title="Debugger">🐞</div>
        <div className="tool-strip-icon" onClick={() => openPalette('mixed')} title="Quick Open (Ctrl+P)">⌘</div>
        <div className="tool-strip-icon" onClick={() => handleNewFile(".")} title="New File (Ctrl+N)">📄</div>
        <div className="tool-strip-icon" onClick={() => handleNewFolder(".")} title="New Folder">📁</div>
        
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
        
        <div style={{ flex: 1 }}></div>
        <div 
          className={`tool-strip-icon ${isSettingsOpen ? 'active' : ''}`} 
          onClick={() => setIsSettingsOpen(true)}
          title="Settings (Ctrl+,)"
        >
          ⚙️
        </div>
      </div>

      {/* Sidebar */}
      <div 
        className={`sidebar ${sidebarCollapsed ? 'collapsed' : 'resizable'}`}
        style={{ overflowY: sidebarCollapsed ? 'hidden' : 'auto' }}
      >
        {renderSidebarPanel()}
        
        {/* Sidebar Resizer */}
        <div 
          className="resizer-h" 
          onMouseDown={(e) => {
            isResizingSidebar.current = true;
            document.body.style.cursor = 'col-resize';
          }}
        />
      </div>

      {/* Editor Area */}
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
        <div className="tab-bar">
          {openFiles.map((file, index) => (
            <div 
              key={file.path} 
              className={`tab ${index === activeTabIndex ? 'active' : ''}`}
              onClick={() => handleTabClick(index)}
            >
              <span className="tab-name">{getIconFromExtension(file.path)} {file.path.split('/').pop()}</span>
              {file.isDirty && <span className="dirty-dot">●</span>}
              <span className="close-btn" onClick={(e) => { e.stopPropagation(); handleCloseTab(index); }}>×</span>
            </div>
          ))}
          {openFiles.length === 0 && (
            <div style={{ padding: '8px 15px', fontSize: '12px', color: 'var(--disabled-text)' }}>
              No files open
            </div>
          )}
        </div>
        <div style={{ flex: 1, minHeight: 0 }}>
          {showGitDiffEditor ? <DiffEditor
            height="100%"
            theme="hime-darcula"
            original={gitOriginal}
            modified={gitModified || gitDiffText}
            language="diff"
            options={{ readOnly: true, automaticLayout: true }}
          /> : <Editor
            height="100%"
            theme="hime-darcula"
            onMount={handleEditorDidMount}
            options={{
              minimap: { enabled: false },
              fontSize: 14,
              fontFamily: '"JetBrains Mono", monospace',
              backgroundColor: '#2B2D30',
              automaticLayout: true,
              padding: { top: 10 },
              scrollbar: {
                vertical: 'visible',
                horizontal: 'visible',
                useShadows: false,
                verticalHasArrows: false,
                horizontalHasArrows: false,
                verticalScrollbarSize: 10,
                horizontalScrollbarSize: 10
              }
            }}
          />}
        </div>
      </div>

      {/* Terminal Panel */}
      <div className="terminal-panel">
        <div 
          className="resizer-v" 
          onMouseDown={(e) => {
            isResizingTerminal.current = true;
            document.body.style.cursor = 'row-resize';
          }}
        />
        <div className="terminal-tabs">
          {terminals.map(term => <button key={term.id} className={term.id === activeTerminalId ? 'active' : ''} onClick={() => setActiveTerminalId(term.id)}>{term.title}</button>)}
          <button onClick={addTerminal}>+</button>
        </div>
        {terminals.map(term => <TerminalComponent key={term.id} terminalId={term.id} title={term.title} active={term.id === activeTerminalId} onClose={() => closeTerminal(term.id)} />)}
      </div>

      {/* Status Bar */}
      <div className="status-bar">
        <div className="status-bar-item" title="Git Branch">
          <span>🌿</span>
          <span>main</span>
        </div>
        
        <div style={{ flex: 1 }}></div>
        
        <div className="status-bar-item">
          Line {cursorPos.ln}, Column {cursorPos.col}
        </div>
        
        <div className="status-bar-item">
          UTF-8
        </div>
        
        <div className="status-bar-item">
          {activePath ? getLanguageFromExtension(activePath).toUpperCase() : "PLAIN TEXT"}
        </div>
      </div>
    </div>
  );
}

export default App;
