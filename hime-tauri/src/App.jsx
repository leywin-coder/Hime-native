import { Suspense, lazy, useState, useEffect, useRef, useMemo, useCallback } from "react";
import { convertFileSrc, invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import "./App.css";
import CommandPalette from "./components/CommandPalette";
import Toasts from "./components/Toasts";
import ActivityBar from "./components/ActivityBar";
import { getLanguageFromExtension, getLanguageLabelFromExtension, getMonacoLanguageFromExtension } from "./utils/language";
const SettingsPanel = lazy(() => import("./components/SettingsPanel"));
const KeyboardShortcutsPanel = lazy(() => import("./components/KeyboardShortcutsPanel"));
const SidebarPanels = lazy(() => import("./components/SidebarPanels"));
const EditorArea = lazy(() => import("./components/EditorArea"));
const TerminalTabs = lazy(() => import("./components/TerminalTabs"));
const AiPanel = lazy(() => import("./components/AiPanel"));
import { useTerminals } from "./hooks/useTerminals";
import { getNimPingFailureStatus, toNimModelView } from "./utils/nimModels";

// ... (getLanguageFromExtension and TreeItem components remain the same)

const DEFAULT_INLINE_COMPLETION_LANGUAGES = ['rust', 'javascript', 'typescript', 'html', 'css', 'json', 'markdown', 'toml'];
const DEFAULT_INLINE_COMPLETION_SETTINGS = {
  nim_inline_enabled: true,
  nim_inline_languages: DEFAULT_INLINE_COMPLETION_LANGUAGES,
  nim_inline_debounce_ms: 2500,
  nim_inline_timeout_ms: 7000,
  nim_inline_max_tokens: 96,
};

const DEFAULT_SYSTEM_SETTINGS = {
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

const normalizeInlineCompletionSettings = (settings = {}) => ({
  ...settings,
  ...Object.fromEntries(Object.entries(DEFAULT_SYSTEM_SETTINGS).map(([key, value]) => [key, settings[key] ?? value])),
  nim_inline_enabled: settings.nim_inline_enabled ?? DEFAULT_INLINE_COMPLETION_SETTINGS.nim_inline_enabled,
  nim_inline_languages: Array.isArray(settings.nim_inline_languages)
    ? settings.nim_inline_languages
    : DEFAULT_INLINE_COMPLETION_SETTINGS.nim_inline_languages,
  nim_inline_debounce_ms: Number.isFinite(Number(settings.nim_inline_debounce_ms))
    ? Number(settings.nim_inline_debounce_ms)
    : DEFAULT_INLINE_COMPLETION_SETTINGS.nim_inline_debounce_ms,
  nim_inline_timeout_ms: Number.isFinite(Number(settings.nim_inline_timeout_ms))
    ? Number(settings.nim_inline_timeout_ms)
    : DEFAULT_INLINE_COMPLETION_SETTINGS.nim_inline_timeout_ms,
  nim_inline_max_tokens: Number.isFinite(Number(settings.nim_inline_max_tokens))
    ? Number(settings.nim_inline_max_tokens)
    : DEFAULT_INLINE_COMPLETION_SETTINGS.nim_inline_max_tokens,
});

const TERMINAL_HISTORY_MAX_CHARS = 24000;
const TERMINAL_RECENT_OUTPUT_MAX_CHARS = 6000;
const TERMINAL_OUTPUT_FLUSH_MS = 120;
const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg', 'ico', 'avif']);
const BINARY_EXTENSIONS = new Set(['exe', 'dll', 'so', 'dylib', 'zip', 'tar', 'gz', '7z', 'rar', 'pdf', 'woff', 'woff2', 'ttf', 'otf', 'mp3', 'mp4', 'mov']);
const MEMORY_POLL_INTERVAL_MS = 5000;
const MEMORY_TREND_WINDOW_MS = 60_000;
const MEMORY_IDLE_AFTER_MS = 15_000;
const MEMORY_LEAK_MIN_GROWTH_BYTES = 64 * 1024 * 1024;
const MEMORY_LEAK_MIN_SAMPLES = 8;
const INPUT_LATENCY_UPDATE_MS = 500;
const WELCOME_MODEL_URI = 'hime://welcome';
const LARGE_FILE_CHAR_THRESHOLD = 80_000;

function isLargeTextFile(content = '') {
  return content.length >= LARGE_FILE_CHAR_THRESHOLD || content.split('\n').length >= 1800;
}

function getFastOpenEditorOptions(isLargeFile = false) {
  if (!isLargeFile) {
    return {
      readOnly: false,
      domReadOnly: false,
      folding: true,
      glyphMargin: true,
      links: true,
      bracketPairColorization: { enabled: true },
    };
  }

  return {
    readOnly: false,
    domReadOnly: false,
    largeFileOptimizations: true,
    folding: false,
    glyphMargin: false,
    links: false,
    codeLens: false,
    occurrencesHighlight: 'off',
    selectionHighlight: false,
    renderWhitespace: 'none',
    renderControlCharacters: false,
    bracketPairColorization: { enabled: false },
    guides: { bracketPairs: false, indentation: false },
    minimap: { enabled: false },
  };
}

function runWhenIdle(callback) {
  if (typeof window === 'undefined') return;
  const schedule = window.requestIdleCallback || ((fn) => window.setTimeout(fn, 0));
  schedule(callback, { timeout: 1500 });
}

function buildWelcomeText(projectRoot = '', recentProjects = []) {
  const recent = recentProjects.length
    ? recentProjects.slice(0, 5).map((path, index) => `  ${index + 1}. ${path}`).join('\n')
    : '  No recent projects yet.';

  return `Hime Native
===========

Fast, lightweight desktop IDE for coding, terminals, Git, AI assistance, and native project workflows.

Current workspace
-----------------
${projectRoot || 'No project folder selected.'}

Quick shortcuts
---------------
Ctrl+P        Open command palette
Ctrl+O        Open folder / project
Ctrl+S        Save current file
Ctrl+Shift+S  Save all files
Ctrl+F        Find in current file
Ctrl+H        Replace in current file
Ctrl+I        Inline AI edit
Ctrl+\`        Focus terminal

Common actions
--------------
- Use the Explorer on the left to open files.
- Use Ctrl+P for files, commands, tasks, Git, settings, and AI actions.
- Open Settings from the activity bar or command palette.
- Terminal and memory status are shown at the bottom.

Recent projects
---------------
${recent}

Tip
---
This welcome page is a read-only Monaco editor model, so the editor is ready before the first file opens.
`;
}

function attachWelcomeModel(monaco, editor, welcomeText, welcomeModelRef) {
  if (!monaco || !editor) return;
  const uri = monaco.Uri.parse(WELCOME_MODEL_URI);
  let model = welcomeModelRef.current;
  const existingModel = monaco.editor.getModel(uri);
  if ((!model || model.isDisposed?.()) && existingModel && !existingModel.isDisposed?.()) {
    model = existingModel;
    welcomeModelRef.current = model;
    debugLog('Editor', 'Reused existing welcome Monaco model');
  }
  if (!model || model.isDisposed?.()) {
    model = monaco.editor.createModel(welcomeText, 'markdown', uri);
    welcomeModelRef.current = model;
    debugLog('Editor', 'Created welcome Monaco model');
  } else if (model.getValue() !== welcomeText) {
    model.setValue(welcomeText);
    debugLog('Editor', 'Updated welcome Monaco model');
  }
  editor.setModel(model);
  editor.updateOptions({ readOnly: true, domReadOnly: true });
  debugLog('Editor', 'Attached welcome Monaco model');
}

function createEmptyTerminalHistory(id) {
  return { id, inputBuffer: '', lastCommand: '', exitCode: null, output: '', updatedAt: Date.now() };
}

function stripAnsi(value = '') {
  return value.replace(/\x1B(?:[@-Z\\-_]|\[[0-?]*[ -/]*[@-~])/g, '');
}

function appendBoundedOutput(previous = '', chunk = '', maxChars = TERMINAL_HISTORY_MAX_CHARS) {
  const combined = `${previous}${stripAnsi(chunk).replace(/\r\n?/g, '\n')}`;
  return combined.length > maxChars ? combined.slice(combined.length - maxChars) : combined;
}

function buildTerminalCopilotPrompt(kind, terminalContext) {
  const output = terminalContext?.recentOutput || '';
  const header = [
    `Terminal id: ${terminalContext?.id || 'unknown'}`,
    `Last command: ${terminalContext?.lastCommand || '(not captured)'}`,
    `Exit code: ${terminalContext?.exitCode ?? 'unavailable from interactive PTY'}`,
    `Recent output: ${terminalContext?.truncated ? 'truncated to the latest safe window' : 'complete bounded buffer'}`,
  ].join('\n');

  if (kind === 'fix') {
    return `Fix the last terminal error. Identify the likely root cause, provide concrete commands or code changes, and call out assumptions.\n\n${header}\n\nRecent terminal output:\n\`\`\`text\n${output || '(no recent output captured)'}\n\`\`\``;
  }

  return `Explain the last terminal error. Summarize what failed, the most important error lines, likely cause, and next debugging steps.\n\n${header}\n\nRecent terminal output:\n\`\`\`text\n${output || '(no recent output captured)'}\n\`\`\``;
}

const isEslintFile = (path = '') => /\.(js|jsx|ts|tsx|mjs|cjs)$/i.test(path);

function debugLog(scope, message, details = {}) {
  const safeDetails = Object.fromEntries(
    Object.entries(details).filter(([, value]) => value !== undefined && value !== null && value !== '')
  );
  console.debug(`[Hime ${scope}] ${message}`, safeDetails);
}

function formatBytes(bytes) {
  const value = Number(bytes);
  if (!Number.isFinite(value) || value <= 0) return 'N/A';
  const units = ['B', 'KiB', 'MiB', 'GiB'];
  let current = value;
  let unitIndex = 0;
  while (current >= 1024 && unitIndex < units.length - 1) {
    current /= 1024;
    unitIndex += 1;
  }
  return `${current >= 10 || unitIndex === 0 ? current.toFixed(0) : current.toFixed(1)} ${units[unitIndex]}`;
}

function analyzeMemoryTrend(samples) {
  if (samples.length < MEMORY_LEAK_MIN_SAMPLES) return null;
  const first = samples[0];
  const last = samples[samples.length - 1];
  const growth = last.bytes - first.bytes;
  if (growth < MEMORY_LEAK_MIN_GROWTH_BYTES) return null;
  let risingSteps = 0;
  for (let index = 1; index < samples.length; index += 1) {
    if (samples[index].bytes >= samples[index - 1].bytes) risingSteps += 1;
  }
  if (risingSteps / (samples.length - 1) < 0.75) return null;
  return { growth, windowMs: last.at - first.at, from: first.bytes, to: last.bytes };
}

function getEffectiveMonacoTheme(theme = 'darcula') {
  if (theme === 'light') return 'hime-light';
  if (theme === 'system') {
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'hime-darcula' : 'hime-light';
  }
  return 'hime-darcula';
}

function ensureReactLanguageIds(monaco) {
  const languageIds = new Set(monaco.languages.getLanguages().map(language => language.id));
  const registerLanguage = (id, aliases, extensions) => {
    if (!languageIds.has(id)) {
      monaco.languages.register({ id, aliases, extensions });
      languageIds.add(id);
    }
  };

  registerLanguage('javascriptreact', ['JavaScript JSX', 'JavaScript React', 'jsx'], ['.jsx']);
  registerLanguage('typescriptreact', ['TypeScript JSX', 'TypeScript React', 'tsx'], ['.tsx']);
  registerLanguage('jsx-tags', [], []);
}

function installFallbackReactTokenizers(monaco) {
  const createFallbackTokenizer = (tokenPostfix) => ({
    tokenPostfix,
    keywords: ['import', 'from', 'export', 'default', 'const', 'let', 'var', 'function', 'return', 'if', 'else', 'true', 'false', 'null', 'undefined'],
    tokenizer: {
      root: [
        [/\/\/.*$/, 'comment'],
        [/\/\*/, 'comment', '@comment'],
        [/[A-Z][\w$]*(?=\s*[/>])/, 'tag.html'],
        [/[a-z][\w-]*(?=\s*[/>])/, 'tag.html'],
        [/[<>/]+/, 'delimiter.html'],
        [/[\w$:-]+(?=\=)/, 'attribute.name'],
        [/"([^"\\]|\\.)*"/, 'attribute.value'],
        [/'([^'\\]|\\.)*'/, 'attribute.value'],
        [/`/, 'string', '@template'],
        [/[{}()[\]]/, '@brackets'],
        [/[A-Za-z_$][\w$]*/, { cases: { '@keywords': 'keyword', '@default': 'identifier' } }],
      ],
      comment: [[/[^/*]+/, 'comment'], [/\*\//, 'comment', '@pop'], [/[/*]/, 'comment']],
      template: [[/[^`\\$]+/, 'string'], [/\$\{/, 'delimiter.bracket', '@bracketCounting'], [/\\./, 'string.escape'], [/`/, 'string', '@pop']],
      bracketCounting: [[/{/, 'delimiter.bracket', '@bracketCounting'], [/}/, 'delimiter.bracket', '@pop'], { include: 'root' }],
    },
  });

  monaco.languages.setMonarchTokensProvider('javascriptreact', createFallbackTokenizer('.jsx'));
  monaco.languages.setMonarchTokensProvider('typescriptreact', createFallbackTokenizer('.tsx'));
}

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
    ...DEFAULT_INLINE_COMPLETION_SETTINGS,
    nim_max_output_length: 512,
    nim_temperature: 0.2,
    nim_thinking_enabled: false,
    ...DEFAULT_SYSTEM_SETTINGS,
  });
  const [isDragOverEditor, setIsDragOverEditor] = useState(false);
  const [activePanel, setActivePanel] = useState('explorer');
  const [projectRoot, setProjectRoot] = useState('');
  const [projectSearchQuery, setProjectSearchQuery] = useState('');
  const [projectSearchResults, setProjectSearchResults] = useState([]);
  const [projectSearchOptions, setProjectSearchOptions] = useState({ caseSensitive: false, wholeWord: false, regex: false, include: '', exclude: '' });
  const [projectReplaceText, setProjectReplaceText] = useState('');
  const [projectReplacePreview, setProjectReplacePreview] = useState([]);
  const [recentlyClosedFiles, setRecentlyClosedFiles] = useState([]);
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
  const [inlineStatus, setInlineStatus] = useState('Inline idle');
  const [previewMode, setPreviewMode] = useState(null);
  const [outlineItems, setOutlineItems] = useState([]);
  const [autosaveEnabled, setAutosaveEnabled] = useState(() => window.localStorage.getItem('hime.autosave') === 'true');
  const [formatSettings, setFormatSettings] = useState(() => JSON.parse(window.localStorage.getItem('hime.formatSettings') || '{}'));
  const [inlineChat, setInlineChat] = useState({ isOpen: false, prompt: '', isRunning: false, error: '' });
  const [selectionAiPreview, setSelectionAiPreview] = useState(null);
  const [nimModels, setNimModels] = useState([]);
  const [nimModelStatus, setNimModelStatus] = useState('Not loaded');
  const [terminalHistories, setTerminalHistories] = useState({});
  const [aiCommandRequest, setAiCommandRequest] = useState(null);
  const [copilotPromptOverride, setCopilotPromptOverride] = useState(null);
  const [memoryUsage, setMemoryUsage] = useState(null);
  const [memoryTrendWarning, setMemoryTrendWarning] = useState(null);
  const [inputLatency, setInputLatency] = useState(null);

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
  const copilotStateRef = useRef({ lastStartedAt: 0, sequence: 0, cacheKey: '', cacheValue: '', disabledUntil: 0, failures: 0, inFlight: false });
  const copilotProviderDisposableRef = useRef(null);
  const inlineTriggerTimerRef = useRef(null);
  const terminalOutputBufferRef = useRef(new Map());
  const terminalOutputFlushTimerRef = useRef(null);
  const pendingFileOpenRef = useRef(null);
  const pendingModelAttachRef = useRef(null);
  const welcomeModelRef = useRef(null);
  const memorySamplesRef = useRef([]);
  const lastActivityAtRef = useRef(Date.now());
  const lastMemoryWarningAtRef = useRef(0);
  const cursorUpdateTimerRef = useRef(null);
  const cursorPosRef = useRef({ ln: 1, col: 1 });
  const inputLatencyRef = useRef({ raf: null, lastPublishedAt: 0, latest: null });
  const autosaveTimerRef = useRef(null);

  useEffect(() => {
    openFilesRef.current = openFiles;
  }, [openFiles]);

  useEffect(() => {
    settingsRef.current = normalizeInlineCompletionSettings(settings);
    editorRef.current?.updateOptions?.({
      inlineSuggest: { enabled: Boolean(settingsRef.current.nim_inline_enabled), mode: 'subword', showToolbar: 'onHover' },
    });
    if (!settingsRef.current.app_perf_monitor_enabled) {
      const latencyState = inputLatencyRef.current;
      if (latencyState.raf) window.cancelAnimationFrame(latencyState.raf);
      inputLatencyRef.current = { raf: null, lastPublishedAt: 0, latest: null };
      setInputLatency(null);
    }
  }, [settings]);

  const recordInputLatencyProbe = useCallback(() => {
    const currentSettings = settingsRef.current;
    if (!currentSettings.app_perf_monitor_enabled || typeof window === 'undefined') return;
    const latencyState = inputLatencyRef.current;
    const startedAt = window.performance?.now?.() ?? Date.now();
    latencyState.latest = startedAt;
    if (latencyState.raf) return;
    latencyState.raf = window.requestAnimationFrame(() => {
      const finishedAt = window.performance?.now?.() ?? Date.now();
      const latestStartedAt = inputLatencyRef.current.latest ?? startedAt;
      const sampleMs = Math.max(0, finishedAt - latestStartedAt);
      inputLatencyRef.current.raf = null;
      const now = Date.now();
      if (now - inputLatencyRef.current.lastPublishedAt < INPUT_LATENCY_UPDATE_MS) return;
      inputLatencyRef.current.lastPublishedAt = now;
      setInputLatency({ ms: sampleMs, sampledAt: now });
    });
  }, []);

  useEffect(() => {
    const markActivity = () => {
      lastActivityAtRef.current = Date.now();
      setMemoryTrendWarning(null);
    };
    const events = ['keydown', 'pointerdown', 'wheel', 'dragstart', 'drop'];
    events.forEach(eventName => window.addEventListener(eventName, markActivity, { passive: true }));
    return () => events.forEach(eventName => window.removeEventListener(eventName, markActivity));
  }, []);

  useEffect(() => {
    let cancelled = false;
    let timer = null;

    const updateMemoryUsage = async () => {
      const recordUsage = (usage) => {
        if (cancelled) return;
        setMemoryUsage(usage);
        if (!usage?.rss_bytes) return;
        const now = Date.now();
        const samples = [...memorySamplesRef.current, { at: now, bytes: Number(usage.rss_bytes) }]
          .filter(sample => now - sample.at <= MEMORY_TREND_WINDOW_MS);
        memorySamplesRef.current = samples;
        if (samples.length === 1 || samples.length % 15 === 0) {
          debugLog('Memory', 'Sampled memory usage', {
            usage: formatBytes(usage.rss_bytes),
            samples: samples.length,
            source: usage.source,
          });
        }
        const isIdle = now - lastActivityAtRef.current >= MEMORY_IDLE_AFTER_MS;
        if (!isIdle) return;
        const trend = analyzeMemoryTrend(samples);
        if (trend && now - lastMemoryWarningAtRef.current > MEMORY_TREND_WINDOW_MS) {
          lastMemoryWarningAtRef.current = now;
          setMemoryTrendWarning(trend);
          debugLog('Memory', 'Possible idle memory leak detected', {
            growth: formatBytes(trend.growth),
            from: formatBytes(trend.from),
            to: formatBytes(trend.to),
            windowMs: trend.windowMs,
          });
          notify(
            'Possible memory leak',
            `Memory grew by ${formatBytes(trend.growth)} while idle. Current usage: ${formatBytes(trend.to)}.`,
            'warning'
          );
        }
      };

      if (!window.__TAURI_INTERNALS__) {
        const heap = window.performance?.memory?.usedJSHeapSize;
        if (heap) recordUsage({ rss_bytes: heap, source: 'browser heap' });
        return;
      }

      try {
        const usage = await invoke('get_memory_usage');
        recordUsage({ ...usage, source: 'process RSS' });
      } catch (error) {
        if (!cancelled) setMemoryUsage({ error: String(error), source: 'unavailable' });
      }
    };

    updateMemoryUsage();
    timer = window.setInterval(updateMemoryUsage, MEMORY_POLL_INTERVAL_MS);
    return () => {
      cancelled = true;
      if (timer) window.clearInterval(timer);
    };
  }, []);

  const activePath = activeTabIndex >= 0 ? openFiles[activeTabIndex].path : null;
  const activeFile = activeTabIndex >= 0 ? openFiles[activeTabIndex] : null;
  const welcomeText = useMemo(() => buildWelcomeText(projectRoot, recentProjects), [projectRoot, recentProjects]);

  useEffect(() => {
    if (!activePath || previewMode || showGitDiffEditor) return;
    const model = modelsRef.current.get(activePath);
    if (!model || model.isDisposed?.() || !editorRef.current) return;
    pendingModelAttachRef.current = activePath;
    debugLog('Editor', 'Scheduling active model attach effect', { activePath, language: model.getLanguageId?.() });
    window.requestAnimationFrame(() => {
      if (pendingModelAttachRef.current === activePath && editorRef.current && !model.isDisposed?.()) {
        editorRef.current.updateOptions({ readOnly: false, domReadOnly: false });
        editorRef.current.setModel(model);
        debugLog('Editor', 'Active model attached by effect', { activePath });
      }
    });
  }, [activePath, previewMode, showGitDiffEditor]);

  useEffect(() => {
    if (!monacoRef.current || !editorRef.current || openFiles.length > 0) return;
    attachWelcomeModel(monacoRef.current, editorRef.current, welcomeText, welcomeModelRef);
  }, [welcomeText, openFiles.length]);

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
  const activeFileContentForAi = useMemo(
    () => activePanel === 'ai' && activePath ? getModelValueSafe(activePath) : '',
    [activePanel, activePath]
  );
  const activeTerminalHistory = terminalHistories[activeTerminalId] || createEmptyTerminalHistory(activeTerminalId);
  const activeTerminalContext = useMemo(() => {
    const output = activeTerminalHistory.output || '';
    const truncated = output.length > TERMINAL_RECENT_OUTPUT_MAX_CHARS;
    return {
      id: activeTerminalId,
      lastCommand: activeTerminalHistory.lastCommand,
      exitCode: activeTerminalHistory.exitCode,
      recentOutput: truncated ? output.slice(output.length - TERMINAL_RECENT_OUTPUT_MAX_CHARS) : output,
      truncated,
      updatedAt: activeTerminalHistory.updatedAt,
    };
  }, [activeTerminalHistory, activeTerminalId]);
  const getExtension = (path = '') => path.split('.').pop()?.toLowerCase() || '';
  const isMarkdownFile = (path = '') => ['md', 'markdown', 'mdx'].includes(getExtension(path));
  const isImageFile = (path = '') => IMAGE_EXTENSIONS.has(getExtension(path));
  const isKnownBinaryFile = (path = '') => BINARY_EXTENSIONS.has(getExtension(path));
  const escapeHtml = (value = '') => value.replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
  const renderMarkdown = (value = '') => escapeHtml(value)
    .replace(/^### (.*)$/gm, '<h3>$1</h3>')
    .replace(/^## (.*)$/gm, '<h2>$1</h2>')
    .replace(/^# (.*)$/gm, '<h1>$1</h1>')
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\n/g, '<br />');
  const markdownHtml = useMemo(
    () => previewMode === 'markdown' && activePath ? renderMarkdown(getModelValueSafe(activePath)) : '',
    [activePath, previewMode]
  );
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

  const logInlineCompletion = useCallback((message, details = {}) => {
    const safeDetails = Object.fromEntries(Object.entries(details).filter(([, value]) => value !== undefined && value !== null && value !== ''));
    console.debug('[Hime Inline Completion]', message, safeDetails);
    setInlineStatus(message);
  }, []);

  const flushTerminalOutput = useCallback(() => {
    terminalOutputFlushTimerRef.current = null;
    const entries = Array.from(terminalOutputBufferRef.current.entries());
    terminalOutputBufferRef.current.clear();
    if (!entries.length) return;

    setTerminalHistories(prev => {
      const next = { ...prev };
      const updatedAt = Date.now();
      for (const [terminalId, chunks] of entries) {
        const history = next[terminalId] || createEmptyTerminalHistory(terminalId);
        next[terminalId] = {
          ...history,
          output: appendBoundedOutput(history.output, chunks.join('')),
          updatedAt,
        };
      }
      return next;
    });
  }, []);

  const recordTerminalOutput = useCallback((terminalId, data) => {
    if (!settingsRef.current.app_terminal_history_enabled) return;
    const chunks = terminalOutputBufferRef.current.get(terminalId) || [];
    chunks.push(data);
    terminalOutputBufferRef.current.set(terminalId, chunks);
    if (!terminalOutputFlushTimerRef.current) {
      terminalOutputFlushTimerRef.current = window.setTimeout(flushTerminalOutput, TERMINAL_OUTPUT_FLUSH_MS);
    }
  }, [flushTerminalOutput]);

  useEffect(() => () => {
    if (terminalOutputFlushTimerRef.current) window.clearTimeout(terminalOutputFlushTimerRef.current);
    if (cursorUpdateTimerRef.current) window.clearTimeout(cursorUpdateTimerRef.current);
    if (autosaveTimerRef.current) window.clearTimeout(autosaveTimerRef.current);
    if (inlineTriggerTimerRef.current) window.clearTimeout(inlineTriggerTimerRef.current);
  }, []);

  const recordTerminalInput = useCallback((terminalId, data) => {
    if (!settingsRef.current.app_terminal_history_enabled) return;
    setTerminalHistories(prev => {
      const history = prev[terminalId] || createEmptyTerminalHistory(terminalId);
      let inputBuffer = history.inputBuffer;
      let lastCommand = history.lastCommand;
      let output = history.output;
      for (const char of data) {
        if (char === '\r' || char === '\n') {
          const command = inputBuffer.trim();
          if (command) {
            lastCommand = command;
            output = '';
          }
          inputBuffer = '';
        } else if (char === '\u007f' || char === '\b') {
          inputBuffer = inputBuffer.slice(0, -1);
        } else if (char >= ' ') {
          inputBuffer += char;
        }
      }
      return {
        ...prev,
        [terminalId]: { ...history, inputBuffer: inputBuffer.slice(-1000), lastCommand, output, exitCode: null, updatedAt: Date.now() },
      };
    });
  }, []);

  const openTerminalCopilot = useCallback((kind) => {
    setCopilotPromptOverride({ id: `${kind}-${Date.now()}`, prompt: buildTerminalCopilotPrompt(kind, activeTerminalContext) });
    setActivePanel('ai');
    setSidebarCollapsed(false);
    notify(kind === 'fix' ? 'Copilot terminal fix' : 'Copilot terminal explanation', 'Loaded recent terminal output into Hime Copilot.', 'info');
  }, [activeTerminalContext]);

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
          model: overrides.model,
          max_output_length: overrides.maxOutputLength ?? settings.nim_max_output_length,
          temperature: overrides.temperature ?? settings.nim_temperature,
      }
    });
    return response?.content || '';
  };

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
      setNimModelStatus(`Fetched ${initial.length} model(s). Pinging ${pingable.length} chat model(s), skipping ${skipped} unsupported...`);

      let completed = 0;
      const pingModel = async (model) => {
        const started = Date.now();
        try {
          await invokeNimChat([
            { role: 'system', content: 'Reply with exactly: ok' },
            { role: 'user', content: 'ping' }
          ], { model: model.id, maxOutputLength: 4, temperature: 0 });
          return { ...model, latencyMs: Date.now() - started, status: 'ok' };
        } catch (error) {
          const failure = getNimPingFailureStatus(error);
          return { ...model, latencyMs: null, status: failure.status, unavailableReason: failure.reason, error: String(error).slice(0, 320) };
        }
      };

      const results = await Promise.all(pingable.map(async (model) => {
        const result = await pingModel(model);
        completed += 1;
        setNimModels(prev => prev.map(item => item.id === result.id ? result : item));
        setNimModelStatus(`Pinging chat models: ${completed}/${pingable.length} complete, ${skipped} skipped...`);
        return result;
      }));
      setNimModelStatus(`Ready: ${results.filter(model => model.status === 'ok').length}/${pingable.length} chat model(s) responded. Skipped ${skipped} unsupported.`);
    } catch (error) {
      setNimModelStatus(String(error));
      setNimModels([]);
    }
  }, [settings.nim_max_output_length, settings.nim_temperature]);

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
      notify('Select code first', 'Highlight code before running a selection AI action.', 'warning');
      return;
    }
    const filePath = payload.model.uri.fsPath || payload.model.uri.path;
    const language = payload.model.getLanguageId();
    const instructions = {
      explain: 'Explain the selected code clearly and concisely. Do not rewrite it.',
      fix: 'Return a corrected version of the selected code only. No markdown fences or explanation.',
      refactor: 'Return a refactored version of the selected code only. Preserve behavior. No markdown fences or explanation.',
      comments: 'Return the selected code with helpful comments added. Preserve behavior. No markdown fences or explanation.',
      tests: 'Generate focused tests for the selected code. Return only test code. No markdown fences or explanation.',
    };
    const labels = {
      explain: 'Explain Selection',
      fix: 'Fix Selection',
      refactor: 'Refactor Selection',
      comments: 'Add Comments to Selection',
      tests: 'Generate Tests for Selection',
    };
    notify(`Copilot ${kind}`, 'Sending selected code to NIM...', 'info');
    try {
      const content = await invokeNimChat([
        { role: 'system', content: `You are Hime Copilot. ${instructions[kind]}` },
        { role: 'user', content: `File: ${filePath}\nLanguage: ${language}\n\nSelected code:\n${payload.text}` }
      ], { maxOutputLength: kind === 'explain' ? 700 : settings.nim_max_output_length });
      const cleaned = stripCodeFences(content);
      if (kind === 'explain') {
        setActivePanel('ai');
        setSidebarCollapsed(false);
        setTimeout(() => window.dispatchEvent(new window.CustomEvent('hime-copilot-message', {
          detail: {
            user: `${labels[kind]}\n\nFile: ${filePath}\nLanguage: ${language}\n\nSelected code:\n\`\`\`${language}\n${payload.text}\n\`\`\``,
            assistant: cleaned,
          }
        })), 0);
        notify('Copilot explanation', 'Displayed in Hime Copilot chat.', 'success');
        return;
      }
      setSelectionAiPreview({ kind, label: labels[kind], filePath, language, originalText: payload.text, newText: cleaned, range: payload.selection });
      notify(`Copilot ${kind} ready`, 'Review the generated edit before applying.', 'success');
    } catch (error) {
      notify(`Copilot ${kind} failed`, String(error), 'error');
    }
  };

  const applySelectionAiPreview = () => {
    const editor = editorRef.current;
    if (!editor || !selectionAiPreview) return;
    editor.executeEdits(`hime-copilot-${selectionAiPreview.kind}`, [{ range: selectionAiPreview.range, text: selectionAiPreview.newText, forceMoveMarkers: true }]);
    editor.focus();
    notify(`Copilot ${selectionAiPreview.kind} applied`, 'Selected code was replaced with the reviewed AI result.', 'success');
    setSelectionAiPreview(null);
  };

  const runDiagnosticsFixer = () => {
    const editorModel = editorRef.current?.getModel();
    const targetPath = activePath || editorModel?.uri?.fsPath || editorModel?.uri?.path;
    if (!targetPath) {
      notify('Open a file first', 'Copilot needs an active file to fix diagnostics.', 'warning');
      return;
    }

    const fileProblems = problems.filter(problem => problem.path === targetPath || problem.uri === editorModel?.uri?.toString());
    const relevantProblems = fileProblems.length ? fileProblems : problems;
    if (relevantProblems.length === 0) {
      notify('No diagnostics to fix', 'The Problems panel has no current LSP diagnostics.', 'success', {
        label: 'Show Problems',
        onClick: () => { setActivePanel('problems'); setSidebarCollapsed(false); }
      });
      return;
    }

    const language = editorModel?.getLanguageId?.() || getLanguageFromExtension(targetPath);
    const diagnosticsText = relevantProblems.slice(0, 40).map(problem => (
      `- ${problem.severity} ${problem.path}:${problem.line}:${problem.column} ${problem.message}`
    )).join('\n');
    const openFileSummaries = openFiles.slice(0, 8).map(file => {
      const content = getModelValueSafe(file.path);
      return `### ${file.path}${file.path === targetPath ? ' (active)' : ''}\n${content.slice(0, file.path === targetPath ? 12000 : 3000)}`;
    }).join('\n\n');
    const cursor = editorRef.current?.getPosition?.();
    const prompt = [
      'Fix the current Problems/LSP diagnostics using the active file and IDE context.',
      'Return complete replacement file contents only in fenced code blocks labelled with each target path, for example ```src/App.jsx. Do not apply edits directly. Prefer the smallest safe fix and preserve behavior.',
      `Active file: ${targetPath}`,
      `Language: ${language}`,
      cursor ? `Cursor: ${cursor.lineNumber}:${cursor.column}` : '',
      `Diagnostics (${relevantProblems.length}${fileProblems.length ? ' for active file' : ' in workspace'}):\n${diagnosticsText}`,
      `Open file context:\n${openFileSummaries || getModelValueSafe(editorModel).slice(0, 12000)}`,
    ].filter(Boolean).join('\n\n');

    setActivePanel('ai');
    setSidebarCollapsed(false);
    setAiCommandRequest({ id: Date.now(), prompt });
    notify('Copilot diagnostics fixer', `Sending ${relevantProblems.length} diagnostic(s) to Copilot for previewed edits.`, 'info');
  };

  const openInlineChat = useCallback(() => {
    const editor = editorRef.current;
    if (!editor?.getModel()) {
      notify('Open a file first', 'Inline chat edits the active editor.', 'warning');
      return;
    }
    setInlineChat({ isOpen: true, prompt: '', isRunning: false, error: '' });
  }, []);

  const closeInlineChat = useCallback(() => {
    setInlineChat({ isOpen: false, prompt: '', isRunning: false, error: '' });
    setTimeout(() => editorRef.current?.focus(), 0);
  }, []);

  const runInlineChatEdit = async () => {
    const prompt = inlineChat.prompt.trim();
    const editor = editorRef.current;
    const model = editor?.getModel();
    const selection = editor?.getSelection();
    if (!prompt || !editor || !model || !selection) return;

    const selectedText = selection.isEmpty() ? '' : model.getValueInRange(selection);
    const fullText = getModelValueSafe(model);
    const offset = model.getOffsetAt(selection.getStartPosition());
    const before = fullText.slice(Math.max(0, offset - 5000), offset);
    const after = fullText.slice(offset, Math.min(fullText.length, offset + 5000));
    const targetRange = selection.isEmpty()
      ? new monacoRef.current.Range(selection.startLineNumber, selection.startColumn, selection.endLineNumber, selection.endColumn)
      : selection;

    setInlineChat(prev => ({ ...prev, isRunning: true, error: '' }));
    try {
      const content = await invokeNimChat([
        { role: 'system', content: 'You are Hime Inline Chat. Apply the user request to the selected code, or insert code at the cursor if no code is selected. Return only the replacement/insertion code. No markdown fences, no explanation.' },
        { role: 'user', content: `File: ${model.uri.fsPath || model.uri.path}\nLanguage: ${model.getLanguageId()}\n\nUser request:\n${prompt}\n\nSelected code, if any:\n${selectedText || '(none)'}\n\nContext before cursor/selection:\n${before}\n\nContext after cursor/selection:\n${after}` }
      ], { maxOutputLength: Math.max(settings.nim_max_output_length, 1024), temperature: settings.nim_temperature });
      const cleaned = stripCodeFences(content);
      if (!cleaned) throw new Error('AI returned an empty edit.');
      editor.executeEdits('hime-inline-chat', [{ range: targetRange, text: cleaned, forceMoveMarkers: true }]);
      editor.focus();
      setInlineChat({ isOpen: false, prompt: '', isRunning: false, error: '' });
      notify('Inline chat applied', selection.isEmpty() ? 'Inserted AI edit at cursor.' : 'Replaced selected code with AI edit.', 'success');
    } catch (error) {
      setInlineChat(prev => ({ ...prev, isRunning: false, error: String(error) }));
      notify('Inline chat failed', String(error), 'error');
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
    cpp: { command: 'clangd', args: ['--background-index', '--clang-tidy'], extensions: ['c', 'cc', 'cpp', 'cxx', 'c++', 'h', 'hh', 'hpp', 'hxx', 'ipp', 'inl'] },
  };

  const getServerForPath = (path) => {
    const fileName = path.split(/[\\/]/).pop()?.toLowerCase() || '';
    const ext = fileName.includes('.') ? fileName.split('.').pop() : fileName;
    return Object.entries(languageServers).find(([, cfg]) => cfg.extensions.includes(ext))?.[1];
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

  const updateGitIndex = async (action, path) => {
    if (!window.__TAURI_INTERNALS__ || !path) return;
    const command = action === 'stage' ? 'git_stage' : 'git_unstage';
    try {
      await invoke(command, { paths: [path] });
      await refreshGitStatus();
      await loadGitDiff(path);
      notify(action === 'stage' ? 'Staged file' : 'Unstaged file', path, 'success');
    } catch (error) {
      console.error(`Failed to ${action} git file:`, error);
      notify(`Failed to ${action} file`, String(error), 'error');
    }
  };

  const runProjectSearch = async () => {
    if (!window.__TAURI_INTERNALS__ || projectSearchQuery.trim().length < 2) return;
    try {
      const options = {
        caseSensitive: projectSearchOptions.caseSensitive,
        wholeWord: projectSearchOptions.wholeWord,
        regex: projectSearchOptions.regex,
        include: projectSearchOptions.include,
        exclude: projectSearchOptions.exclude,
      };
      setProjectSearchResults(await invoke('search_project', { query: projectSearchQuery, options }));
      setProjectReplacePreview([]);
    } catch (error) {
      console.error('Project search failed:', error);
    }
  };

  const runProjectReplacePreview = async () => {
    if (!window.__TAURI_INTERNALS__ || projectSearchQuery.trim().length < 2) return;
    try {
      setProjectReplacePreview(await invoke('preview_project_replace', {
        options: {
          query: projectSearchQuery,
          replacement: projectReplaceText,
          caseSensitive: projectSearchOptions.caseSensitive,
          wholeWord: projectSearchOptions.wholeWord,
          regex: projectSearchOptions.regex,
          include: projectSearchOptions.include,
          exclude: projectSearchOptions.exclude,
        }
      }));
    } catch (error) {
      console.error('Project replace preview failed:', error);
    }
  };

  const applyProjectReplace = async () => {
    if (!projectReplacePreview.length) return notify('No replace preview', 'Preview replacements before applying.', 'warning');
    if (!window.confirm(`Apply ${projectReplacePreview.length} replacements across the project?`)) return;
    try {
      await invoke('apply_project_replace', {
        options: {
          query: projectSearchQuery,
          replacement: projectReplaceText,
          caseSensitive: projectSearchOptions.caseSensitive,
          wholeWord: projectSearchOptions.wholeWord,
          regex: projectSearchOptions.regex,
          include: projectSearchOptions.include,
          exclude: projectSearchOptions.exclude,
        }
      });
      setProjectReplacePreview([]);
      await runProjectSearch();
      notify('Project replace applied', `${projectReplacePreview.length} previewed replacements requested.`, 'success');
    } catch (error) {
      notify('Replace apply unavailable', `Backend command apply_project_replace is needed or failed: ${error}`, 'error');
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

  const lspRangeToMonaco = (range) => new monacoRef.current.Range(
    range.start.line + 1,
    range.start.character + 1,
    range.end.line + 1,
    range.end.character + 1,
  );

  const lspTextEditToMonaco = (uri, edit) => ({
    resource: monacoRef.current.Uri.parse(uri),
    edit: { range: lspRangeToMonaco(edit.range), text: edit.newText || '' },
  });

  const lspWorkspaceEditToMonaco = (workspaceEdit) => {
    if (!workspaceEdit || !monacoRef.current) return null;
    const edits = [];
    if (workspaceEdit.changes) {
      Object.entries(workspaceEdit.changes).forEach(([uri, textEdits]) => {
        (textEdits || []).forEach(edit => edits.push(lspTextEditToMonaco(uri, edit)));
      });
    }
    (workspaceEdit.documentChanges || []).forEach(change => {
      if (change.kind || !change.textDocument?.uri) return;
      (change.edits || []).forEach(edit => edits.push(lspTextEditToMonaco(change.textDocument.uri, edit)));
    });
    return edits.length ? { edits } : null;
  };

  const openLspQuickFix = () => {
    if (!editorRef.current?.getModel()) return notify('Open a file first', 'Quick Fix needs an active editor.', 'warning');
    editorRef.current.trigger('hime-lsp', 'editor.action.quickFix');
  };

  const openLspReferences = () => {
    if (!editorRef.current?.getModel()) return notify('Open a file first', 'Find References needs an active editor.', 'warning');
    editorRef.current.trigger('hime-lsp', 'editor.action.referenceSearch.trigger');
  };

  const openLspRename = () => {
    if (!editorRef.current?.getModel()) return notify('Open a file first', 'Rename Symbol needs an active editor.', 'warning');
    editorRef.current.trigger('hime-lsp', 'editor.action.rename');
  };

  const handleSettingsChange = useCallback((newSettings) => {
    const normalizedSettings = normalizeInlineCompletionSettings(newSettings);
    setSettings(normalizedSettings);
    settingsRef.current = normalizedSettings;
    setAutosaveEnabled(Boolean(normalizedSettings.app_autosave_enabled));
    window.localStorage.setItem('hime.autosave', String(Boolean(normalizedSettings.app_autosave_enabled)));
    setFormatOnSave(Boolean(normalizedSettings.app_format_on_save));
    document.body.toggleAttribute('data-reduce-motion', Boolean(normalizedSettings.app_reduce_motion));

    // Apply font size immediately
    if (normalizedSettings.font_size && editorRef.current) {
      editorRef.current.updateOptions({
        fontSize: normalizedSettings.font_size,
        inlineSuggest: { enabled: Boolean(normalizedSettings.nim_inline_enabled), mode: 'subword', showToolbar: 'onHover' },
      });
    }

    // Apply theme immediately
    if (normalizedSettings.theme && monacoRef.current) {
      const monacoTheme = getEffectiveMonacoTheme(normalizedSettings.theme);

      // Change body theme attribute
      document.body.setAttribute('data-theme', normalizedSettings.theme);

      // Update Monaco theme
      monacoRef.current.editor.setTheme(monacoTheme);
    }  }, []);

  const openSettingsWindow = useCallback(() => {
    setIsSettingsOpen(true);
  }, []);

  useEffect(() => {
    const savedLayout = JSON.parse(window.localStorage.getItem('hime.layout') || 'null');
    if (savedLayout && settingsRef.current.app_restore_layout !== false) {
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
          const loadedSettings = await invoke("load_settings");
          if (loadedSettings) {
            handleSettingsChange(loadedSettings);
          }
          const effectiveSettings = normalizeInlineCompletionSettings(loadedSettings || settingsRef.current);
          if (effectiveSettings.app_file_watcher_enabled) invoke('start_file_watcher').catch(console.error);
          refreshNimModels();
          const session = effectiveSettings.app_restore_workspace ? await invoke('load_workspace_session') : null;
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
      await invoke("start_lsp", { serverPath: server.command, args: server.args || [] });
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
            references: {},
            rename: {},
            codeAction: { codeActionLiteralSupport: { codeActionKind: { valueSet: ['quickfix', 'refactor', 'source', 'source.organizeImports'] } } },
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
    debugLog('Editor', 'File open requested', {
      path,
      monacoReady: Boolean(monacoRef.current),
      editorReady: Boolean(editorRef.current),
      openFiles: openFiles.length,
    });
    if (!monacoRef.current || !editorRef.current) {
      pendingFileOpenRef.current = path;
      debugLog('Editor', 'Queued file until Monaco editor is ready', { path });
      setShowGitDiffEditor(false);
      setPreviewMode(null);
      return;
    }

    const existingIndex = openFiles.findIndex(f => f.path === path);
    if (existingIndex !== -1) {
      debugLog('Editor', 'Activating existing file tab', { path, index: existingIndex });
      setActiveTabIndex(existingIndex);
      setPreviewMode(openFiles[existingIndex].previewMode || null);
      const model = modelsRef.current.get(path);
      if (model && editorRef.current) {
        editorRef.current.updateOptions(getFastOpenEditorOptions(openFiles[existingIndex].isLargeFile));
        editorRef.current.setModel(model);
      }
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
        content = await invoke("open_file", { path });
      } else {
        content = `// Mock content for ${path}`;
      }
      debugLog('Editor', 'File content loaded', { path, chars: content.length });
      const isLargeFile = isLargeTextFile(content);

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

      let model = modelsRef.current.get(path);
      if (model?.isDisposed?.()) {
        modelsRef.current.delete(path);
        model = null;
      }
      if (model) {
        model.setValue(content);
        debugLog('Editor', 'Reused existing Monaco model', { path, language: model.getLanguageId?.() });
      } else {
        model = monacoRef.current.editor.createModel(
          content,
          getMonacoLanguageFromExtension(path),
          monacoRef.current.Uri.file(path)
        );
        debugLog('Editor', 'Created Monaco model', { path, language: getMonacoLanguageFromExtension(path) });
      }
      modelsRef.current.set(path, model);

      const newFiles = [...openFiles, { path, isDirty: Boolean(draft && draft === content), previewMode: isMarkdownFile(path) ? 'markdown' : null, isLargeFile }];
      setOpenFiles(newFiles);
      setActiveTabIndex(newFiles.length - 1);
      setPreviewMode(isMarkdownFile(path) ? 'markdown' : null);
      pendingModelAttachRef.current = path;
      editorRef.current?.updateOptions(getFastOpenEditorOptions(isLargeFile));
      editorRef.current?.setModel(model);
      debugLog('Editor', 'Attached model immediately', { path, modelUri: model.uri.toString(), isLargeFile });
      window.requestAnimationFrame(() => {
        if (pendingModelAttachRef.current === path && editorRef.current && !model.isDisposed?.()) {
          editorRef.current.updateOptions(getFastOpenEditorOptions(isLargeFile));
          editorRef.current.setModel(model);
          editorRef.current.focus?.();
          debugLog('Editor', 'Re-attached model on animation frame', { path });
        }
      });
      setShowGitDiffEditor(false);
      setIsPaletteOpen(false);

      runWhenIdle(async () => {
        try {
          await ensureLanguageServerForPath(path);
          sendLspNotification("textDocument/didOpen", {
            textDocument: {
              uri: model.uri.toString(),
              languageId: getLanguageFromExtension(path),
              version: 1,
              text: content
            }
          });
          debugLog('Editor', 'LSP didOpen sent after editor attach', { path });
        } catch (error) {
          console.debug('Deferred LSP open failed:', error);
        }
      });
    } catch (error) {
      console.error("Open file error:", error);
    }
  };

  const openCitation = useCallback(async ({ path, startLine }) => {
    if (!path) return;
    await handleFileClick(path);
    window.requestAnimationFrame(() => {
      const editor = editorRef.current;
      const lineNumber = Math.max(1, Number(startLine) || 1);
      editor?.revealLineInCenter?.(lineNumber);
      editor?.setPosition?.({ lineNumber, column: 1 });
      editor?.focus?.();
    });
  }, [handleFileClick]);

  const handleTabClick = (index) => {
    setActiveTabIndex(index);
    const path = openFiles[index].path;
    setPreviewMode(openFiles[index].previewMode || null);
    const model = modelsRef.current.get(path);
    if (model && editorRef.current) {
      editorRef.current.updateOptions(getFastOpenEditorOptions(openFiles[index].isLargeFile));
      editorRef.current.setModel(model);
    } else if (editorRef.current) {
      editorRef.current.setModel(null);
    }
  };

  const handleCloseTab = (index) => {
    const file = openFiles[index];
    setRecentlyClosedFiles(prev => [file.path, ...prev.filter(path => path !== file.path)].slice(0, 10));
    if (file.isDirty) {
      if (!window.confirm(`${file.path.split('/').pop()} has unsaved changes. Close anyway?`)) {
        return;
      }
    }

    const closedModel = modelsRef.current.get(file.path);
    modelsRef.current.delete(file.path);
    if (closedModel && !closedModel.isDisposed?.()) {
      sendLspNotification("textDocument/didClose", {
        textDocument: { uri: closedModel.uri.toString() }
      });
      closedModel.dispose();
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
          editorRef.current.updateOptions({ readOnly: false, domReadOnly: false });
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
    if (!settingsRef.current.app_confirm_delete || window.confirm(`Delete ${path}?`)) {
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
            getMonacoLanguageFromExtension(newPath),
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
        openSettingsWindow();
      }

      // New File (Ctrl+N)
      if ((e.ctrlKey || e.metaKey) && e.key === 'n') {
        e.preventDefault();
        handleNewFile(".");
      }

      // Inline AI Chat (Ctrl+I / Cmd+I)
      if ((e.ctrlKey || e.metaKey) && e.key === 'i') {
        e.preventDefault();
        openInlineChat();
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
        if (inlineChat.isOpen) closeInlineChat();
        if (findIsOpen || replaceIsOpen) {
          editorRef.current?.trigger('editor', 'closeFindWidget');
          setFindIsOpen(false);
          setReplaceIsOpen(false);
        }
      }
    };

    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => window.removeEventListener('keydown', handleGlobalKeyDown);
  }, [sidebarCollapsed, sidebarWidth, lastSidebarWidth, isPaletteOpen, isSettingsOpen, isShortcutsOpen, findIsOpen, replaceIsOpen, inlineChat.isOpen, openInlineChat, closeInlineChat]);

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
        if (settingsRef.current.app_eslint_fix_on_save && isEslintFile(path)) {
          const eslintOutput = await invoke('eslint_fix_file', { path });
          if (eslintOutput.code === 0) {
            const fixedContent = await invoke('open_file', { path });
            if (fixedContent !== getModelValueSafe(model)) {
              model.setValue(fixedContent);
            }
          } else {
            notify('ESLint fix on save failed', `${eslintOutput.stdout}${eslintOutput.stderr}`.slice(0, 500), 'warning');
          }
        }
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

  const runEslintForActiveFile = async (fix = false) => {
    const model = editorRef.current?.getModel();
    const path = model?.uri?.fsPath;
    if (!path || !isEslintFile(path)) {
      notify('ESLint', 'Open a JavaScript or TypeScript file first.', 'warning');
      return;
    }
    if (model && openFiles.some(file => file.path === path && file.isDirty)) await handleSave();
    try {
      const output = await invoke(fix ? 'eslint_fix_file' : 'eslint_check_file', { path });
      const text = `${output.stdout}${output.stderr}`.trim() || (output.code === 0 ? 'No ESLint issues.' : 'ESLint finished with no output.');
      setTaskOutput({ code: output.code, stdout: output.stdout, stderr: output.stderr });
      setActivePanel('tasks');
      setSidebarCollapsed(false);
      if (fix && output.code === 0) {
        const fixedContent = await invoke('open_file', { path });
        model.setValue(fixedContent);
        setOpenFiles(prev => prev.map(file => file.path === path ? { ...file, isDirty: false } : file));
      }
      notify(fix ? 'ESLint fix complete' : 'ESLint check complete', text.slice(0, 500), output.code === 0 ? 'success' : 'warning');
    } catch (error) {
      notify('ESLint failed', String(error), 'error');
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
    debugLog('Editor', 'Monaco mounted', {
      pendingFile: pendingFileOpenRef.current,
      openFiles: openFilesRef.current.length,
    });
    if (!pendingFileOpenRef.current && openFilesRef.current.length === 0) {
      attachWelcomeModel(monaco, editor, buildWelcomeText(projectRoot, recentProjects), welcomeModelRef);
    }

    // Keep JSX/TSX highlighting lightweight. The TextMate/Onigasm path was skipped in
    // Tauri desktop and added large browser-preview chunks, so the fallback tokenizer is
    // the single supported React tokenizer.
    ensureReactLanguageIds(monaco);
    installFallbackReactTokenizers(monaco);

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
        { token: 'tag.html.js', foreground: '569cd6' },
        { token: 'tag.html.jsx', foreground: '569cd6' },
        { token: 'tag.html.tsx', foreground: '569cd6' },
        { token: 'metatag', foreground: '569cd6' },
        { token: 'entity.name.tag', foreground: '569cd6' },
        { token: 'entity.name.tag.js', foreground: '569cd6' },
        { token: 'entity.name.tag.jsx', foreground: '569cd6' },
        { token: 'entity.name.tag.tsx', foreground: '569cd6' },
        { token: 'punctuation.definition.tag', foreground: '808080' },
        { token: 'punctuation.definition.tag.js', foreground: '808080' },
        { token: 'punctuation.definition.tag.jsx', foreground: '808080' },
        { token: 'punctuation.definition.tag.tsx', foreground: '808080' },
        { token: 'delimiter', foreground: 'a9b7c6' },
        { token: 'delimiter.bracket', foreground: 'a9b7c6' },
        { token: 'delimiter.parenthesis', foreground: 'a9b7c6' },
        { token: 'delimiter.html', foreground: '808080' },
        { token: 'delimiter.html.js', foreground: '808080' },
        { token: 'delimiter.html.jsx', foreground: '808080' },
        { token: 'delimiter.html.tsx', foreground: '808080' },
        { token: 'attribute.name', foreground: '9cdcfe' },
        { token: 'attribute.name.jsx', foreground: '9cdcfe' },
        { token: 'attribute.name.js', foreground: '9cdcfe' },
        { token: 'attribute.name.tsx', foreground: '9cdcfe' },
        { token: 'attribute.value', foreground: 'ce9178' },
        { token: 'attribute.value.js', foreground: 'ce9178' },
        { token: 'attribute.value.jsx', foreground: 'ce9178' },
        { token: 'attribute.value.tsx', foreground: 'ce9178' },
        { token: 'entity.other.attribute-name', foreground: '9cdcfe' },
        { token: 'entity.other.attribute-name.js', foreground: '9cdcfe' },
        { token: 'entity.other.attribute-name.jsx', foreground: '9cdcfe' },
        { token: 'entity.other.attribute-name.tsx', foreground: '9cdcfe' },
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
        { token: 'tag.html.js', foreground: '0000ff' },
        { token: 'tag.html.jsx', foreground: '0000ff' },
        { token: 'tag.html.tsx', foreground: '0000ff' },
        { token: 'delimiter.html.js', foreground: '800000' },
        { token: 'delimiter.html.jsx', foreground: '800000' },
        { token: 'delimiter.html.tsx', foreground: '800000' },
        { token: 'entity.name.tag', foreground: '0000ff' },
        { token: 'entity.name.tag.js', foreground: '0000ff' },
        { token: 'entity.name.tag.jsx', foreground: '0000ff' },
        { token: 'entity.name.tag.tsx', foreground: '0000ff' },
        { token: 'punctuation.definition.tag', foreground: '800000' },
        { token: 'punctuation.definition.tag.js', foreground: '800000' },
        { token: 'punctuation.definition.tag.jsx', foreground: '800000' },
        { token: 'punctuation.definition.tag.tsx', foreground: '800000' },
        { token: 'attribute.name', foreground: 'ff0000' },
        { token: 'attribute.name.js', foreground: 'ff0000' },
        { token: 'attribute.name.jsx', foreground: 'ff0000' },
        { token: 'attribute.name.tsx', foreground: 'ff0000' },
        { token: 'attribute.value.js', foreground: 'a31515' },
        { token: 'attribute.value.jsx', foreground: 'a31515' },
        { token: 'attribute.value.tsx', foreground: 'a31515' },
        { token: 'entity.other.attribute-name', foreground: 'ff0000' },
        { token: 'entity.other.attribute-name.js', foreground: 'ff0000' },
        { token: 'entity.other.attribute-name.jsx', foreground: 'ff0000' },
        { token: 'entity.other.attribute-name.tsx', foreground: 'ff0000' },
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

    // Apply current theme from settingsRef so async settings loaded before Monaco mount are respected.
    monaco.editor.setTheme(getEffectiveMonacoTheme(settingsRef.current.theme));

    // Set initial theme and font from settings
    if (settings.font_size) {
      editor.updateOptions({ fontSize: settings.font_size });
    }
    editor.updateOptions({
      inlineSuggest: { enabled: Boolean(settingsRef.current.nim_inline_enabled), mode: 'subword', showToolbar: 'onHover' },
      suggest: { preview: true },
    });

    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.RightArrow, () => {
      editor.trigger('hime-inline-completion', 'editor.action.inlineSuggest.acceptNextWord');
    });
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.DownArrow, () => {
      editor.trigger('hime-inline-completion', 'editor.action.inlineSuggest.acceptNextLine');
    });

    // Register Completion Providers for all supported languages
    const languages = DEFAULT_INLINE_COMPLETION_LANGUAGES;
    if (!copilotProviderDisposableRef.current) {
      copilotProviderDisposableRef.current = monaco.languages.registerInlineCompletionsProvider(languages, {
        provideInlineCompletions: async (model, position, context, token) => {
          const empty = { items: [] };
          try {
            const currentSettings = settingsRef.current;
            const state = copilotStateRef.current;
            const now = Date.now();
            const enabledLanguages = Array.isArray(currentSettings.nim_inline_languages)
              ? currentSettings.nim_inline_languages
              : DEFAULT_INLINE_COMPLETION_SETTINGS.nim_inline_languages;
            const languageId = model.getLanguageId();
            if (!currentSettings.nim_inline_enabled) { logInlineCompletion('Inline disabled in settings', { languageId }); return empty; }
            if (!enabledLanguages.includes(languageId)) { logInlineCompletion('Inline skipped: language disabled', { languageId, enabledLanguages }); return empty; }
            if (!currentSettings.nim_model) { logInlineCompletion('Inline skipped: no model selected', { languageId }); return empty; }
            if (!window.__TAURI_INTERNALS__) { logInlineCompletion('Inline skipped: Tauri runtime unavailable'); return empty; }
            if (now < state.disabledUntil) { logInlineCompletion('Inline temporarily disabled after failures', { retryInMs: state.disabledUntil - now }); return empty; }
            if (state.inFlight) { logInlineCompletion('Inline skipped: request already in flight'); return empty; }
            if (!model || model.isDisposed?.() || token?.isCancellationRequested) { logInlineCompletion('Inline skipped: editor model unavailable or cancelled'); return empty; }

            const version = model.getVersionId?.() ?? 0;
            const uri = model.uri.toString();
            const linePrefix = model.getLineContent(position.lineNumber).slice(0, position.column - 1);
            const nearbyPrefix = linePrefix.trim().length >= 3
              ? linePrefix
              : model.getValueInRange(new monaco.Range(Math.max(1, position.lineNumber - 3), 1, position.lineNumber, position.column));
            if (nearbyPrefix.trim().length < 3) { logInlineCompletion('Inline skipped: nearby prefix too short', { length: nearbyPrefix.trim().length }); return empty; }

            const key = `${uri}:${version}:${position.lineNumber}:${position.column}:${nearbyPrefix.slice(-80)}`;
            if (state.cacheKey === key && state.cacheValue) {
              logInlineCompletion('Inline suggestion from cache', { languageId, chars: state.cacheValue.length });
              return { items: [{ insertText: state.cacheValue, range: new monaco.Range(position.lineNumber, position.column, position.lineNumber, position.column) }] };
            }

            const debounceMs = Math.max(250, Math.min(10000, Number(currentSettings.nim_inline_debounce_ms) || DEFAULT_INLINE_COMPLETION_SETTINGS.nim_inline_debounce_ms));
            const waitMs = Math.max(0, debounceMs - (now - state.lastStartedAt));
            if (waitMs > 0) {
              logInlineCompletion('Inline debouncing', { waitMs, debounceMs });
              await new Promise(resolve => setTimeout(resolve, waitMs));
              if (token?.isCancellationRequested || model.isDisposed?.() || model.getVersionId?.() !== version) { logInlineCompletion('Inline cancelled during debounce'); return empty; }
            }

            logInlineCompletion('Inline request sending', { languageId, model: currentSettings.nim_model, maxTokens: currentSettings.nim_inline_max_tokens, timeoutMs: currentSettings.nim_inline_timeout_ms });
            state.lastStartedAt = Date.now();
            const sequence = ++state.sequence;
            state.inFlight = true;
            const raw = await withTimeout(
              invokeNimChat(buildCopilotPrompt(model, position), {
                maxOutputLength: Math.max(16, Math.min(512, Number(currentSettings.nim_inline_max_tokens) || DEFAULT_INLINE_COMPLETION_SETTINGS.nim_inline_max_tokens)),
                temperature: 0.1,
              }),
              Math.max(1000, Math.min(30000, Number(currentSettings.nim_inline_timeout_ms) || DEFAULT_INLINE_COMPLETION_SETTINGS.nim_inline_timeout_ms)),
              'Inline completion timed out'
            );
            state.inFlight = false;
            if (token?.isCancellationRequested || sequence !== copilotStateRef.current.sequence) { logInlineCompletion('Inline response ignored: cancelled or superseded'); return empty; }
            if (model.isDisposed?.() || model.getVersionId?.() !== version) { logInlineCompletion('Inline response ignored: model changed'); return empty; }
            const currentPrefix = model.getLineContent(position.lineNumber).slice(0, position.column - 1);
            if (currentPrefix !== linePrefix) { logInlineCompletion('Inline response ignored: prefix changed'); return empty; }

            const insertText = sanitizeInlineCompletion(raw).replace(/^\s*\n/, '');
            if (!insertText) { logInlineCompletion('Inline empty response', { rawChars: raw?.length || 0 }); return empty; }
            if (currentPrefix.endsWith(insertText)) { logInlineCompletion('Inline duplicate response skipped', { chars: insertText.length }); return empty; }
            state.cacheKey = key;
            state.cacheValue = insertText;
            state.failures = 0;
            logInlineCompletion('Inline suggestion ready', { chars: insertText.length });
            return { items: [{ insertText, range: new monaco.Range(position.lineNumber, position.column, position.lineNumber, position.column) }] };
          } catch (error) {
            const state = copilotStateRef.current;
            state.inFlight = false;
            state.failures += 1;
            if (state.failures >= 3) state.disabledUntil = Date.now() + 30000;
            logInlineCompletion('Inline request failed', { error: String(error), failures: state.failures, disabledUntil: state.disabledUntil ? new Date(state.disabledUntil).toLocaleTimeString() : '' });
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
      monaco.languages.registerReferenceProvider(lang, {
        provideReferences: async (model, position) => {
          const result = await sendLspRequest('textDocument/references', {
            textDocument: { uri: model.uri.toString() },
            position: { line: position.lineNumber - 1, character: position.column - 1 },
            context: { includeDeclaration: true },
          }).catch(() => []);
          return (result || [])
            .filter(loc => loc?.uri && loc?.range)
            .map(loc => ({ uri: monaco.Uri.parse(loc.uri), range: lspRangeToMonaco(loc.range) }));
        }
      });
      monaco.languages.registerCodeActionProvider(lang, {
        provideCodeActions: async (model, range, context) => {
          const diagnostics = (context?.markers || []).map(marker => ({
            range: {
              start: { line: marker.startLineNumber - 1, character: marker.startColumn - 1 },
              end: { line: marker.endLineNumber - 1, character: marker.endColumn - 1 },
            },
            severity: marker.severity,
            code: marker.code,
            source: marker.source,
            message: marker.message,
          }));
          const actions = await sendLspRequest('textDocument/codeAction', {
            textDocument: { uri: model.uri.toString() },
            range: {
              start: { line: range.startLineNumber - 1, character: range.startColumn - 1 },
              end: { line: range.endLineNumber - 1, character: range.endColumn - 1 },
            },
            context: { diagnostics, only: context?.only ? [context.only] : undefined },
          }).catch(() => []);
          return {
            actions: (actions || []).filter(action => action?.title).map((action, index) => ({
              title: action.title,
              kind: action.kind,
              diagnostics: context?.markers || [],
              edit: lspWorkspaceEditToMonaco(action.edit),
              command: action.command ? {
                id: `hime.lsp.unhandledCommand.${index}`,
                title: action.command.title || action.title,
              } : undefined,
              isPreferred: Boolean(action.isPreferred),
            })),
            dispose: () => {},
          };
        }
      });
      monaco.languages.registerRenameProvider(lang, {
        provideRenameEdits: async (model, position, newName) => {
          const edit = await sendLspRequest('textDocument/rename', {
            textDocument: { uri: model.uri.toString() },
            position: { line: position.lineNumber - 1, character: position.column - 1 },
            newName
          }).catch(() => null);
          return lspWorkspaceEditToMonaco(edit) || { edits: [] };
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

    // Track cursor position for the status bar, throttled so typing does not re-render
    // the whole app on every caret movement.
    editor.onDidChangeCursorPosition((e) => {
      const next = { ln: e.position.lineNumber, col: e.position.column };
      cursorPosRef.current = next;
      if (cursorUpdateTimerRef.current) return;
      cursorUpdateTimerRef.current = window.setTimeout(() => {
        cursorUpdateTimerRef.current = null;
        setCursorPos(current => (
          current.ln === cursorPosRef.current.ln && current.col === cursorPosRef.current.col
            ? current
            : cursorPosRef.current
        ));
      }, 120);
    });

    // LSP/recovery didChange (debounced). Keep typing side effects off Monaco's hot path.
    let debounceTimer;
    let recoveryTimer;
    let pendingLspChanges = [];
    editor.onDidChangeModelContent((event) => {
      recordInputLatencyProbe();
      const model = editor.getModel();
      if (model) {
        const path = model.uri.fsPath || model.uri.path;
        const currentSettings = settingsRef.current;
        const languageId = model.getLanguageId();
        const enabledLanguages = Array.isArray(currentSettings.nim_inline_languages) ? currentSettings.nim_inline_languages : DEFAULT_INLINE_COMPLETION_SETTINGS.nim_inline_languages;
        const insertedText = event.changes.map(change => change.text).join('');
        const shouldTriggerInlineCompletion = insertedText.includes(' ') || insertedText.includes('\n');
        if (
          shouldTriggerInlineCompletion &&
          currentSettings.nim_inline_enabled &&
          enabledLanguages.includes(languageId) &&
          currentSettings.nim_model
        ) {
          const position = editor.getPosition();
          const linePrefix = position ? model.getLineContent(position.lineNumber).slice(0, position.column - 1) : '';
          const nearbyPrefix = position && linePrefix.trim().length < 3
            ? model.getValueInRange(new monacoRef.current.Range(Math.max(1, position.lineNumber - 3), 1, position.lineNumber, position.column))
            : linePrefix;
          if (nearbyPrefix.trim().length >= 3) {
            const debounceMs = Math.max(250, Math.min(10000, Number(currentSettings.nim_inline_debounce_ms) || DEFAULT_INLINE_COMPLETION_SETTINGS.nim_inline_debounce_ms));
            clearTimeout(inlineTriggerTimerRef.current);
            setInlineStatus(`Inline scheduled after ${insertedText.includes('\n') ? 'Enter' : 'Space'}`);
            inlineTriggerTimerRef.current = setTimeout(() => {
              if (!model.isDisposed?.() && editor.hasTextFocus()) {
                setInlineStatus('Inline triggered');
                editor.trigger('hime-inline-watcher', 'editor.action.inlineSuggest.trigger');
              }
            }, debounceMs);
          }
        } else if (shouldTriggerInlineCompletion) {
          clearTimeout(inlineTriggerTimerRef.current);
        }

        pendingLspChanges.push(...event.changes.map(change => ({
          range: {
            start: { line: change.range.startLineNumber - 1, character: change.range.startColumn - 1 },
            end: { line: change.range.endLineNumber - 1, character: change.range.endColumn - 1 },
          },
          rangeLength: change.rangeLength,
          text: change.text,
        })));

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
          const version = (model.version || 0) + 1;
          const contentChanges = pendingLspChanges.length ? pendingLspChanges : [{ text: getModelValueSafe(model) }];
          pendingLspChanges = [];
          sendLspNotification("textDocument/didChange", {
            textDocument: {
              uri: model.uri.toString(),
              version
            },
            contentChanges
          });
          model.version = version;
          if (autosaveEnabled) {
            clearTimeout(autosaveTimerRef.current);
            autosaveTimerRef.current = window.setTimeout(() => {
              if (!model.isDisposed?.() && editor.getModel() === model) handleSave();
            }, 2500);
          }
        }
      }, 500);
    });

    if (pendingFileOpenRef.current) {
      const pendingPath = pendingFileOpenRef.current;
      pendingFileOpenRef.current = null;
      debugLog('Editor', 'Processing queued file after Monaco mount', { pendingPath });
      window.requestAnimationFrame(() => handleFileClick(pendingPath));
    }

    // Add Save Command (Ctrl+S / Cmd+S)
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyS, handleSave);
    editor.addCommand(monaco.KeyMod.CtrlCmd | monaco.KeyCode.KeyI, openInlineChat);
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

  const writeToTerminal = (data, terminalId = activeTerminalId) => {
    if (window.__TAURI_INTERNALS__) {
      recordTerminalInput(terminalId, data);
      invoke("write_to_terminal", { terminalId, data }).catch(console.error);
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
  const [isTopMenuPinned, setIsTopMenuPinned] = useState(false);
  const [pinnedSubmenu, setPinnedSubmenu] = useState(null);
  const menuCloseTimerRef = useRef(null);
  const topMenuBarRef = useRef(null);

  const clearMenuCloseTimer = useCallback(() => {
    if (menuCloseTimerRef.current) {
      window.clearTimeout(menuCloseTimerRef.current);
      menuCloseTimerRef.current = null;
    }
  }, []);

  const openTopMenu = useCallback((key) => {
    clearMenuCloseTimer();
    setActiveMenu(current => {
      if (current !== key) setPinnedSubmenu(null);
      return key;
    });
  }, [clearMenuCloseTimer]);

  const closeTopMenu = useCallback(() => {
    clearMenuCloseTimer();
    setActiveMenu(null);
    setIsTopMenuPinned(false);
    setPinnedSubmenu(null);
  }, [clearMenuCloseTimer]);

  const pinTopMenu = useCallback((key) => {
    clearMenuCloseTimer();
    setActiveMenu(current => {
      const closing = current === key && isTopMenuPinned;
      setPinnedSubmenu(null);
      return closing ? null : key;
    });
    setIsTopMenuPinned(current => !(activeMenu === key && current));
  }, [activeMenu, clearMenuCloseTimer, isTopMenuPinned]);

  const pinSubmenu = useCallback((menuKey, itemIndex) => {
    setIsTopMenuPinned(true);
    setActiveMenu(menuKey);
    setPinnedSubmenu(current => current?.menuKey === menuKey && current?.itemIndex === itemIndex ? null : { menuKey, itemIndex });
  }, []);

  const scheduleTopMenuClose = useCallback(() => {
    if (isTopMenuPinned) return;
    clearMenuCloseTimer();
    menuCloseTimerRef.current = window.setTimeout(() => {
      setActiveMenu(null);
      menuCloseTimerRef.current = null;
    }, 140);
  }, [clearMenuCloseTimer, isTopMenuPinned]);

  useEffect(() => () => clearMenuCloseTimer(), [clearMenuCloseTimer]);

  useEffect(() => {
    if (!activeMenu) return;
    const handlePointerDown = (event) => {
      if (!topMenuBarRef.current?.contains(event.target)) closeTopMenu();
    };
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') closeTopMenu();
    };
    window.addEventListener('pointerdown', handlePointerDown, true);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('pointerdown', handlePointerDown, true);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [activeMenu, closeTopMenu]);

  const openRecentProject = async (path) => {
    if (!path || !window.__TAURI_INTERNALS__) return;
    await invoke('set_project_root', { path });
    setProjectRoot(path);
    rememberProject(path);
    setOpenFiles([]);
    setActiveTabIndex(-1);
    modelsRef.current.forEach(model => model.dispose());
    modelsRef.current.clear();
    editorRef.current?.setModel(welcomeModelRef.current || null);
    await fetchTree();
    notify('Project opened', path, 'success');
  };

  const menus = {
    file: {
      label: 'File',
      items: [
        { label: 'New File...', shortcut: 'Ctrl+N', action: () => handleNewFile(".") },
        { label: 'New Folder...', action: () => handleNewFolder(".") },
        { type: 'divider' },
        { label: 'Open Folder...', shortcut: 'Ctrl+O', action: handleOpenFilePicker },
        {
          label: 'Open Recent',
          submenu: recentProjects.length
            ? recentProjects.slice(0, 10).map(path => ({ label: path.split('/').pop() || path, detail: path, action: () => openRecentProject(path) }))
            : [{ label: 'No Recent Projects', disabled: true }],
        },
        { type: 'divider' },
        { label: 'Save', shortcut: 'Ctrl+S', action: handleSave },
        { label: 'Save All', action: handleSaveAll },
        { type: 'divider' },
        { label: 'Settings', shortcut: 'Ctrl+,', action: () => openSettingsWindow() },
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
        { type: 'divider' },
        { label: 'ESLint Check Current File', action: () => runEslintForActiveFile(false) },
        { label: 'ESLint Fix Current File', action: () => runEslintForActiveFile(true) },
        { type: 'divider' },
        { label: 'Inline AI Chat', shortcut: 'Ctrl+I', action: openInlineChat },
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
        { label: 'Copilot: Fix Diagnostics', action: runDiagnosticsFixer },
        { label: 'Copilot: Add Comments to Selection', action: () => runSelectionAiCommand('comments') },
        { label: 'Copilot: Generate Tests for Selection', action: () => runSelectionAiCommand('tests') },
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
        { label: 'Find References', shortcut: 'Shift+F12', action: openLspReferences },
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
        { label: 'New Terminal', shortcut: 'Ctrl+Shift+`', action: addTerminal },
        { label: 'Clear Terminal', action: () => writeToTerminal("clear\r") },
        { type: 'divider' },
        { label: 'Explain Terminal Error', action: () => openTerminalCopilot('explain') },
        { label: 'Fix Last Terminal Error', action: () => openTerminalCopilot('fix') },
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
    { icon: '🧹', label: 'ESLint: Check Current File', detail: 'Run ESLint on the active JS/TS file', action: () => runEslintForActiveFile(false) },
    { icon: '🧹', label: 'ESLint: Fix Current File', detail: 'Run ESLint --fix on the active JS/TS file', action: () => runEslintForActiveFile(true) },
    { icon: '▶️', label: 'Tasks: cargo check', detail: 'Run Rust check', action: () => { setTaskCommand('cd src-tauri && cargo check'); runTask('cd src-tauri && cargo check'); } },
    { icon: '🧱', label: 'C++: CMake Configure', detail: 'cmake -S . -B build -DCMAKE_EXPORT_COMPILE_COMMANDS=ON', action: () => { const command = 'cmake -S . -B build -DCMAKE_EXPORT_COMPILE_COMMANDS=ON'; setTaskCommand(command); runTask(command); } },
    { icon: '🧱', label: 'C++: CMake Build', detail: 'cmake --build build', action: () => { const command = 'cmake --build build'; setTaskCommand(command); runTask(command); } },
    { icon: '🛠️', label: 'C++: Make', detail: 'make -j', action: () => { const command = 'make -j'; setTaskCommand(command); runTask(command); } },
    { icon: '🛠️', label: 'C++: Ninja', detail: 'ninja -C build', action: () => { const command = 'ninja -C build'; setTaskCommand(command); runTask(command); } },
    { icon: '⚙️', label: 'C++: g++ Build Active File', detail: 'Compile active .cpp/.cc/.cxx file to build/<name>', action: () => {
      const activePath = openFiles[activeTabIndex]?.path;
      if (!activePath) return notify('No active file', 'Open a C++ source file first.', 'warn');
      const out = `build/${activePath.split('/').pop().replace(/\.(cpp|cc|cxx|c\+\+)$/i, '')}`;
      const command = `mkdir -p build && g++ -std=c++20 -Wall -Wextra -g "${activePath}" -o "${out}"`;
      setTaskCommand(command);
      runTask(command);
    } },
    { icon: '✨', label: `Editor: ${formatOnSave ? 'Disable' : 'Enable'} Format On Save`, detail: 'Toggle format before saving', action: () => setFormatOnSave(v => !v) },
    { icon: '💡', label: 'LSP: Quick Fix', detail: 'Show language server code actions for the current cursor or selection', action: openLspQuickFix },
    { icon: '🔎', label: 'LSP: Find References', detail: 'Find references using the active language server', action: openLspReferences },
    { icon: '✏️', label: 'LSP: Rename Symbol', detail: 'Rename symbol across files using the active language server', action: openLspRename },
    { icon: '🤖', label: 'Copilot: Explain Selection', detail: 'Explain highlighted code with NIM', action: () => runSelectionAiCommand('explain') },
    { icon: '🤖', label: 'Copilot: Fix Selection', detail: 'Replace highlighted code with an AI fix', action: () => runSelectionAiCommand('fix') },
    { icon: '🤖', label: 'Copilot: Refactor Selection', detail: 'Replace highlighted code with an AI refactor', action: () => runSelectionAiCommand('refactor') },
    { icon: '🩺', label: 'Copilot: Fix Diagnostics', detail: 'Generate previewed fixes from current Problems/LSP diagnostics', action: runDiagnosticsFixer },
    { icon: '🤖', label: 'Copilot: Add Comments to Selection', detail: 'Preview commented highlighted code', action: () => runSelectionAiCommand('comments') },
    { icon: '🤖', label: 'Copilot: Generate Tests for Selection', detail: 'Preview generated tests from highlighted code', action: () => runSelectionAiCommand('tests') },
    { icon: '💬', label: 'Copilot: Inline Chat', detail: 'Ask AI to edit selected code or insert at cursor', action: openInlineChat },
    { icon: '🤖', label: 'Copilot: Explain Terminal Error', detail: 'Explain recent output from the active terminal', action: () => openTerminalCopilot('explain') },
    { icon: '🤖', label: 'Copilot: Fix Last Terminal Error', detail: 'Suggest fixes using recent active terminal output', action: () => openTerminalCopilot('fix') },
    { icon: '🐞', label: 'Debug: Start Session', detail: 'Start DAP scaffold session', action: startDebug },
    { icon: '🖥️', label: 'Terminal: Clear', detail: 'Clear integrated terminal', action: () => writeToTerminal('clear\r') },
    { icon: '🖥️', label: 'Terminal: Show', detail: 'Expand terminal panel', action: () => setTerminalHeight(200) },
    { icon: '🎨', label: 'View: Toggle Sidebar', detail: 'Show or hide side bar', action: () => setSidebarCollapsed(!sidebarCollapsed) },
    { icon: '⚙️', label: 'Preferences: Open Settings', detail: 'Open Hime settings', action: () => openSettingsWindow() },
    { icon: '⌨️', label: 'Preferences: Keyboard Shortcuts', detail: 'Show keyboard shortcuts', action: () => setIsShortcutsOpen(true) },
    { icon: '🔧', label: 'LSP: Restart Rust Analyzer', detail: 'Restart rust-analyzer', action: () => invoke('start_lsp', { serverPath: 'rust-analyzer', args: [] }).catch(console.error) },
    { icon: '🔧', label: 'LSP: Restart clangd', detail: 'Restart clangd with background index and clang-tidy', action: () => invoke('start_lsp', { serverPath: 'clangd', args: ['--background-index', '--clang-tidy'] }).catch(console.error) },
  ];

  const welcomeProps = useMemo(() => ({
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
    onOpenSettings: () => openSettingsWindow(),
    onOpenPalette: openPalette,
  }), [projectRoot, recentProjects, handleOpenFilePicker, fetchTree, openSettingsWindow, openPalette]);

  return (
    <div className="ide-container" style={{
      '--sidebar-width': `${effectiveSidebarWidth}px`,
      '--terminal-height': `${terminalHeight}px`,
      '--right-ai-width': activePanel === 'ai' ? '360px' : '0px'
    }}>
      <Suspense fallback={null}>
      <SettingsPanel
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        currentSettings={settings}
        onSettingsChange={handleSettingsChange}
        nimModels={nimModels}
        nimModelStatus={nimModelStatus}
        onRefreshNimModels={refreshNimModels}
      />

      <KeyboardShortcutsPanel
        isOpen={isShortcutsOpen}
        onClose={() => setIsShortcutsOpen(false)}
      />

      {selectionAiPreview && (
        <div className="selection-ai-overlay" role="dialog" aria-modal="true" aria-label={`${selectionAiPreview.label} preview`}>
          <div className="selection-ai-modal">
            <div className="selection-ai-header">
              <div>
                <h3>{selectionAiPreview.label}</h3>
                <p>{selectionAiPreview.filePath} · {selectionAiPreview.language}</p>
              </div>
              <button type="button" onClick={() => setSelectionAiPreview(null)} aria-label="Close preview">×</button>
            </div>
            <div className="selection-ai-body">
              <section>
                <strong>Selected code</strong>
                <pre>{selectionAiPreview.originalText}</pre>
              </section>
              <section>
                <strong>AI result</strong>
                <pre>{selectionAiPreview.newText}</pre>
              </section>
            </div>
            <div className="selection-ai-actions">
              <button type="button" onClick={() => setSelectionAiPreview(null)}>Cancel</button>
              <button type="button" className="primary-panel-button" onClick={applySelectionAiPreview}>Apply</button>
            </div>
          </div>
        </div>
      )}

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
      <div className="top-menu-bar" ref={topMenuBarRef}>
        {Object.entries(menus).map(([key, menu]) => (
          <div
            key={key}
            className={`menu-item ${activeMenu === key ? 'active' : ''}`}
            onMouseEnter={() => openTopMenu(key)}
            onMouseLeave={scheduleTopMenuClose}
            onClick={(e) => {
              e.stopPropagation();
              pinTopMenu(key);
            }}
          >
            {menu.label}
            {activeMenu === key && (
              <div
                className="dropdown-menu"
                onMouseEnter={() => openTopMenu(key)}
                onMouseLeave={scheduleTopMenuClose}
              >
                {menu.items.map((item, i) => (
                  item.type === 'divider' ? (
                    <div key={i} className="menu-divider" />
	                  ) : (
	                    <div
	                      key={i}
	                      className={`dropdown-item ${item.submenu ? 'has-submenu' : ''} ${pinnedSubmenu?.menuKey === key && pinnedSubmenu?.itemIndex === i ? 'submenu-pinned' : ''} ${item.disabled ? 'disabled' : ''}`}
	                      title={item.detail || item.label}
	                      onClick={(e) => {
	                        e.stopPropagation();
	                        if (item.disabled) return;
	                        if (item.submenu) {
	                          pinSubmenu(key, i);
	                          return;
	                        }
	                        item.action?.();
	                        closeTopMenu();
	                      }}
	                    >
	                      <span className="dropdown-label">{item.label}</span>
	                      {item.shortcut && <span className="shortcut">{item.shortcut}</span>}
	                      {item.submenu && <span className="submenu-arrow">›</span>}
	                      {item.submenu && (
	                        <div className={`submenu-menu ${pinnedSubmenu?.menuKey === key && pinnedSubmenu?.itemIndex === i ? 'pinned' : ''}`}>
	                          {item.submenu.map((subItem, subIndex) => (
	                            <div
	                              key={`${subItem.label}-${subIndex}`}
	                              className={`dropdown-item submenu-item ${subItem.disabled ? 'disabled' : ''}`}
	                              title={subItem.detail || subItem.label}
	                              onClick={(e) => {
	                                e.stopPropagation();
	                                if (subItem.disabled) return;
	                                subItem.action?.();
	                                closeTopMenu();
	                              }}
	                            >
	                              <span className="dropdown-label">{subItem.label}</span>
	                            </div>
	                          ))}
	                        </div>
	                      )}
	                    </div>
	                  )
                ))}
              </div>
            )}
          </div>
        ))}
      </div>

      <ActivityBar
        activePanel={activePanel}
        sidebarCollapsed={sidebarCollapsed}
        isSettingsOpen={isSettingsOpen}
        onTogglePanel={(panel) => toggleActivityPanel(panel, panel === 'source' ? refreshGitStatus : undefined)}
        onOpenPalette={openPalette}
        onOpenSettings={() => openSettingsWindow()}
      />

      {/* Sidebar */}
      <div
        className={`sidebar ${sidebarCollapsed ? 'collapsed' : 'resizable'}`}
        style={{ overflowY: sidebarCollapsed ? 'hidden' : 'auto' }}
      >
        <SidebarPanels
          activePanel={activePanel === 'ai' ? 'explorer' : activePanel}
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
            options: projectSearchOptions,
            replaceText: projectReplaceText,
            replacePreview: projectReplacePreview,
            onQueryChange: setProjectSearchQuery,
            onOptionsChange: setProjectSearchOptions,
            onReplaceTextChange: setProjectReplaceText,
            onRunSearch: runProjectSearch,
            onPreviewReplace: runProjectReplacePreview,
            onApplyReplace: applyProjectReplace,
            onOpenFile: handleFileClick,
          }}
          problems={{ problems, onOpenProblem: openProblem }}
          git={{
            files: gitFiles,
            diffText: gitDiffText,
            onRefresh: refreshGitStatus,
            onLoadDiff: loadGitDiff,
            onStageFile: (path) => updateGitIndex('stage', path),
            onUnstageFile: (path) => updateGitIndex('unstage', path),
            onBackendNeeded: (feature) => notify('Backend needed', `${feature} requires a matching Tauri command.`, 'warning'),
          }}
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
            activeFileContent: activeFileContentForAi,
            settings: {
              nim_model: settings.nim_model,
              nim_temperature: settings.nim_temperature,
              nim_max_output_length: settings.nim_max_output_length,
            },
            hasNimCredentials: Boolean(settings.nim_api_key?.trim()),
            onOpenSettings: () => openSettingsWindow(),
            onOpenCitation: openCitation,
            commandRequest: aiCommandRequest,
            onCommandRequestHandled: (id) => setAiCommandRequest(prev => prev?.id === id ? null : prev),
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
        activeFileContent={activeFileContentForAi}
        previewMode={previewMode}
        markdownHtml={markdownHtml}
        imageSrc={getPreviewImageSrc(activePath)}
        inlineChat={inlineChat}
        projectRoot={projectRoot}
        outlineItems={outlineItems}
        recentlyClosedFiles={recentlyClosedFiles}
        onReopenClosedFile={(path) => handleFileClick(path)}
        onQuickFix={openLspQuickFix}
        onFindReferences={openLspReferences}
        onRenameSymbol={openLspRename}
        onWorkspaceSymbols={() => openPalette('mixed')}
        onInlineChatPromptChange={(prompt) => setInlineChat(prev => ({ ...prev, prompt, error: '' }))}
        onInlineChatSubmit={runInlineChatEdit}
        onInlineChatClose={closeInlineChat}
        welcome={welcomeProps}
      />

      {activePanel === 'ai' && (
        <aside className="right-ai-pane" aria-label="Hime Copilot">
          <AiPanel
            activePath={activePath}
            activeFileContent={activeFileContentForAi}
            projectRoot={projectRoot}
            settings={{
              nim_model: settings.nim_model,
              nim_temperature: settings.nim_temperature,
              nim_max_output_length: settings.nim_max_output_length,
              nim_thinking_enabled: settings.nim_thinking_enabled,
            }}
            hasNimCredentials={Boolean(settings.nim_api_key?.trim())}
            onOpenSettings={() => openSettingsWindow()}
            onOpenCitation={openCitation}
            terminalContext={activeTerminalContext}
            promptOverride={copilotPromptOverride}
          />
        </aside>
      )}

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
          onTerminalOutput={recordTerminalOutput}
          onTerminalInput={recordTerminalInput}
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
        <div className="status-bar-item" title="Inline AI completion status. Open DevTools console and filter for [Hime Inline Completion] for detailed logs.">
          <span>✨</span>
          <span>{inlineStatus}</span>
        </div>
        <div
          className={`status-bar-item ${memoryTrendWarning ? 'warning' : ''}`}
          title={memoryTrendWarning
            ? `Possible leak: +${formatBytes(memoryTrendWarning.growth)} over ${Math.round(memoryTrendWarning.windowMs / 1000)}s idle (${formatBytes(memoryTrendWarning.from)} → ${formatBytes(memoryTrendWarning.to)})`
            : memoryUsage?.error ? `Memory usage unavailable: ${memoryUsage.error}` : `Memory usage (${memoryUsage?.source || 'loading'})`}
        >
          <span>{memoryTrendWarning ? '⚠️' : '🧠'}</span>
          <span>{memoryUsage?.rss_bytes ? formatBytes(memoryUsage.rss_bytes) : 'Memory ...'}</span>
        </div>
        {settings.app_perf_monitor_enabled && (
          <div
            className={`status-bar-item ${inputLatency?.ms > 32 ? 'warning' : ''}`}
            title="Input latency meter: time from Monaco content change to next animation frame. Updates are throttled and disabled by default."
          >
            <span>⏱️</span>
            <span>{inputLatency ? `${inputLatency.ms.toFixed(1)} ms input` : 'Input ...'}</span>
          </div>
        )}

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
          {activePath ? getLanguageLabelFromExtension(activePath) : "Plain Text"}
        </div>
      </div>
      </Suspense>
    </div>
  );
}

export default App;
