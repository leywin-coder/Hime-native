import { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import "./App.css";
import CommandPalette from "./components/CommandPalette";
import Toasts from "./components/Toasts";
import ActivityBar from "./components/ActivityBar";
import { getLanguageFromExtension } from "./utils/language";
import SettingsPanel from "./components/SettingsPanel";
import KeyboardShortcutsPanel from "./components/KeyboardShortcutsPanel";
import SidebarPanels from "./components/SidebarPanels";
import EditorArea from "./components/EditorArea";
import TerminalTabs from "./components/TerminalTabs";
import { useTerminals } from "./hooks/useTerminals";

// ... (getLanguageFromExtension and TreeItem components remain the same)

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
    last_project: '',
    nim_base_url: 'https://integrate.api.nvidia.com/v1',
    nim_model: 'meta/llama-3.1-70b-instruct',
    nim_api_key: '',
    nim_inline_enabled: true,
    nim_max_output_length: 512,
    nim_temperature: 0.2,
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
  const {
    terminals,
    activeTerminalId,
    setActiveTerminalId,
    addTerminal: addTerminalTab,
    closeTerminal,
  } = useTerminals();
  const [debugSession, setDebugSession] = useState(null);
  const [debugEvents, setDebugEvents] = useState([]);
  const [toasts, setToasts] = useState([]);
  const [isLoadingTree, setIsLoadingTree] = useState(true);
  const [recentProjects, setRecentProjects] = useState(() => JSON.parse(window.localStorage.getItem('hime.recentProjects') || '[]'));
  const [gitBranch, setGitBranch] = useState('No repo');
  const [lspStatus, setLspStatus] = useState('Idle');
  const [previewMode, setPreviewMode] = useState(null);
  const [outlineItems, setOutlineItems] = useState([]);
  const [autosaveEnabled, setAutosaveEnabled] = useState(() => window.localStorage.getItem('hime.autosave') === 'true');
  const [formatSettings, setFormatSettings] = useState(() => JSON.parse(window.localStorage.getItem('hime.formatSettings') || '{}'));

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
  const initializingLanguageServer = useRef(null);
  const isResizingSidebar = useRef(false);
  const isResizingTerminal = useRef(false);
  const openFilesRef = useRef(openFiles);
  const settingsRef = useRef(settings);
  const copilotStateRef = useRef({ lastStartedAt: 0, sequence: 0, cacheKey: '', cacheValue: '', disabledUntil: 0, failures: 0 });
  const copilotProviderDisposableRef = useRef(null);

  useEffect(() => {
    openFilesRef.current = openFiles;
  }, [openFiles]);

  useEffect(() => {
    settingsRef.current = settings;
    editorRef.current?.updateOptions?.({
      inlineSuggest: { enabled: Boolean(settings.nim_inline_enabled), mode: 'subword', showToolbar: 'onHover' },
    });
  }, [settings]);

  const activePath = activeTabIndex >= 0 ? openFiles[activeTabIndex].path : null;
  const activeFile = activeTabIndex >= 0 ? openFiles[activeTabIndex] : null;
  const getModelValueSafe = (pathOrModel) => {
    const model = typeof pathOrModel === 'string' ? modelsRef.current.get(pathOrModel) : pathOrModel;
    if (!model || model.isDisposed?.()) return '';
    try {
      return model.getValue();
    } catch (error) {
      console.debug('Model value unavailable:', error);
      return '';
    }
  };
  const activeFileContent = activePath ? getModelValueSafe(activePath) : '';
  const imageExtensions = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg', 'ico', 'avif']);
  const binaryExtensions = new Set(['exe', 'dll', 'so', 'dylib', 'zip', 'tar', 'gz', '7z', 'rar', 'pdf', 'woff', 'woff2', 'ttf', 'otf', 'mp3', 'mp4', 'mov']);
  const getExtension = (path = '') => path.split('.').pop()?.toLowerCase() || '';
  const isMarkdownFile = (path = '') => ['md', 'markdown', 'mdx'].includes(getExtension(path));
  const isImageFile = (path = '') => imageExtensions.has(getExtension(path));
  const isKnownBinaryFile = (path = '') => binaryExtensions.has(getExtension(path));
  const escapeHtml = (value = '') => value.replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
  const renderMarkdown = (value = '') => escapeHtml(value)
    .replace(/^### (.*)$/gm, '<h3>$1</h3>')
    .replace(/^## (.*)$/gm, '<h2>$1</h2>')
    .replace(/^# (.*)$/gm, '<h1>$1</h1>')
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\n/g, '<br />');
  const getPreviewImageSrc = (path) => {
    if (!path || !window.__TAURI_INTERNALS__) return '';
    try {
      return convertFileSrc(path);
    } catch (error) {
      console.debug('Image preview unavailable:', error);
      return '';
    }
  };

  const notify = (title, message = '', type = 'info', action = null) => {
    const id = `${Date.now()}-${Math.random()}`;
    setToasts(prev => [...prev, { id, title, message, type, action }].slice(-4));
    setTimeout(() => setToasts(prev => prev.filter(toast => toast.id !== id)), 3500);
  };

  const stripCodeFences = (value = '') => value
    .replace(/^```[\w-]*\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();

  const withTimeout = (promise, ms, message = 'Request timed out') => new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms);
    promise.then(
      value => {
        clearTimeout(timer);
        resolve(value);
      },
      error => {
        clearTimeout(timer);
        reject(error);
      }
    );
  });

  const sanitizeInlineCompletion = (value = '') => {
    const cleaned = stripCodeFences(String(value))
      .replace(/^\s*[/#* -]*(?:completion|insert|code)\s*:?\s*/i, '')
      .replace(/\n{4,}/g, '\n\n')
      .trimEnd();
    if (!cleaned || cleaned.length > 1200 || /^(sure|here(?:'s| is)|i can)/i.test(cleaned)) return '';
    return cleaned;
  };

  const invokeNimChat = async (messages, overrides = {}) => {
    if (!window.__TAURI_INTERNALS__) {
      throw new Error('AI Copilot requires the Tauri desktop runtime.');
    }
    const response = await invoke('nim_chat_completion', {
      request: {
        messages,
        max_output_length: overrides.maxOutputLength ?? settings.nim_max_output_length,
        temperature: overrides.temperature ?? settings.nim_temperature,
      }
    });
    return response?.content || '';
  };

  const buildCopilotPrompt = (model, position) => {
    const text = getModelValueSafe(model);
    const offset = model.getOffsetAt(position);
    const before = text.slice(Math.max(0, offset - 4000), offset);
    const after = text.slice(offset, Math.min(text.length, offset + 1200));
    return [
      { role: 'system', content: 'You are Hime Copilot. Return only the code that should be inserted at the cursor. No markdown fences, no explanation. Keep completions concise, usually one line or a small block.' },
      { role: 'user', content: `File: ${model.uri.fsPath || model.uri.path}\nLanguage: ${model.getLanguageId()}\n\nBefore cursor:\n${before}\n\nAfter cursor:\n${after}\n\nComplete at the cursor.` }
    ];
  };

  const getEditorSelectionPayload = () => {
    const editor = editorRef.current;
    const model = editor?.getModel();
    const selection = editor?.getSelection();
    if (!editor || !model || !selection || selection.isEmpty()) return null;
    return { editor, model, selection, text: model.getValueInRange(selection) };
  };

  const runSelectionAiCommand = async (kind) => {
    const payload = getEditorSelectionPayload();
    if (!payload) {
      notify('Select code first', 'Highlight code before running Explain, Fix, or Refactor.', 'warning');
      return;
    }
    const instructions = {
      explain: 'Explain the selected code clearly and concisely. Do not rewrite it.',
      fix: 'Return a corrected version of the selected code only. No markdown fences or explanation.',
      refactor: 'Return a refactored version of the selected code only. Preserve behavior. No markdown fences or explanation.',
    };
    notify(`Copilot ${kind}`, 'Sending selected code to NIM...', 'info');
    try {
      const content = await invokeNimChat([
        { role: 'system', content: `You are Hime Copilot. ${instructions[kind]}` },
        { role: 'user', content: `File: ${payload.model.uri.fsPath || payload.model.uri.path}\nLanguage: ${payload.model.getLanguageId()}\n\nSelected code:\n${payload.text}` }
      ], { maxOutputLength: kind === 'explain' ? 700 : settings.nim_max_output_length });
      const cleaned = stripCodeFences(content);
      if (kind === 'explain') {
        notify('Copilot explanation', cleaned.slice(0, 260), 'success');
        return;
      }
      payload.editor.executeEdits(`hime-copilot-${kind}`, [{ range: payload.selection, text: cleaned, forceMoveMarkers: true }]);
      payload.editor.focus();
      notify(`Copilot ${kind} applied`, 'Selected code was replaced with the AI result.', 'success');
    } catch (error) {
      notify(`Copilot ${kind} failed`, String(error), 'error');
    }
  };

  const rememberProject = useCallback((path) => {
    if (!path) return;
    setRecentProjects(prev => {
      const next = [path, ...prev.filter(item => item !== path)].slice(0, 6);
      window.localStorage.setItem('hime.recentProjects', JSON.stringify(next));
      return next;
    });
  }, []);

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
      const files = await invoke('git_status');
      setGitFiles(files);
      setGitBranch(files?.length ? 'Working tree' : 'Clean');
    } catch (error) {
      console.error('Failed to load git status:', error);
      setGitBranch('No repo');
    }
  };

  const loadGitDiff = async (path = null) => {
    if (!window.__TAURI_INTERNALS__) return;
    try {
      const diff = await invoke('git_diff', { path });
      setGitDiffText(diff);
      if (path) {
        const content = await invoke('git_diff_content', { path });
        setGitOriginal(content.original);
        setGitModified(content.modified);
      } else {
        setGitOriginal('');
        setGitModified(diff);
      }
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
      notify('Task started', command, 'info');
    } catch (error) {
      setTaskOutput({ code: -1, stdout: '', stderr: String(error) });
      setIsTaskRunning(false);
      notify('Task failed to start', String(error), 'error');
    }
  };

  const fetchTree = async () => {
    setIsLoadingTree(true);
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
    } finally {
      setIsLoadingTree(false);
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
    const savedLayout = JSON.parse(window.localStorage.getItem('hime.layout') || 'null');
    if (savedLayout) {
      setSidebarWidth(savedLayout.sidebarWidth ?? 250);
      setLastSidebarWidth(savedLayout.lastSidebarWidth ?? savedLayout.sidebarWidth ?? 250);
      setSidebarCollapsed(Boolean(savedLayout.sidebarCollapsed));
      setTerminalHeight(savedLayout.terminalHeight ?? 200);
      setTerminalCollapsed(Boolean(savedLayout.terminalCollapsed));
      setLastTerminalHeight(savedLayout.lastTerminalHeight ?? savedLayout.terminalHeight ?? 200);
      setActivePanel(savedLayout.activePanel || 'explorer');
    }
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
    window.localStorage.setItem('hime.layout', JSON.stringify({
      sidebarWidth,
      sidebarCollapsed,
      lastSidebarWidth,
      terminalHeight,
      terminalCollapsed,
      lastTerminalHeight,
      activePanel,
    }));
  }, [sidebarWidth, sidebarCollapsed, lastSidebarWidth, terminalHeight, terminalCollapsed, lastTerminalHeight, activePanel]);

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

  const ensureLanguageServerForPath = async (path) => {
    if (!window.__TAURI_INTERNALS__) return;
    const server = getServerForPath(path);
    if (!server?.command) return;
    if (activeLanguageServer.current === server.command || initializingLanguageServer.current === server.command) return;

    initializingLanguageServer.current = server.command;
    setLspStatus(`Starting ${server.command}`);
    try {
      await invoke("start_lsp", { serverPath: server.command });
      activeLanguageServer.current = server.command;
      await sendLspRequest("initialize", {
        processId: null,
        rootUri: projectRoot ? `file://${projectRoot}` : null,
        capabilities: {
          textDocument: {
            synchronization: { dynamicRegistration: false },
            completion: { completionItem: { snippetSupport: true, documentationFormat: ['markdown', 'plaintext'] } },
            hover: { contentFormat: ['markdown', 'plaintext'] },
            definition: {},
            rename: {},
            formatting: {},
          },
          workspace: { workspaceFolders: true },
        },
      }).catch(error => console.debug('LSP initialize failed:', error));
      sendLspNotification("initialized", {});
      setLspStatus(server.command);
    } catch (error) {
      activeLanguageServer.current = null;
      setLspStatus(`LSP failed: ${server.command}`);
      console.error('Failed to start language server:', error);
    } finally {
      if (initializingLanguageServer.current === server.command) initializingLanguageServer.current = null;
    }
  };

  const handleFileClick = async (path) => {
    const existingIndex = openFiles.findIndex(f => f.path === path);
    if (existingIndex !== -1) {
      setActiveTabIndex(existingIndex);
      setPreviewMode(openFiles[existingIndex].previewMode || null);
      const model = modelsRef.current.get(path);
      if (model && editorRef.current) editorRef.current.setModel(model);
      setIsPaletteOpen(false);
      return;
    }

    try {
      if (isImageFile(path)) {
        const newFiles = [...openFiles, { path, isDirty: false, previewMode: 'image' }];
        setOpenFiles(newFiles);
        setActiveTabIndex(newFiles.length - 1);
        setPreviewMode('image');
        editorRef.current?.setModel(null);
        setShowGitDiffEditor(false);
        setIsPaletteOpen(false);
        return;
      }
      if (isKnownBinaryFile(path)) {
        const newFiles = [...openFiles, { path, isDirty: false, previewMode: 'binary' }];
        setOpenFiles(newFiles);
        setActiveTabIndex(newFiles.length - 1);
        setPreviewMode('binary');
        editorRef.current?.setModel(null);
        setShowGitDiffEditor(false);
        setIsPaletteOpen(false);
        notify('Binary file not opened in editor', path, 'info');
        return;
      }
      let content;
      if (window.__TAURI_INTERNALS__) {
        await ensureLanguageServerForPath(path);
        content = await invoke("open_file", { path });
      } else {
        content = `// Mock content for ${path}`;
      }

      if (content.includes('\u0000')) {
        const newFiles = [...openFiles, { path, isDirty: false, previewMode: 'binary' }];
        setOpenFiles(newFiles);
        setActiveTabIndex(newFiles.length - 1);
        setPreviewMode('binary');
        editorRef.current?.setModel(null);
        notify('Binary file not opened in editor', path, 'info');
        return;
      }

      const draftKey = `hime.recovery.${path}`;
      const draft = window.localStorage.getItem(draftKey);
      if (draft && draft !== content && window.confirm(`Recover unsaved changes for ${path}?`)) {
        content = draft;
      }

      const model = monacoRef.current.editor.createModel(
        content,
        getLanguageFromExtension(path),
        monacoRef.current.Uri.file(path)
      );
      modelsRef.current.set(path, model);
      
      const newFiles = [...openFiles, { path, isDirty: Boolean(draft && draft === content), previewMode: isMarkdownFile(path) ? 'markdown' : null }];
      setOpenFiles(newFiles);
      setActiveTabIndex(newFiles.length - 1);
      setPreviewMode(isMarkdownFile(path) ? 'markdown' : null);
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
    setPreviewMode(openFiles[index].previewMode || null);
    const model = modelsRef.current.get(path);
    if (model && editorRef.current) {
      editorRef.current.setModel(model);
    } else if (editorRef.current) {
      editorRef.current.setModel(null);
    }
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
        setPreviewMode(newFiles[nextIndex].previewMode || null);
        const model = modelsRef.current.get(newFiles[nextIndex].path);
        if (model && editorRef.current) {
          editorRef.current.setModel(model);
        } else if (editorRef.current) {
          editorRef.current.setModel(null);
        }
      } else {
        setActiveTabIndex(-1);
        setPreviewMode(null);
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
            getModelValueSafe(model),
            getLanguageFromExtension(newPath),
            monacoRef.current.Uri.file(newPath)
          );
          modelsRef.current.set(newPath, newModel);
          
          setOpenFiles(prev => prev.map(f => f.path === oldPath ? { ...f, path: newPath } : f));
          if (!model.isDisposed?.()) model.dispose();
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
        if (activePanel !== 'explorer' || sidebarCollapsed) {
          setActivePanel('explorer');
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
    if (!model || model.isDisposed?.()) return;

    if (formatOnSave) {
      await editorRef.current?.getAction('editor.action.formatDocument')?.run().catch(() => {});
    }

    const path = model.uri.fsPath;
    const content = getModelValueSafe(model);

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
      window.localStorage.removeItem(`hime.recovery.${path}`);
      notify('Saved', path, 'success');
    } catch (error) {
      console.error("Failed to save file:", error);
      notify('Save failed', String(error), 'error');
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
    editor.updateOptions({
      inlineSuggest: { enabled: Boolean(settingsRef.current.nim_inline_enabled), mode: 'subword', showToolbar: 'onHover' },
      suggest: { preview: true },
    });
    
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
    if (!copilotProviderDisposableRef.current) {
      copilotProviderDisposableRef.current = monaco.languages.registerInlineCompletionsProvider(languages, {
        provideInlineCompletions: async (model, position, context, token) => {
          const empty = { items: [] };
          try {
            const currentSettings = settingsRef.current;
            const state = copilotStateRef.current;
            const now = Date.now();
            if (!currentSettings.nim_inline_enabled || !currentSettings.nim_model || !window.__TAURI_INTERNALS__ || now < state.disabledUntil) return empty;
            if (!model || model.isDisposed?.() || token?.isCancellationRequested) return empty;

            const version = model.getVersionId?.() ?? 0;
            const uri = model.uri.toString();
            const linePrefix = model.getLineContent(position.lineNumber).slice(0, position.column - 1);
            if (linePrefix.trim().length < 3 || /\s$/.test(linePrefix)) return empty;

            const key = `${uri}:${version}:${position.lineNumber}:${position.column}:${linePrefix.slice(-80)}`;
            if (state.cacheKey === key && state.cacheValue) {
              return { items: [{ insertText: state.cacheValue, range: new monaco.Range(position.lineNumber, position.column, position.lineNumber, position.column) }] };
            }

            const waitMs = Math.max(0, 900 - (now - state.lastStartedAt));
            if (waitMs > 0) {
              await new Promise(resolve => setTimeout(resolve, waitMs));
              if (token?.isCancellationRequested || model.isDisposed?.() || model.getVersionId?.() !== version) return empty;
            }

            state.lastStartedAt = Date.now();
            const sequence = ++state.sequence;
            const raw = await withTimeout(
              invokeNimChat(buildCopilotPrompt(model, position), { maxOutputLength: 96, temperature: 0.1 }),
              4500,
              'Inline completion timed out'
            );
            if (token?.isCancellationRequested || sequence !== copilotStateRef.current.sequence) return empty;
            if (model.isDisposed?.() || model.getVersionId?.() !== version) return empty;
            const currentPrefix = model.getLineContent(position.lineNumber).slice(0, position.column - 1);
            if (currentPrefix !== linePrefix) return empty;

            const insertText = sanitizeInlineCompletion(raw).replace(/^\s*\n/, '');
            if (!insertText || currentPrefix.endsWith(insertText)) return empty;
            state.cacheKey = key;
            state.cacheValue = insertText;
            state.failures = 0;
            return { items: [{ insertText, range: new monaco.Range(position.lineNumber, position.column, position.lineNumber, position.column) }] };
          } catch (error) {
            const state = copilotStateRef.current;
            state.failures += 1;
            if (state.failures >= 3) state.disabledUntil = Date.now() + 30000;
            console.debug('Copilot inline completion unavailable:', error);
            return empty;
          }
        },
        freeInlineCompletions: () => {}
      });
    }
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

    // LSP/recovery didChange (debounced). Keep typing side effects off Monaco's hot path.
    let debounceTimer;
    let recoveryTimer;
    editor.onDidChangeModelContent(() => {
      const model = editor.getModel();
      if (model) {
        const path = model.uri.fsPath || model.uri.path;
        const file = openFilesRef.current.find(f => f.path === path);
        if (file && !file.isDirty) {
          setOpenFiles(prev => prev.map(f => f.path === path ? { ...f, isDirty: true } : f));
        }
        clearTimeout(recoveryTimer);
        recoveryTimer = setTimeout(() => {
          try {
            if (!model.isDisposed?.()) window.localStorage.setItem(`hime.recovery.${path}`, getModelValueSafe(model));
          } catch (error) {
            console.debug('Recovery write skipped:', error);
          }
        }, 1000);
      }

      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        const model = editor.getModel();
        if (model && !model.isDisposed?.()) {
          sendLspNotification("textDocument/didChange", {
            textDocument: {
              uri: model.uri.toString(),
              version: (model.version || 0) + 1
            },
            contentChanges: [{ text: getModelValueSafe(model) }]
          });
          model.version = (model.version || 0) + 1;
          if (autosaveEnabled) handleSave();
        }
      }, 500);
    });

    // Add Save Command (Ctrl+S / Cmd+S)
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, handleSave);
    editor.addCommand(monaco.KeyCode.Tab, () => editor.trigger('hime-copilot', 'editor.action.inlineSuggest.commit'), 'inlineSuggestionVisible && !editorTextFocus || inlineSuggestionVisible');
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
        setProjectRoot(path);
        rememberProject(path);
        setOpenFiles([]);
        setActiveTabIndex(-1);
        editorRef.current?.setModel(null);
        modelsRef.current.forEach(model => model.dispose());
        modelsRef.current.clear();
        handleSettingsChange({ ...settings, last_project: path });
        notify('Project opened', path, 'success', { label: 'Show Explorer', onClick: () => { setActivePanel('explorer'); setSidebarCollapsed(false); } });
      }
    } catch (e) { console.error(e); }
  };

  const handleSaveAll = async () => {
    for (let i = 0; i < openFiles.length; i++) {
      if (openFiles[i].isDirty) {
        const path = openFiles[i].path;
        const model = modelsRef.current.get(path);
        if (model) {
          await invoke("save_file", { path, content: getModelValueSafe(model) });
          window.localStorage.removeItem(`hime.recovery.${path}`);
          setOpenFiles(prev => prev.map((f, idx) => idx === i ? { ...f, isDirty: false } : f));
        }
      }
    }
  };

  const openPalette = (mode = 'mixed') => {
    setPaletteMode(mode);
    setIsPaletteOpen(true);
  };

  const toggleActivityPanel = (panel, beforeOpen) => {
    if (activePanel === panel && !sidebarCollapsed) {
      setLastSidebarWidth(sidebarWidth);
      setSidebarCollapsed(true);
      return;
    }
    beforeOpen?.();
    setActivePanel(panel);
    setSidebarWidth(lastSidebarWidth);
    setSidebarCollapsed(false);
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
    addTerminalTab();
    setTerminalHeight(220);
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
        { type: 'divider' },
        { label: 'Copilot: Explain Selection', action: () => runSelectionAiCommand('explain') },
        { label: 'Copilot: Fix Selection', action: () => runSelectionAiCommand('fix') },
        { label: 'Copilot: Refactor Selection', action: () => runSelectionAiCommand('refactor') },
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
    { icon: '🤖', label: 'Copilot: Explain Selection', detail: 'Explain highlighted code with NIM', action: () => runSelectionAiCommand('explain') },
    { icon: '🤖', label: 'Copilot: Fix Selection', detail: 'Replace highlighted code with an AI fix', action: () => runSelectionAiCommand('fix') },
    { icon: '🤖', label: 'Copilot: Refactor Selection', detail: 'Replace highlighted code with an AI refactor', action: () => runSelectionAiCommand('refactor') },
    { icon: '🐞', label: 'Debug: Start Session', detail: 'Start DAP scaffold session', action: startDebug },
    { icon: '🖥️', label: 'Terminal: Clear', detail: 'Clear integrated terminal', action: () => writeToTerminal('clear\r') },
    { icon: '🖥️', label: 'Terminal: Show', detail: 'Expand terminal panel', action: () => setTerminalHeight(200) },
    { icon: '🎨', label: 'View: Toggle Sidebar', detail: 'Show or hide side bar', action: () => setSidebarCollapsed(!sidebarCollapsed) },
    { icon: '⚙️', label: 'Preferences: Open Settings', detail: 'Open Hime settings', action: () => setIsSettingsOpen(true) },
    { icon: '⌨️', label: 'Preferences: Keyboard Shortcuts', detail: 'Show keyboard shortcuts', action: () => setIsShortcutsOpen(true) },
    { icon: '🔧', label: 'LSP: Restart Rust Analyzer', detail: 'Restart rust-analyzer', action: () => invoke('start_lsp', { serverPath: 'rust-analyzer' }).catch(console.error) },
  ];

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
      <Toasts toasts={toasts} onDismiss={(id) => setToasts(prev => prev.filter(toast => toast.id !== id))} />
      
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

      <ActivityBar
        activePanel={activePanel}
        sidebarCollapsed={sidebarCollapsed}
        isSettingsOpen={isSettingsOpen}
        onTogglePanel={(panel) => toggleActivityPanel(panel, panel === 'source' ? refreshGitStatus : undefined)}
        onOpenPalette={openPalette}
        onOpenSettings={() => setIsSettingsOpen(true)}
      />

      {/* Sidebar */}
      <div 
        className={`sidebar ${sidebarCollapsed ? 'collapsed' : 'resizable'}`}
        style={{ overflowY: sidebarCollapsed ? 'hidden' : 'auto' }}
      >
        <SidebarPanels
          activePanel={activePanel}
          explorer={{
            projectRoot,
            fileTree,
            isLoading: isLoadingTree,
            activePath,
            onFileClick: handleFileClick,
            onDelete: handleDeleteItem,
            onRename: handleRenameItem,
            onNewFile: handleNewFile,
            onNewFolder: handleNewFolder,
            onLoadChildren: loadTreeChildren,
          }}
          search={{
            query: projectSearchQuery,
            results: projectSearchResults,
            onQueryChange: setProjectSearchQuery,
            onRunSearch: runProjectSearch,
            onOpenFile: handleFileClick,
          }}
          problems={{ problems, onOpenProblem: openProblem }}
          git={{ files: gitFiles, diffText: gitDiffText, onRefresh: refreshGitStatus, onLoadDiff: loadGitDiff }}
          tasks={{
            command: taskCommand,
            output: taskOutput,
            isRunning: isTaskRunning,
            detectedTasks,
            onCommandChange: setTaskCommand,
            onRunTask: runTask,
          }}
          debug={{ session: debugSession, events: debugEvents, onStartDebug: startDebug }}
          ai={{
            activePath,
            activeFileContent,
            settings: {
              nim_model: settings.nim_model,
              nim_temperature: settings.nim_temperature,
              nim_max_output_length: settings.nim_max_output_length,
            },
            hasNimCredentials: Boolean(settings.nim_api_key?.trim()),
            onOpenSettings: () => setIsSettingsOpen(true),
          }}
        />
        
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
      <EditorArea
        isDragOver={isDragOverEditor}
        openFiles={openFiles}
        activeTabIndex={activeTabIndex}
        showGitDiffEditor={showGitDiffEditor}
        gitOriginal={gitOriginal}
        gitModified={gitModified}
        gitDiffText={gitDiffText}
        onFileDrop={handleFileClick}
        onDragOverChange={setIsDragOverEditor}
        onTabClick={handleTabClick}
        onCloseTab={handleCloseTab}
        onEditorDidMount={handleEditorDidMount}
        activeFile={activeFile}
        previewMode={previewMode}
        markdownHtml={renderMarkdown(getModelValueSafe(activePath))}
        imageSrc={getPreviewImageSrc(activePath)}
        welcome={{
          projectRoot,
          recentProjects,
          onOpenFolder: handleOpenFilePicker,
          onOpenRecent: async (path) => {
            if (!window.__TAURI_INTERNALS__) return;
            await invoke('set_project_root', { path });
            setProjectRoot(path);
            rememberProject(path);
            await fetchTree();
          },
          onOpenSettings: () => setIsSettingsOpen(true),
          onOpenPalette: openPalette,
        }}
      />

      {/* Terminal Panel */}
      <div className="terminal-panel">
        <div 
          className="resizer-v" 
          onMouseDown={(e) => {
            isResizingTerminal.current = true;
            document.body.style.cursor = 'row-resize';
          }}
        />
        <TerminalTabs
          terminals={terminals}
          activeTerminalId={activeTerminalId}
          onActivate={setActiveTerminalId}
          onAdd={addTerminal}
          onClose={closeTerminal}
        />
      </div>

      {/* Status Bar */}
      <div className="status-bar">
        <div className="status-bar-item" title="Git Branch">
          <span>🌿</span>
          <span>{gitBranch}</span>
        </div>
        <div className="status-bar-item" title="Language server status">
          <span>🔧</span>
          <span>{lspStatus}</span>
        </div>
        <div className="status-bar-item" title="Task status">
          <span>▶</span>
          <span>{isTaskRunning ? 'Task running' : taskOutput?.code != null ? `Task exit ${taskOutput.code}` : 'No task'}</span>
        </div>
        
        <div style={{ flex: 1 }}></div>
        
        <div className="status-bar-item">
          Line {cursorPos.ln}, Column {cursorPos.col}
        </div>
        
        <div className="status-bar-item">
          UTF-8
        </div>
        <div className="status-bar-item">
          LF
        </div>
        
        <div className="status-bar-item">
          {activePath ? getLanguageFromExtension(activePath).toUpperCase() : "PLAIN TEXT"}
        </div>
      </div>
    </div>
  );
}

export default App;
