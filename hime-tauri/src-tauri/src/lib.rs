use futures_util::StreamExt;
use notify::{Config, EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use portable_pty::{native_pty_system, CommandBuilder, PtyPair, PtySize};
use regex::{Regex, RegexBuilder};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::io::{BufRead, BufReader, Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::thread;
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_log::{Target, TargetKind};

struct TerminalState {
    sessions: Arc<Mutex<HashMap<String, TerminalSession>>>,
}

struct TerminalSession {
    pty_pair: PtyPair,
    writer: Box<dyn Write + Send>,
    child: Box<dyn portable_pty::Child + Send>,
}

impl TerminalState {
    fn new() -> Self {
        Self {
            sessions: Arc::new(Mutex::new(HashMap::new())),
        }
    }
}

struct LspState {
    sessions: Arc<Mutex<HashMap<String, LspSession>>>,
    default_session_id: Arc<Mutex<Option<String>>>,
    next_id: AtomicU32,
}

struct LspSession {
    child: std::process::Child,
    stdin: std::process::ChildStdin,
    server_path: String,
    root: Option<String>,
}

#[derive(serde::Serialize)]
struct LspSessionInfo {
    session_id: String,
    server_path: String,
    root: Option<String>,
}

impl LspState {
    fn new() -> Self {
        Self {
            sessions: Arc::new(Mutex::new(HashMap::new())),
            default_session_id: Arc::new(Mutex::new(None)),
            next_id: AtomicU32::new(1),
        }
    }
}

struct WatcherState {
    watcher: Mutex<Option<RecommendedWatcher>>,
}

impl WatcherState {
    fn new() -> Self {
        Self {
            watcher: Mutex::new(None),
        }
    }
}

const KEYRING_SERVICE: &str = "hime-tauri-nvidia-nim";
const KEYRING_USER: &str = "default";
static NIM_API_KEY_CACHE: OnceLock<Mutex<Option<String>>> = OnceLock::new();
static NIM_HTTP_CLIENT: OnceLock<reqwest::Client> = OnceLock::new();

fn nim_api_key_cache() -> &'static Mutex<Option<String>> {
    NIM_API_KEY_CACHE.get_or_init(|| Mutex::new(None))
}

fn nim_http_client() -> &'static reqwest::Client {
    NIM_HTTP_CLIENT.get_or_init(reqwest::Client::new)
}

struct TaskState {
    running: Arc<Mutex<HashMap<String, u32>>>,
    history: Arc<Mutex<Vec<TaskHistoryEntry>>>,
}

#[derive(serde::Serialize, serde::Deserialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
struct HimeWorkspaceConfig {
    roots: Vec<String>,
    tasks: Vec<HimeTaskDefinition>,
    env: HashMap<String, String>,
    ai: serde_json::Value,
    lsp: serde_json::Value,
    trusted: Option<bool>,
}

#[derive(serde::Serialize, serde::Deserialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
struct HimeTaskDefinition {
    name: String,
    command: String,
    env: Option<HashMap<String, String>>,
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct SecurityDecision {
    allowed: bool,
    reason: String,
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct PackagingMetadata {
    name: String,
    version: String,
    description: String,
    authors: Vec<String>,
    license: String,
    platform: String,
}

impl TaskState {
    fn new() -> Self {
        Self {
            running: Arc::new(Mutex::new(HashMap::new())),
            history: Arc::new(Mutex::new(Vec::new())),
        }
    }
}

#[derive(Clone, serde::Serialize)]
struct TaskHistoryEntry {
    task_id: String,
    command: String,
    status: String,
    code: Option<i32>,
}

#[derive(serde::Serialize)]
struct MemoryUsage {
    rss_bytes: u64,
    virtual_bytes: Option<u64>,
}

#[cfg(target_os = "linux")]
fn current_process_memory_usage() -> Result<MemoryUsage, String> {
    let statm = fs::read_to_string("/proc/self/statm").map_err(|error| error.to_string())?;
    let mut fields = statm.split_whitespace();
    let virtual_pages = fields
        .next()
        .ok_or_else(|| "missing virtual memory field".to_string())?
        .parse::<u64>()
        .map_err(|error| error.to_string())?;
    let resident_pages = fields
        .next()
        .ok_or_else(|| "missing resident memory field".to_string())?
        .parse::<u64>()
        .map_err(|error| error.to_string())?;
    let page_size = 4096_u64;
    Ok(MemoryUsage {
        rss_bytes: resident_pages.saturating_mul(page_size),
        virtual_bytes: Some(virtual_pages.saturating_mul(page_size)),
    })
}

#[cfg(target_os = "macos")]
fn current_process_memory_usage() -> Result<MemoryUsage, String> {
    let pid = std::process::id().to_string();
    let output = Command::new("ps")
        .args(["-o", "rss=", "-o", "vsz=", "-p", &pid])
        .output()
        .map_err(|error| error.to_string())?;
    if !output.status.success() {
        return Err(String::from_utf8_lossy(&output.stderr).trim().to_string());
    }
    let stdout = String::from_utf8_lossy(&output.stdout);
    let mut fields = stdout.split_whitespace();
    let rss_kb = fields
        .next()
        .ok_or_else(|| "missing resident memory field".to_string())?
        .parse::<u64>()
        .map_err(|error| error.to_string())?;
    let virtual_kb = fields
        .next()
        .ok_or_else(|| "missing virtual memory field".to_string())?
        .parse::<u64>()
        .map_err(|error| error.to_string())?;
    Ok(MemoryUsage {
        rss_bytes: rss_kb.saturating_mul(1024),
        virtual_bytes: Some(virtual_kb.saturating_mul(1024)),
    })
}

#[cfg(windows)]
fn current_process_memory_usage() -> Result<MemoryUsage, String> {
    let pid = std::process::id().to_string();
    let script = format!(
        "(Get-Process -Id {}).WorkingSet64.ToString() + ',' + (Get-Process -Id {}).VirtualMemorySize64.ToString()",
        pid, pid
    );
    let output = Command::new("powershell")
        .args(["-NoProfile", "-Command", &script])
        .output()
        .map_err(|error| error.to_string())?;
    if !output.status.success() {
        return Err(String::from_utf8_lossy(&output.stderr).trim().to_string());
    }
    let stdout = String::from_utf8_lossy(&output.stdout);
    let mut fields = stdout.trim().split(',');
    let rss_bytes = fields
        .next()
        .ok_or_else(|| "missing working set memory field".to_string())?
        .trim()
        .parse::<u64>()
        .map_err(|error| error.to_string())?;
    let virtual_bytes = fields
        .next()
        .and_then(|value| value.trim().parse::<u64>().ok());
    Ok(MemoryUsage {
        rss_bytes,
        virtual_bytes,
    })
}

#[cfg(all(not(target_os = "linux"), not(target_os = "macos"), not(windows)))]
fn current_process_memory_usage() -> Result<MemoryUsage, String> {
    Err("memory usage is not implemented for this platform".to_string())
}

#[tauri::command]
fn get_memory_usage() -> Result<MemoryUsage, String> {
    current_process_memory_usage()
}

struct ProjectState {
    root: Mutex<PathBuf>,
}

struct CodeIndexState {
    inner: Arc<Mutex<CodeIndex>>,
}

#[derive(Default)]
struct CodeIndex {
    root: PathBuf,
    files: HashMap<String, IndexedFile>,
    file_order: Vec<String>,
}

#[derive(Clone)]
struct IndexedFile {
    modified: Option<std::time::SystemTime>,
    size: u64,
    symbols: Vec<ProjectContextSymbol>,
    imports: Vec<ProjectContextImport>,
    chunks: Vec<ProjectContextChunk>,
    terms: HashSet<String>,
}

impl CodeIndexState {
    fn new() -> Self {
        Self {
            inner: Arc::new(Mutex::new(CodeIndex::default())),
        }
    }
}

fn canonical_existing(path: &Path) -> Result<PathBuf, String> {
    fs::canonicalize(path).map_err(|e| format!("{}: {}", path.display(), e))
}

fn ensure_safe_relative_path(path: &str) -> Result<&Path, String> {
    let p = Path::new(path);
    if p.is_absolute() {
        return Err("Absolute paths are not allowed. Select a project root first.".into());
    }
    if p.components()
        .any(|c| matches!(c, std::path::Component::ParentDir))
    {
        return Err("Parent directory traversal is not allowed.".into());
    }
    Ok(p)
}

fn project_root(state: &tauri::State<ProjectState>) -> Result<PathBuf, String> {
    state
        .root
        .lock()
        .map_err(|e| e.to_string())
        .map(|p| p.clone())
}

fn resolve_path_for_read(
    state: &tauri::State<ProjectState>,
    path: String,
) -> Result<PathBuf, String> {
    let relative = ensure_safe_relative_path(&path)?;
    let root = project_root(state)?;
    let resolved = if path == "." || path.is_empty() {
        root.clone()
    } else {
        root.join(relative)
    };
    let canonical = canonical_existing(&resolved)?;
    if canonical.starts_with(&root) {
        Ok(canonical)
    } else {
        Err("Resolved path is outside the selected project root.".into())
    }
}

fn resolve_path_for_write(
    state: &tauri::State<ProjectState>,
    path: String,
) -> Result<PathBuf, String> {
    let relative = ensure_safe_relative_path(&path)?;
    let root = project_root(state)?;
    let resolved = if path == "." || path.is_empty() {
        root.clone()
    } else {
        root.join(relative)
    };
    let parent = resolved.parent().ok_or("Path has no parent directory")?;
    let canonical_parent = canonical_existing(parent)?;
    if canonical_parent.starts_with(&root) {
        Ok(resolved)
    } else {
        Err("Target path is outside the selected project root.".into())
    }
}

fn shell_command(cwd: &Path) -> CommandBuilder {
    #[cfg(windows)]
    {
        let mut cmd =
            CommandBuilder::new(std::env::var("COMSPEC").unwrap_or_else(|_| "cmd.exe".to_string()));
        cmd.cwd(cwd);
        cmd
    }
    #[cfg(not(windows))]
    {
        let mut cmd =
            CommandBuilder::new(std::env::var("SHELL").unwrap_or_else(|_| "/bin/sh".to_string()));
        cmd.cwd(cwd);
        cmd
    }
}

fn spawn_lsp_session(
    app: AppHandle,
    state: &tauri::State<LspState>,
    session_id: String,
    server_path: String,
    args: Option<Vec<String>>,
    root: Option<String>,
) -> Result<(), String> {
    let _ = stop_lsp_session(state.clone(), session_id.clone());
    let mut command = std::process::Command::new(&server_path);
    if let Some(args) = &args {
        command.args(args);
    }
    if let Some(root) = &root {
        command.current_dir(root);
    }
    let mut child = command
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| e.to_string())?;

    let stdin = child.stdin.take().ok_or("Failed to open LSP stdin")?;
    let stdout = child.stdout.take().ok_or("Failed to open LSP stdout")?;
    let stderr = child.stderr.take().ok_or("Failed to open LSP stderr")?;

    let app_handle = app.clone();
    let stdout_id = session_id.clone();
    thread::spawn(move || {
        let mut reader = BufReader::new(stdout);
        loop {
            let mut line = String::new();
            let mut content_length = 0usize;
            loop {
                line.clear();
                match reader.read_line(&mut line) {
                    Ok(0) => return,
                    Ok(_) => {
                        if line == "\r\n" || line == "\n" {
                            break;
                        }
                        if line.to_ascii_lowercase().starts_with("content-length:") {
                            if let Some(len_part) = line.split(':').nth(1) {
                                content_length = len_part.trim().parse().unwrap_or(0);
                            }
                        }
                    }
                    Err(err) => {
                        let _ = app_handle.emit(
                            "lsp-error",
                            serde_json::json!({"session_id": stdout_id, "error": err.to_string()}),
                        );
                        return;
                    }
                }
            }
            if content_length > 0 {
                let mut body = vec![0u8; content_length];
                match reader.read_exact(&mut body) {
                    Ok(_) => {
                        let message = String::from_utf8_lossy(&body).to_string();
                        let _ = app_handle.emit("lsp-message", message.clone());
                        let _ = app_handle.emit(
                            "lsp-message-v2",
                            serde_json::json!({ "session_id": stdout_id, "message": message }),
                        );
                    }
                    Err(err) => {
                        let _ = app_handle.emit(
                            "lsp-error",
                            serde_json::json!({"session_id": stdout_id, "error": err.to_string()}),
                        );
                        return;
                    }
                }
            }
        }
    });

    let err_handle = app.clone();
    let stderr_id = session_id.clone();
    thread::spawn(move || {
        for line in BufReader::new(stderr).lines().map_while(Result::ok) {
            let _ = err_handle.emit("lsp-stderr", line.clone());
            let _ = err_handle.emit(
                "lsp-stderr-v2",
                serde_json::json!({ "session_id": stderr_id, "data": line }),
            );
        }
    });

    state.sessions.lock().map_err(|e| e.to_string())?.insert(
        session_id.clone(),
        LspSession {
            child,
            stdin,
            server_path,
            root,
        },
    );
    *state.default_session_id.lock().map_err(|e| e.to_string())? = Some(session_id);
    Ok(())
}

#[tauri::command]
fn start_lsp(
    app: AppHandle,
    state: tauri::State<LspState>,
    server_path: String,
    args: Option<Vec<String>>,
) -> Result<(), String> {
    spawn_lsp_session(app, &state, "default".into(), server_path, args, None)
}

#[tauri::command]
fn start_lsp_session(
    app: AppHandle,
    state: tauri::State<LspState>,
    session_id: String,
    server_path: String,
    args: Option<Vec<String>>,
    root: Option<String>,
) -> Result<(), String> {
    spawn_lsp_session(app, &state, session_id, server_path, args, root)
}

#[tauri::command]
fn stop_lsp(state: tauri::State<LspState>) -> Result<(), String> {
    let id = state
        .default_session_id
        .lock()
        .map_err(|e| e.to_string())?
        .clone()
        .unwrap_or_else(|| "default".into());
    stop_lsp_session(state, id)
}

#[tauri::command]
fn stop_lsp_session(state: tauri::State<LspState>, session_id: String) -> Result<(), String> {
    if let Some(mut session) = state
        .sessions
        .lock()
        .map_err(|e| e.to_string())?
        .remove(&session_id)
    {
        let _ = session.child.kill();
        let _ = session.child.wait();
    }
    let mut default = state.default_session_id.lock().map_err(|e| e.to_string())?;
    if default.as_deref() == Some(&session_id) {
        *default = None;
    }
    Ok(())
}

#[tauri::command]
fn list_lsp_sessions(state: tauri::State<LspState>) -> Result<Vec<LspSessionInfo>, String> {
    Ok(state
        .sessions
        .lock()
        .map_err(|e| e.to_string())?
        .iter()
        .map(|(session_id, session)| LspSessionInfo {
            session_id: session_id.clone(),
            server_path: session.server_path.clone(),
            root: session.root.clone(),
        })
        .collect())
}

#[tauri::command]
fn get_next_lsp_id(state: tauri::State<LspState>) -> u32 {
    state.next_id.fetch_add(1, Ordering::SeqCst)
}

#[tauri::command]
fn send_lsp_message(state: tauri::State<LspState>, message: String) -> Result<(), String> {
    let id = state
        .default_session_id
        .lock()
        .map_err(|e| e.to_string())?
        .clone()
        .unwrap_or_else(|| "default".into());
    send_lsp_message_to_session(state, id, message)
}

#[tauri::command]
fn send_lsp_message_to_session(
    state: tauri::State<LspState>,
    session_id: String,
    message: String,
) -> Result<(), String> {
    let mut guard = state.sessions.lock().map_err(|e| e.to_string())?;
    let session = guard
        .get_mut(&session_id)
        .ok_or("LSP session is not running")?;
    let content = format!(
        "Content-Length: {}\r\n\r\n{}",
        message.as_bytes().len(),
        message
    );
    session
        .stdin
        .write_all(content.as_bytes())
        .map_err(|e| e.to_string())?;
    session.stdin.flush().map_err(|e| e.to_string())
}

#[tauri::command]
fn send_lsp_request(
    state: tauri::State<LspState>,
    session_id: Option<String>,
    id: serde_json::Value,
    method: String,
    params: Option<serde_json::Value>,
) -> Result<(), String> {
    let target = session_id.unwrap_or_else(|| {
        state
            .default_session_id
            .lock()
            .map(|v| v.clone())
            .ok()
            .flatten()
            .unwrap_or_else(|| "default".into())
    });
    let message = serde_json::json!({"jsonrpc":"2.0","id":id,"method":method,"params":params.unwrap_or(serde_json::Value::Null)}).to_string();
    send_lsp_message_to_session(state, target, message)
}

#[tauri::command]
fn start_terminal(
    app: AppHandle,
    state: tauri::State<TerminalState>,
    project: tauri::State<ProjectState>,
    terminal_id: Option<String>,
) -> Result<(), String> {
    let terminal_id = terminal_id.unwrap_or_else(|| "default".to_string());
    stop_terminal(state.clone(), Some(terminal_id.clone()))?;
    let root = project_root(&project)?;

    let pty_system = native_pty_system();
    let pty_pair = pty_system
        .openpty(PtySize {
            rows: 24,
            cols: 80,
            pixel_width: 0,
            pixel_height: 0,
        })
        .map_err(|e| e.to_string())?;

    let child = pty_pair
        .slave
        .spawn_command(shell_command(&root))
        .map_err(|e| e.to_string())?;
    let mut reader = pty_pair
        .master
        .try_clone_reader()
        .map_err(|e| e.to_string())?;
    let writer = pty_pair.master.take_writer().map_err(|e| e.to_string())?;

    let app_handle = app.clone();
    let emit_id = terminal_id.clone();
    thread::spawn(move || {
        let mut buffer = [0u8; 4096];
        loop {
            match reader.read(&mut buffer) {
                Ok(0) => break,
                Ok(n) => {
                    let output = String::from_utf8_lossy(&buffer[..n]).to_string();
                    if app_handle
                        .emit(
                            "terminal-output-v2",
                            serde_json::json!({ "terminal_id": emit_id, "data": output }),
                        )
                        .is_err()
                    {
                        break;
                    }
                }
                Err(_) => break,
            }
        }
    });

    state.sessions.lock().map_err(|e| e.to_string())?.insert(
        terminal_id,
        TerminalSession {
            pty_pair,
            writer,
            child,
        },
    );
    Ok(())
}

#[tauri::command]
fn stop_terminal(
    state: tauri::State<TerminalState>,
    terminal_id: Option<String>,
) -> Result<(), String> {
    let id = terminal_id.unwrap_or_else(|| "default".to_string());
    if let Some(mut session) = state
        .sessions
        .lock()
        .map_err(|e| e.to_string())?
        .remove(&id)
    {
        let _ = session.child.kill();
        let _ = session.child.wait();
    }
    Ok(())
}

#[tauri::command]
fn resize_terminal(
    state: tauri::State<TerminalState>,
    rows: u16,
    cols: u16,
    terminal_id: Option<String>,
) -> Result<(), String> {
    let id = terminal_id.unwrap_or_else(|| "default".to_string());
    let guard = state.sessions.lock().map_err(|e| e.to_string())?;
    let session = guard.get(&id).ok_or("Terminal is not running")?;
    session
        .pty_pair
        .master
        .resize(PtySize {
            rows,
            cols,
            pixel_width: 0,
            pixel_height: 0,
        })
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn write_to_terminal(
    state: tauri::State<TerminalState>,
    data: String,
    terminal_id: Option<String>,
) -> Result<(), String> {
    let id = terminal_id.unwrap_or_else(|| "default".to_string());
    let mut guard = state.sessions.lock().map_err(|e| e.to_string())?;
    let session = guard.get_mut(&id).ok_or("Terminal is not running")?;
    session
        .writer
        .write_all(data.as_bytes())
        .map_err(|e| e.to_string())?;
    session.writer.flush().map_err(|e| e.to_string())
}

#[derive(serde::Serialize, serde::Deserialize)]
struct AppSettings {
    #[serde(default = "default_theme")]
    theme: String,
    #[serde(default = "default_font_size")]
    font_size: u32,
    #[serde(default)]
    last_project: String,
    #[serde(default = "default_nim_base_url")]
    nim_base_url: String,
    #[serde(default = "default_nim_model")]
    nim_model: String,
    #[serde(default)]
    nim_api_key: String,
    #[serde(default)]
    nim_inline_enabled: bool,
    #[serde(default = "default_nim_inline_languages")]
    nim_inline_languages: Vec<String>,
    #[serde(default = "default_nim_inline_debounce_ms")]
    nim_inline_debounce_ms: u32,
    #[serde(default = "default_nim_inline_timeout_ms")]
    nim_inline_timeout_ms: u32,
    #[serde(default = "default_nim_inline_max_tokens")]
    nim_inline_max_tokens: u32,
    #[serde(default = "default_nim_max_output_length")]
    nim_max_output_length: u32,
    #[serde(default = "default_nim_temperature")]
    nim_temperature: f32,
    #[serde(default)]
    nim_thinking_enabled: bool,
    #[serde(default)]
    app_autosave_enabled: bool,
    #[serde(default = "default_true")]
    app_format_on_save: bool,
    #[serde(default = "default_true")]
    app_restore_workspace: bool,
    #[serde(default = "default_true")]
    app_restore_layout: bool,
    #[serde(default = "default_true")]
    app_file_watcher_enabled: bool,
    #[serde(default = "default_true")]
    app_confirm_delete: bool,
    #[serde(default = "default_true")]
    app_terminal_history_enabled: bool,
    #[serde(default)]
    app_reduce_motion: bool,
    #[serde(default)]
    app_eslint_fix_on_save: bool,
}

fn default_theme() -> String {
    "darcula".into()
}

fn default_font_size() -> u32 {
    13
}

fn default_true() -> bool {
    true
}

fn default_nim_base_url() -> String {
    "https://integrate.api.nvidia.com/v1".into()
}

fn default_nim_model() -> String {
    "meta/llama-3.1-70b-instruct".into()
}

fn default_nim_max_output_length() -> u32 {
    512
}

fn default_nim_inline_languages() -> Vec<String> {
    [
        "rust",
        "javascript",
        "typescript",
        "html",
        "css",
        "json",
        "markdown",
        "toml",
    ]
    .iter()
    .map(|language| language.to_string())
    .collect()
}

fn default_nim_inline_debounce_ms() -> u32 {
    2500
}

fn default_nim_inline_timeout_ms() -> u32 {
    7000
}

fn default_nim_inline_max_tokens() -> u32 {
    96
}

fn default_nim_temperature() -> f32 {
    0.2
}

fn default_app_settings() -> AppSettings {
    AppSettings {
        theme: default_theme(),
        font_size: default_font_size(),
        last_project: String::new(),
        nim_base_url: default_nim_base_url(),
        nim_model: default_nim_model(),
        nim_api_key: String::new(),
        nim_inline_enabled: true,
        nim_inline_languages: default_nim_inline_languages(),
        nim_inline_debounce_ms: default_nim_inline_debounce_ms(),
        nim_inline_timeout_ms: default_nim_inline_timeout_ms(),
        nim_inline_max_tokens: default_nim_inline_max_tokens(),
        nim_max_output_length: default_nim_max_output_length(),
        nim_temperature: default_nim_temperature(),
        nim_thinking_enabled: false,
        app_autosave_enabled: false,
        app_format_on_save: true,
        app_restore_workspace: true,
        app_restore_layout: true,
        app_file_watcher_enabled: true,
        app_confirm_delete: true,
        app_terminal_history_enabled: true,
        app_reduce_motion: false,
        app_eslint_fix_on_save: false,
    }
}

#[tauri::command]
fn save_settings(app: AppHandle, mut settings: AppSettings) -> Result<(), String> {
    if !settings.nim_api_key.trim().is_empty() {
        save_nim_api_key(settings.nim_api_key.clone())?;
        settings.nim_api_key.clear();
    }
    let path = app
        .path()
        .app_local_data_dir()
        .map_err(|e| e.to_string())?
        .join("settings.json");
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let content = serde_json::to_string_pretty(&settings).map_err(|e| e.to_string())?;
    fs::write(path, content).map_err(|e| e.to_string())
}

#[tauri::command]
fn load_settings(app: AppHandle) -> Result<AppSettings, String> {
    let path = app
        .path()
        .app_local_data_dir()
        .map_err(|e| e.to_string())?
        .join("settings.json");
    if !path.exists() {
        return Ok(default_app_settings());
    }
    let content = fs::read_to_string(path).map_err(|e| e.to_string())?;
    let mut settings: AppSettings = serde_json::from_str(&content).map_err(|e| e.to_string())?;
    if settings.nim_api_key.trim().is_empty() {
        settings.nim_api_key = load_nim_api_key_from_keyring().unwrap_or_default();
    }
    Ok(settings)
}

#[derive(serde::Serialize, serde::Deserialize, Clone)]
struct ConversationMessage {
    role: String,
    content: String,
    #[serde(default)]
    created_at: Option<String>,
}

#[derive(serde::Serialize, serde::Deserialize, Clone)]
struct ConversationRecord {
    id: String,
    title: String,
    messages: Vec<ConversationMessage>,
    created_at: String,
    updated_at: String,
}

#[derive(serde::Serialize)]
struct ProjectFileContent {
    path: String,
    content: String,
    truncated: bool,
}

#[derive(serde::Serialize)]
struct CheckRunOutput {
    command: String,
    code: Option<i32>,
    stdout: String,
    stderr: String,
}

#[derive(serde::Deserialize)]
struct SaveConversationRequest {
    id: Option<String>,
    title: Option<String>,
    messages: Vec<ConversationMessage>,
}

fn now_timestamp() -> String {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_secs().to_string())
        .unwrap_or_else(|_| "0".into())
}

fn keyring_entry() -> Result<keyring::Entry, String> {
    keyring::Entry::new(KEYRING_SERVICE, KEYRING_USER).map_err(|e| e.to_string())
}

fn load_nim_api_key_from_keyring() -> Option<String> {
    if let Ok(cache) = nim_api_key_cache().lock() {
        if let Some(api_key) = cache.clone() {
            return Some(api_key);
        }
    }
    let api_key = keyring_entry()
        .ok()
        .and_then(|entry| entry.get_password().ok());
    if let Some(api_key) = api_key.clone() {
        if let Ok(mut cache) = nim_api_key_cache().lock() {
            *cache = Some(api_key);
        }
    }
    api_key
}

#[tauri::command]
fn save_nim_api_key(api_key: String) -> Result<(), String> {
    let entry = keyring_entry()?;
    if api_key.trim().is_empty() {
        if let Ok(mut cache) = nim_api_key_cache().lock() {
            *cache = None;
        }
        match entry.delete_credential() {
            Ok(()) => Ok(()),
            Err(err) => {
                let message = err.to_string();
                if message.to_ascii_lowercase().contains("not found") {
                    Ok(())
                } else {
                    Err(message)
                }
            }
        }
    } else {
        let trimmed = api_key.trim().to_string();
        entry.set_password(&trimmed).map_err(|e| e.to_string())?;
        if let Ok(mut cache) = nim_api_key_cache().lock() {
            *cache = Some(trimmed);
        }
        Ok(())
    }
}

#[tauri::command]
fn has_nim_api_key(app: AppHandle) -> Result<bool, String> {
    let settings = load_settings(app)?;
    Ok(load_nim_api_key_from_keyring()
        .or_else(|| (!settings.nim_api_key.trim().is_empty()).then(|| settings.nim_api_key))
        .is_some())
}

#[tauri::command]
fn copilot_read_project_files(
    state: tauri::State<ProjectState>,
    paths: Vec<String>,
    max_bytes_per_file: Option<usize>,
) -> Result<Vec<ProjectFileContent>, String> {
    let limit = max_bytes_per_file
        .unwrap_or(64 * 1024)
        .clamp(1024, 512 * 1024);
    paths
        .into_iter()
        .map(|path| {
            let resolved = resolve_path_for_read(&state, path.clone())?;
            if !resolved.is_file() {
                return Err(format!("{path} is not a file"));
            }
            let bytes = fs::read(&resolved).map_err(|e| e.to_string())?;
            let truncated = bytes.len() > limit;
            let slice = if truncated {
                &bytes[..limit]
            } else {
                &bytes[..]
            };
            Ok(ProjectFileContent {
                path,
                content: String::from_utf8_lossy(slice).to_string(),
                truncated,
            })
        })
        .collect()
}

#[tauri::command]
fn copilot_run_checks(
    state: tauri::State<ProjectState>,
    commands: Option<Vec<String>>,
) -> Result<Vec<CheckRunOutput>, String> {
    let root = project_root(&state)?;
    let commands = commands.unwrap_or_else(|| {
        if root.join("src-tauri/Cargo.toml").exists() {
            vec!["cargo check --manifest-path src-tauri/Cargo.toml".into()]
        } else if root.join("Cargo.toml").exists() {
            vec!["cargo check".into()]
        } else if root.join("package.json").exists() {
            vec!["npm run check".into()]
        } else {
            vec!["echo 'No known check command detected'".into()]
        }
    });
    commands
        .into_iter()
        .map(|command| {
            let output = shell_output(&command, &root, None)?;
            Ok(CheckRunOutput {
                command,
                code: output.status.code(),
                stdout: String::from_utf8_lossy(&output.stdout).to_string(),
                stderr: String::from_utf8_lossy(&output.stderr).to_string(),
            })
        })
        .collect()
}

fn conversations_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_local_data_dir().map_err(|e| e.to_string())?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join("copilot-conversations.json"))
}

fn read_conversations(app: &AppHandle) -> Result<Vec<ConversationRecord>, String> {
    let path = conversations_path(app)?;
    if !path.exists() {
        return Ok(Vec::new());
    }
    serde_json::from_str(&fs::read_to_string(path).map_err(|e| e.to_string())?)
        .map_err(|e| e.to_string())
}

fn write_conversations(app: &AppHandle, items: &[ConversationRecord]) -> Result<(), String> {
    fs::write(
        conversations_path(app)?,
        serde_json::to_string_pretty(items).map_err(|e| e.to_string())?,
    )
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn list_copilot_conversations(app: AppHandle) -> Result<Vec<ConversationRecord>, String> {
    read_conversations(&app)
}

#[tauri::command]
fn save_copilot_conversation(
    app: AppHandle,
    request: SaveConversationRequest,
) -> Result<ConversationRecord, String> {
    let mut items = read_conversations(&app)?;
    let now = now_timestamp();
    let id = request
        .id
        .unwrap_or_else(|| uuid::Uuid::new_v4().to_string());
    let title = request.title.unwrap_or_else(|| {
        request
            .messages
            .iter()
            .find(|m| m.role == "user")
            .map(|m| m.content.chars().take(60).collect())
            .unwrap_or_else(|| "Untitled conversation".into())
    });
    let mut record = ConversationRecord {
        id: id.clone(),
        title,
        messages: request.messages,
        created_at: now.clone(),
        updated_at: now,
    };
    if let Some(existing) = items.iter_mut().find(|item| item.id == id) {
        record.created_at = existing.created_at.clone();
        *existing = record.clone();
    } else {
        items.push(record.clone());
    }
    write_conversations(&app, &items)?;
    Ok(record)
}

#[tauri::command]
fn delete_copilot_conversation(app: AppHandle, id: String) -> Result<(), String> {
    let mut items = read_conversations(&app)?;
    items.retain(|item| item.id != id);
    write_conversations(&app, &items)
}

#[derive(serde::Deserialize)]
struct NimChatMessage {
    role: String,
    content: String,
}

#[derive(serde::Deserialize)]
struct NimChatRequest {
    messages: Vec<NimChatMessage>,
    model: Option<String>,
    temperature: Option<f32>,
    max_output_length: Option<u32>,
    thinking_enabled: Option<bool>,
}

#[derive(serde::Serialize)]
struct NimChatResponse {
    content: String,
}

#[derive(serde::Serialize)]
struct NimHealthRow {
    id: String,
    label: String,
    status: String,
    summary: String,
    fix: String,
    log: String,
}

#[derive(serde::Serialize)]
struct NimSettingsHealthReport {
    rows: Vec<NimHealthRow>,
    logs: String,
}

#[derive(serde::Deserialize)]
struct NimModelsResponse {
    data: Vec<NimModelInfo>,
}

#[derive(serde::Deserialize, serde::Serialize)]
struct NimModelInfo {
    id: String,
}

#[derive(serde::Serialize)]
struct ProjectAiContext {
    root: String,
    files: Vec<String>,
    chunks: Vec<ProjectContextChunk>,
    symbols: Vec<ProjectContextSymbol>,
    imports: Vec<ProjectContextImport>,
    truncated: bool,
}

#[derive(Clone, serde::Serialize)]
struct ProjectContextChunk {
    path: String,
    start_line: usize,
    end_line: usize,
    score: usize,
    text: String,
}

#[derive(Clone, serde::Serialize)]
struct ProjectContextSymbol {
    path: String,
    line: usize,
    kind: String,
    name: String,
}

#[derive(Clone, serde::Serialize)]
struct ProjectContextImport {
    path: String,
    line: usize,
    text: String,
}

fn normalize_nim_base_url(base_url: &str) -> String {
    base_url.trim().trim_end_matches('/').to_string()
}

fn collect_project_files(
    root: &Path,
    dir: &Path,
    files: &mut Vec<String>,
    limit: usize,
) -> Result<(), String> {
    if files.len() >= limit {
        return Ok(());
    }
    for entry in fs::read_dir(dir).map_err(|e| e.to_string())? {
        if files.len() >= limit {
            return Ok(());
        }
        let entry = entry.map_err(|e| e.to_string())?;
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();
        if ignored_name(&name) {
            continue;
        }
        if path.is_dir() {
            collect_project_files(root, &path, files, limit)?;
        } else if path.is_file() {
            files.push(
                path.strip_prefix(root)
                    .unwrap_or(&path)
                    .to_string_lossy()
                    .to_string(),
            );
        }
    }
    Ok(())
}

fn is_retrievable_source(path: &Path) -> bool {
    matches!(
        path.extension().and_then(|ext| ext.to_str()),
        Some(
            "rs" | "js"
                | "jsx"
                | "ts"
                | "tsx"
                | "py"
                | "go"
                | "java"
                | "kt"
                | "swift"
                | "c"
                | "cc"
                | "cpp"
                | "h"
                | "hpp"
                | "cs"
                | "php"
                | "rb"
                | "vue"
                | "svelte"
                | "css"
                | "scss"
                | "html"
                | "md"
                | "toml"
                | "json"
                | "yaml"
                | "yml"
        )
    )
}

fn symbol_from_line(trimmed: &str) -> Option<(String, String)> {
    let patterns = [
        ("fn ", "function"),
        ("pub fn ", "function"),
        ("async fn ", "function"),
        ("function ", "function"),
        ("class ", "class"),
        ("struct ", "struct"),
        ("enum ", "enum"),
        ("interface ", "interface"),
        ("type ", "type"),
        ("const ", "constant"),
        ("let ", "binding"),
        ("export function ", "function"),
        ("export default function ", "function"),
    ];
    for (prefix, kind) in patterns {
        if let Some(rest) = trimmed.strip_prefix(prefix) {
            let name = rest
                .split(|c: char| !(c.is_alphanumeric() || c == '_' || c == '$' || c == '-'))
                .next()
                .unwrap_or("")
                .trim()
                .to_string();
            if !name.is_empty() {
                return Some((kind.to_string(), name));
            }
        }
    }
    None
}

fn is_import_line(trimmed: &str) -> bool {
    trimmed.starts_with("use ")
        || trimmed.starts_with("import ")
        || trimmed.starts_with("from ")
        || trimmed.starts_with("#include")
        || trimmed.starts_with("require(")
        || trimmed.starts_with("const ") && trimmed.contains(" require(")
}

fn score_source_path(path: &str) -> usize {
    let lower = path.to_ascii_lowercase();
    let mut score: usize = 1;
    if lower.contains("src/") || lower.starts_with("src") {
        score += 3;
    }
    if lower.contains("app")
        || lower.contains("main")
        || lower.contains("lib")
        || lower.contains("index")
    {
        score += 3;
    }
    if lower.contains("test") || lower.contains("spec") || lower.contains("lock") {
        score = score.saturating_sub(1);
    }
    score
}

const CODE_INDEX_MAX_FILES: usize = 600;
const CODE_INDEX_MAX_FILE_BYTES: u64 = 250_000;
const CODE_INDEX_CHUNK_LINES: usize = 48;
const CODE_INDEX_MAX_CHUNKS_PER_FILE: usize = 8;

fn tokenize_for_index(text: &str) -> HashSet<String> {
    text.split(|c: char| !(c.is_alphanumeric() || c == '_' || c == '-' || c == '.'))
        .filter_map(|term| {
            let term = term.trim().to_ascii_lowercase();
            (term.len() >= 3).then_some(term)
        })
        .take(500)
        .collect()
}

fn index_file(root: &Path, relative: &str) -> Option<IndexedFile> {
    let path = root.join(relative);
    if !is_retrievable_source(&path) {
        return None;
    }
    let metadata = fs::metadata(&path).ok()?;
    if metadata.len() > CODE_INDEX_MAX_FILE_BYTES {
        return None;
    }
    let content = fs::read_to_string(&path).ok()?;
    let mut symbols = Vec::new();
    let mut imports = Vec::new();
    let mut chunks = Vec::new();
    let mut seen_imports = HashSet::new();
    let mut terms = tokenize_for_index(relative);
    let lines: Vec<&str> = content.lines().collect();

    for (idx, line) in lines.iter().enumerate() {
        let line_number = idx + 1;
        let trimmed = line.trim();
        for term in tokenize_for_index(trimmed) {
            terms.insert(term);
        }
        if let Some((kind, name)) = symbol_from_line(trimmed) {
            if symbols.len() < 80 {
                terms.insert(name.to_ascii_lowercase());
                symbols.push(ProjectContextSymbol {
                    path: relative.to_string(),
                    line: line_number,
                    kind,
                    name,
                });
            }
        }
        if is_import_line(trimmed) {
            let key = format!("{}:{}", relative, trimmed);
            if imports.len() < 60 && seen_imports.insert(key) {
                imports.push(ProjectContextImport {
                    path: relative.to_string(),
                    line: line_number,
                    text: trimmed.chars().take(220).collect(),
                });
            }
        }
    }

    let mut start = 0usize;
    while start < lines.len() && chunks.len() < CODE_INDEX_MAX_CHUNKS_PER_FILE {
        let end = (start + CODE_INDEX_CHUNK_LINES).min(lines.len());
        let text = lines[start..end].join("\n");
        if !text.trim().is_empty() {
            chunks.push(ProjectContextChunk {
                path: relative.to_string(),
                start_line: start + 1,
                end_line: end,
                score: score_source_path(relative),
                text: text.chars().take(2200).collect(),
            });
        }
        start += CODE_INDEX_CHUNK_LINES;
    }

    Some(IndexedFile {
        modified: metadata.modified().ok(),
        size: metadata.len(),
        symbols,
        imports,
        chunks,
        terms,
    })
}

fn ensure_code_index(
    index_state: &tauri::State<CodeIndexState>,
    root: &Path,
    files: &[String],
) -> Result<(), String> {
    let mut index = index_state.inner.lock().map_err(|e| e.to_string())?;
    if index.root != root {
        index.root = root.to_path_buf();
        index.files.clear();
        index.file_order.clear();
    }
    for relative in files
        .iter()
        .filter(|p| is_retrievable_source(Path::new(p)))
        .take(CODE_INDEX_MAX_FILES)
    {
        let path = root.join(relative);
        let metadata = match fs::metadata(&path) {
            Ok(m) => m,
            Err(_) => {
                index.files.remove(relative);
                continue;
            }
        };
        let unchanged = index
            .files
            .get(relative)
            .map(|f| f.modified == metadata.modified().ok() && f.size == metadata.len())
            .unwrap_or(false);
        if unchanged {
            continue;
        }
        if let Some(file) = index_file(root, relative) {
            if !index.files.contains_key(relative) {
                index.file_order.push(relative.clone());
            }
            index.files.insert(relative.clone(), file);
        } else {
            index.files.remove(relative);
        }
    }
    while index.file_order.len() > CODE_INDEX_MAX_FILES {
        if let Some(oldest) = index.file_order.first().cloned() {
            index.files.remove(&oldest);
        }
        index.file_order.remove(0);
    }
    let indexed_paths: HashSet<String> = index.files.keys().cloned().collect();
    index.file_order.retain(|path| indexed_paths.contains(path));
    Ok(())
}

fn update_code_index_path(index_state: &CodeIndexState, root: &Path, path: &Path, removed: bool) {
    let Ok(relative) = path.strip_prefix(root) else {
        return;
    };
    let relative = relative.to_string_lossy().to_string();
    if relative.is_empty()
        || ignored_name(
            relative
                .split(std::path::MAIN_SEPARATOR)
                .next()
                .unwrap_or(""),
        )
    {
        return;
    }
    let Ok(mut index) = index_state.inner.lock() else {
        return;
    };
    if index.root != root {
        return;
    }
    if removed || !path.is_file() {
        index.files.remove(&relative);
        index.file_order.retain(|p| p != &relative);
    } else if let Some(file) = index_file(root, &relative) {
        if !index.files.contains_key(&relative) {
            index.file_order.push(relative.clone());
        }
        index.files.insert(relative, file);
    }
}

fn search_code_index(
    index_state: &tauri::State<CodeIndexState>,
    query: Option<&str>,
) -> (
    Vec<ProjectContextChunk>,
    Vec<ProjectContextSymbol>,
    Vec<ProjectContextImport>,
) {
    let terms = query.map(tokenize_for_index).unwrap_or_default();
    let Ok(index) = index_state.inner.lock() else {
        return (Vec::new(), Vec::new(), Vec::new());
    };
    let mut chunks = Vec::new();
    let mut symbols = Vec::new();
    let mut imports = Vec::new();
    for (path, file) in &index.files {
        let term_hits = if terms.is_empty() {
            0
        } else {
            terms
                .iter()
                .filter(|t| {
                    file.terms.contains(*t) || path.to_ascii_lowercase().contains(t.as_str())
                })
                .count()
        };
        let base = score_source_path(path) + term_hits * 20;
        symbols.extend(file.symbols.iter().take(8).cloned());
        imports.extend(file.imports.iter().take(6).cloned());
        for chunk in file.chunks.iter().take(if term_hits > 0 { 3 } else { 1 }) {
            let mut chunk = chunk.clone();
            chunk.score = base;
            chunks.push(chunk);
        }
    }
    chunks.sort_by(|a, b| b.score.cmp(&a.score).then_with(|| a.path.cmp(&b.path)));
    chunks.truncate(24);
    symbols.truncate(300);
    imports.truncate(250);
    (chunks, symbols, imports)
}

fn collect_retrieval_context(
    root: &Path,
    files: &[String],
) -> (
    Vec<ProjectContextChunk>,
    Vec<ProjectContextSymbol>,
    Vec<ProjectContextImport>,
) {
    let mut chunks = Vec::new();
    let mut symbols = Vec::new();
    let mut imports = Vec::new();
    let mut seen_imports = HashSet::new();

    for relative in files.iter().take(400) {
        let path = root.join(relative);
        if !is_retrievable_source(&path) {
            continue;
        }
        let Ok(content) = fs::read_to_string(&path) else {
            continue;
        };
        if content.len() > 250_000 {
            continue;
        }

        let mut first_nonblank = None;
        let mut chunk_lines = Vec::new();
        let mut symbol_hits = 0usize;
        let mut import_hits = 0usize;
        for (idx, line) in content.lines().enumerate() {
            let line_number = idx + 1;
            let trimmed = line.trim();
            if first_nonblank.is_none() && !trimmed.is_empty() {
                first_nonblank = Some(line_number);
            }
            if let Some((kind, name)) = symbol_from_line(trimmed) {
                symbol_hits += 1;
                if symbols.len() < 300 {
                    symbols.push(ProjectContextSymbol {
                        path: relative.clone(),
                        line: line_number,
                        kind,
                        name,
                    });
                }
            }
            if is_import_line(trimmed) {
                import_hits += 1;
                let key = format!("{}:{}", relative, trimmed);
                if imports.len() < 250 && seen_imports.insert(key) {
                    imports.push(ProjectContextImport {
                        path: relative.clone(),
                        line: line_number,
                        text: trimmed.chars().take(220).collect(),
                    });
                }
            }
            if chunk_lines.join("\n").len() < 1400 && !trimmed.is_empty() {
                chunk_lines.push(line);
            }
        }

        if !chunk_lines.is_empty() {
            let start_line = first_nonblank.unwrap_or(1);
            let end_line = start_line + chunk_lines.len().saturating_sub(1);
            chunks.push(ProjectContextChunk {
                path: relative.clone(),
                start_line,
                end_line,
                score: score_source_path(relative) + symbol_hits + import_hits,
                text: chunk_lines.join("\n").chars().take(1600).collect(),
            });
        }
    }

    chunks.sort_by(|a, b| b.score.cmp(&a.score).then_with(|| a.path.cmp(&b.path)));
    chunks.truncate(24);
    symbols.sort_by(|a, b| a.path.cmp(&b.path).then(a.line.cmp(&b.line)));
    imports.sort_by(|a, b| a.path.cmp(&b.path).then(a.line.cmp(&b.line)));
    (chunks, symbols, imports)
}

#[tauri::command]
fn ai_project_context(
    state: tauri::State<ProjectState>,
    index_state: tauri::State<CodeIndexState>,
    max_files: Option<usize>,
    query: Option<String>,
) -> Result<ProjectAiContext, String> {
    let root = project_root(&state)?;
    let limit = max_files.unwrap_or(250).clamp(25, 1000);
    let mut files = Vec::new();
    collect_project_files(&root, &root, &mut files, limit + 1)?;
    files.sort();
    let truncated = files.len() > limit;
    files.truncate(limit);
    ensure_code_index(&index_state, &root, &files)?;
    let (mut chunks, mut symbols, mut imports) = search_code_index(&index_state, query.as_deref());
    if chunks.is_empty() && symbols.is_empty() && imports.is_empty() {
        (chunks, symbols, imports) = collect_retrieval_context(&root, &files);
    }
    Ok(ProjectAiContext {
        root: root.to_string_lossy().to_string(),
        files,
        chunks,
        symbols,
        imports,
        truncated,
    })
}

async fn load_nim_settings(app: &AppHandle) -> Result<AppSettings, String> {
    load_settings(app.clone())
}

#[tauri::command]
async fn nim_health_check(app: AppHandle) -> Result<Vec<NimModelInfo>, String> {
    let settings = load_nim_settings(&app).await?;
    if settings.nim_api_key.trim().is_empty() {
        return Err("NVIDIA NIM API key is not configured. Open Settings > AI Copilot.".into());
    }

    let url = format!("{}/models", normalize_nim_base_url(&settings.nim_base_url));
    let response = nim_http_client()
        .get(url)
        .bearer_auth(settings.nim_api_key.trim())
        .send()
        .await
        .map_err(|e| e.to_string())?;

    if !response.status().is_success() {
        return Err(format!("NIM health check failed: {}", response.status()));
    }

    let models = response
        .json::<NimModelsResponse>()
        .await
        .map_err(|e| e.to_string())?;
    Ok(models.data)
}

fn health_row(
    id: &str,
    label: &str,
    status: &str,
    summary: impl Into<String>,
    fix: impl Into<String>,
    log: impl Into<String>,
) -> NimHealthRow {
    NimHealthRow {
        id: id.into(),
        label: label.into(),
        status: status.into(),
        summary: summary.into(),
        fix: fix.into(),
        log: log.into(),
    }
}

#[tauri::command]
async fn nim_settings_health_check(app: AppHandle) -> Result<NimSettingsHealthReport, String> {
    let settings = load_nim_settings(&app).await?;
    let api_key = settings.nim_api_key.trim().to_string();
    let base_url = normalize_nim_base_url(&settings.nim_base_url);
    let model = settings.nim_model.trim().to_string();
    let mut rows = Vec::new();
    let mut log_lines = Vec::new();

    if api_key.is_empty() {
        let log = "No NVIDIA NIM API key is available in settings or keyring.";
        rows.push(health_row(
            "api-key",
            "API key configured",
            "fail",
            "API key is missing.",
            "Paste an NVIDIA API key in Settings > AI Copilot and save settings.",
            log,
        ));
        log_lines.push(format!("[api-key] FAIL {log}"));
        rows.push(health_row(
            "base-url",
            "Base URL reachable",
            "warn",
            "Skipped because API key is missing.",
            "Configure the API key first, then rerun health check.",
            "Skipped.",
        ));
        rows.push(health_row(
            "model",
            "Selected model works",
            "warn",
            "Skipped because API key is missing.",
            "Configure the API key first, then rerun health check.",
            "Skipped.",
        ));
        rows.push(health_row(
            "streaming",
            "Streaming works",
            "warn",
            "Skipped because API key is missing.",
            "Configure the API key first, then rerun health check.",
            "Skipped.",
        ));
        if settings.nim_thinking_enabled {
            rows.push(health_row(
                "thinking",
                "Thinking support",
                "warn",
                "Skipped because API key is missing.",
                "Configure the API key first, then rerun health check.",
                "Skipped.",
            ));
        }
        return Ok(NimSettingsHealthReport {
            rows,
            logs: log_lines.join("\n"),
        });
    }

    rows.push(health_row(
        "api-key",
        "API key configured",
        "pass",
        "API key is present.",
        "No action needed.",
        format!("API key present, length {} chars.", api_key.len()),
    ));

    let models_url = format!("{base_url}/models");
    match nim_http_client()
        .get(&models_url)
        .bearer_auth(&api_key)
        .send()
        .await
    {
        Ok(response) => {
            let status = response.status();
            let text = response.text().await.unwrap_or_default();
            let log = format!(
                "GET {models_url}\nHTTP {status}\n{}",
                text.chars().take(2000).collect::<String>()
            );
            if status.is_success() {
                let selected_listed = serde_json::from_str::<NimModelsResponse>(&text)
                    .ok()
                    .map(|models| models.data.iter().any(|item| item.id == model))
                    .unwrap_or(false);
                rows.push(health_row(
                    "base-url",
                    "Base URL reachable",
                    "pass",
                    "NIM models endpoint responded successfully.",
                    "No action needed.",
                    log.clone(),
                ));
                if selected_listed {
                    rows.push(health_row(
                        "model-listed",
                        "Selected model listed",
                        "pass",
                        format!("{model} is listed by the endpoint."),
                        "No action needed.",
                        log,
                    ));
                } else {
                    rows.push(health_row("model-listed", "Selected model listed", "warn", format!("{model} was not found in /models."), "Refresh available models and select one marked available for this account.", log));
                }
            } else {
                rows.push(health_row("base-url", "Base URL reachable", "fail", format!("/models returned HTTP {status}."), "Check base URL, API key permissions, account access, firewall, and proxy settings.", log));
            }
        }
        Err(error) => rows.push(health_row(
            "base-url",
            "Base URL reachable",
            "fail",
            "Could not reach the NIM base URL.",
            "Verify internet access, base URL, DNS/TLS certificates, firewall, or proxy settings.",
            format!("GET {models_url}\n{error}"),
        )),
    }

    let chat_url = format!("{base_url}/chat/completions");
    let messages = serde_json::json!([{ "role": "system", "content": "Reply with exactly: ok" }, { "role": "user", "content": "ping" }]);
    let mut body = serde_json::json!({ "model": model, "messages": messages, "temperature": 0, "max_tokens": 4, "stream": false });
    if settings.nim_thinking_enabled {
        body["chat_template_kwargs"] =
            serde_json::json!({ "enable_thinking": true, "thinking": true });
    }
    match nim_http_client()
        .post(&chat_url)
        .bearer_auth(&api_key)
        .json(&body)
        .send()
        .await
    {
        Ok(response) => {
            let status = response.status();
            let text = response.text().await.unwrap_or_default();
            let log = format!(
                "POST {chat_url} stream=false\nHTTP {status}\n{}",
                text.chars().take(2000).collect::<String>()
            );
            if status.is_success() {
                rows.push(health_row(
                    "model",
                    "Selected model works",
                    "pass",
                    "Chat completion ping succeeded.",
                    "No action needed.",
                    log.clone(),
                ));
                if settings.nim_thinking_enabled {
                    let has_reasoning =
                        text.contains("reasoning_content") || text.contains("reasoning");
                    rows.push(health_row("thinking", "Thinking support", if has_reasoning { "pass" } else { "warn" }, if has_reasoning { "Reasoning fields were detected." } else { "Chat worked, but no reasoning field was returned." }, "If you need thinking traces, select a reasoning-capable model or disable Show Thinking / Reasoning.", log));
                }
            } else {
                rows.push(health_row("model", "Selected model works", "fail", format!("Chat ping returned HTTP {status}."), "Select another chat model, refresh model availability, or check account access for this model.", log));
            }
        }
        Err(error) => rows.push(health_row(
            "model",
            "Selected model works",
            "fail",
            "Chat completion ping failed before a response was received.",
            "Check base URL/network, then try a different available chat model.",
            format!("POST {chat_url} stream=false\n{error}"),
        )),
    }

    let stream_body = serde_json::json!({ "model": settings.nim_model, "messages": [{ "role": "user", "content": "Reply with exactly: ok" }], "temperature": 0, "max_tokens": 4, "stream": true });
    match nim_http_client()
        .post(&chat_url)
        .bearer_auth(&api_key)
        .json(&stream_body)
        .send()
        .await
    {
        Ok(response) => {
            let status = response.status();
            if status.is_success() {
                let mut stream = response.bytes_stream();
                let mut sample = String::new();
                if let Some(chunk) = stream.next().await {
                    if let Ok(bytes) = chunk {
                        sample.push_str(&String::from_utf8_lossy(&bytes));
                    }
                }
                rows.push(health_row("streaming", "Streaming works", if sample.contains("data:") { "pass" } else { "warn" }, if sample.contains("data:") { "Streaming SSE data received." } else { "Streaming endpoint responded, but first chunk was not SSE data." }, "If chat is slow or not incremental, disable streaming-dependent features or try another model.", format!("POST {chat_url} stream=true\nHTTP {status}\nFirst chunk:\n{}", sample.chars().take(2000).collect::<String>())));
            } else {
                let text = response.text().await.unwrap_or_default();
                rows.push(health_row(
                    "streaming",
                    "Streaming works",
                    "fail",
                    format!("Streaming returned HTTP {status}."),
                    "Try another model or verify the endpoint supports streaming chat completions.",
                    format!(
                        "POST {chat_url} stream=true\nHTTP {status}\n{}",
                        text.chars().take(2000).collect::<String>()
                    ),
                ));
            }
        }
        Err(error) => rows.push(health_row(
            "streaming",
            "Streaming works",
            "fail",
            "Streaming request failed before a response was received.",
            "Check network/base URL, or try a different model.",
            format!("POST {chat_url} stream=true\n{error}"),
        )),
    }

    for row in &rows {
        log_lines.push(format!(
            "[{}] {} {}\nFix: {}\n{}",
            row.id,
            row.status.to_uppercase(),
            row.summary,
            row.fix,
            row.log
        ));
    }
    Ok(NimSettingsHealthReport {
        rows,
        logs: log_lines.join("\n\n"),
    })
}

#[tauri::command]
async fn nim_chat_completion(
    app: AppHandle,
    request: NimChatRequest,
) -> Result<NimChatResponse, String> {
    let settings = load_nim_settings(&app).await?;
    if settings.nim_api_key.trim().is_empty() {
        return Err("NVIDIA NIM API key is not configured. Open Settings > AI Copilot.".into());
    }

    let url = format!(
        "{}/chat/completions",
        normalize_nim_base_url(&settings.nim_base_url)
    );
    let messages = request
        .messages
        .into_iter()
        .map(|message| serde_json::json!({ "role": message.role, "content": message.content }))
        .collect::<Vec<_>>();
    let thinking_enabled = request
        .thinking_enabled
        .unwrap_or(settings.nim_thinking_enabled);
    let mut body = serde_json::json!({
        "model": request.model.unwrap_or(settings.nim_model),
        "messages": messages,
        "temperature": request.temperature.unwrap_or(settings.nim_temperature),
        "max_tokens": request.max_output_length.unwrap_or(settings.nim_max_output_length),
        "stream": false,
    });
    if thinking_enabled {
        body["chat_template_kwargs"] =
            serde_json::json!({ "enable_thinking": true, "thinking": true });
    }

    let response = nim_http_client()
        .post(url)
        .bearer_auth(settings.nim_api_key.trim())
        .json(&body)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    let status = response.status();
    let raw_body = response.text().await.map_err(|e| e.to_string())?;
    let value = serde_json::from_str::<serde_json::Value>(&raw_body).map_err(|e| {
        format!(
            "NIM chat returned non-JSON response: {e}; body: {}",
            raw_body.chars().take(2000).collect::<String>()
        )
    })?;
    if !status.is_success() {
        return Err(format!("NIM chat failed: {} {}", status, value));
    }
    let content = value
        .get("choices")
        .and_then(|choices| choices.get(0))
        .and_then(|choice| choice.get("message"))
        .and_then(|message| message.get("content"))
        .and_then(|content| content.as_str())
        .unwrap_or("")
        .to_string();
    let reasoning = value
        .get("choices")
        .and_then(|choices| choices.get(0))
        .and_then(|choice| choice.get("message"))
        .and_then(|message| {
            message
                .get("reasoning_content")
                .or_else(|| message.get("reasoning"))
        })
        .and_then(|content| content.as_str())
        .unwrap_or("");
    let content = if reasoning.is_empty() {
        content
    } else {
        format!(
            "<details><summary>Thinking</summary>\n\n{}\n\n</details>\n\n{}",
            reasoning, content
        )
    };
    Ok(NimChatResponse { content })
}

#[tauri::command]
async fn nim_chat_completion_stream(
    app: AppHandle,
    request_id: String,
    request: NimChatRequest,
) -> Result<(), String> {
    let settings = load_nim_settings(&app).await?;
    if settings.nim_api_key.trim().is_empty() {
        return Err("NVIDIA NIM API key is not configured. Open Settings > AI Copilot.".into());
    }
    let url = format!(
        "{}/chat/completions",
        normalize_nim_base_url(&settings.nim_base_url)
    );
    let messages = request
        .messages
        .into_iter()
        .map(|message| serde_json::json!({ "role": message.role, "content": message.content }))
        .collect::<Vec<_>>();
    let thinking_enabled = request
        .thinking_enabled
        .unwrap_or(settings.nim_thinking_enabled);
    let mut body = serde_json::json!({
        "model": request.model.unwrap_or(settings.nim_model),
        "messages": messages,
        "temperature": request.temperature.unwrap_or(settings.nim_temperature),
        "max_tokens": request.max_output_length.unwrap_or(settings.nim_max_output_length),
        "stream": true,
    });
    if thinking_enabled {
        body["chat_template_kwargs"] =
            serde_json::json!({ "enable_thinking": true, "thinking": true });
    }
    let response = nim_http_client()
        .post(url)
        .bearer_auth(settings.nim_api_key.trim())
        .json(&body)
        .send()
        .await
        .map_err(|e| e.to_string())?;
    let status = response.status();
    if !status.is_success() {
        let text = response.text().await.unwrap_or_default();
        return Err(format!("NIM chat stream failed: {status} {text}"));
    }
    let mut stream = response.bytes_stream();
    let mut pending = String::new();
    while let Some(chunk) = stream.next().await {
        let chunk = chunk.map_err(|e| e.to_string())?;
        pending.push_str(&String::from_utf8_lossy(&chunk));
        while let Some(idx) = pending.find('\n') {
            let line = pending[..idx].trim().to_string();
            pending = pending[idx + 1..].to_string();
            if !line.starts_with("data:") {
                continue;
            }
            let data = line.trim_start_matches("data:").trim();
            if data == "[DONE]" {
                let _ = app.emit(
                    "nim-chat-complete",
                    serde_json::json!({ "request_id": request_id }),
                );
                return Ok(());
            }
            let Ok(value) = serde_json::from_str::<serde_json::Value>(data) else {
                continue;
            };
            let delta = value
                .get("choices")
                .and_then(|choices| choices.get(0))
                .and_then(|choice| choice.get("delta"))
                .and_then(|delta| delta.get("content"))
                .and_then(|content| content.as_str())
                .unwrap_or("");
            if !delta.is_empty() {
                let _ = app.emit(
                    "nim-chat-delta",
                    serde_json::json!({ "request_id": request_id, "delta": delta }),
                );
            }
            let reasoning_delta = value
                .get("choices")
                .and_then(|choices| choices.get(0))
                .and_then(|choice| choice.get("delta"))
                .and_then(|delta| {
                    delta
                        .get("reasoning_content")
                        .or_else(|| delta.get("reasoning"))
                })
                .and_then(|content| content.as_str())
                .unwrap_or("");
            if !reasoning_delta.is_empty() {
                let _ = app.emit(
                    "nim-chat-reasoning-delta",
                    serde_json::json!({ "request_id": request_id, "delta": reasoning_delta }),
                );
            }
        }
    }
    let _ = app.emit(
        "nim-chat-complete",
        serde_json::json!({ "request_id": request_id }),
    );
    Ok(())
}

#[tauri::command]
fn open_file(state: tauri::State<ProjectState>, path: String) -> Result<String, String> {
    fs::read_to_string(resolve_path_for_read(&state, path)?).map_err(|err| err.to_string())
}

#[tauri::command]
fn save_file(
    state: tauri::State<ProjectState>,
    path: String,
    content: String,
) -> Result<(), String> {
    fs::write(resolve_path_for_write(&state, path)?, content).map_err(|err| err.to_string())
}

#[tauri::command]
fn rename_file(
    state: tauri::State<ProjectState>,
    old_path: String,
    new_path: String,
) -> Result<(), String> {
    fs::rename(
        resolve_path_for_read(&state, old_path)?,
        resolve_path_for_write(&state, new_path)?,
    )
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn delete_file(state: tauri::State<ProjectState>, path: String) -> Result<(), String> {
    if path == "." || path.is_empty() {
        return Err("Refusing to delete the project root.".into());
    }
    let resolved = resolve_path_for_read(&state, path)?;
    let metadata = fs::metadata(&resolved).map_err(|e| e.to_string())?;
    if metadata.is_dir() {
        fs::remove_dir_all(resolved).map_err(|e| e.to_string())
    } else {
        fs::remove_file(resolved).map_err(|e| e.to_string())
    }
}

#[tauri::command]
fn create_file(state: tauri::State<ProjectState>, path: String) -> Result<(), String> {
    fs::File::create(resolve_path_for_write(&state, path)?)
        .map(|_| ())
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn create_dir(state: tauri::State<ProjectState>, path: String) -> Result<(), String> {
    let resolved = resolve_path_for_write(&state, path)?;
    fs::create_dir_all(resolved).map_err(|e| e.to_string())
}

#[tauri::command]
fn set_project_root(state: tauri::State<ProjectState>, path: String) -> Result<(), String> {
    let canonical = canonical_existing(Path::new(&path))?;
    if !canonical.is_dir() {
        return Err("Project root must be a directory.".into());
    }
    *state.root.lock().map_err(|e| e.to_string())? = canonical;
    Ok(())
}

#[tauri::command]
async fn open_file_picker(app_handle: tauri::AppHandle) -> Result<String, String> {
    match app_handle
        .dialog()
        .file()
        .set_title("Select Project Root")
        .blocking_pick_folder()
    {
        Some(path) => Ok(path.to_string()),
        None => Err("Cancelled".into()),
    }
}

#[derive(serde::Serialize)]
struct FileEntry {
    name: String,
    path: String,
    #[serde(rename = "type")]
    entry_type: String,
    children: Option<Vec<FileEntry>>,
}

#[tauri::command]
fn read_dir(state: tauri::State<ProjectState>, path: String) -> Result<Vec<FileEntry>, String> {
    let root = project_root(&state)?;
    let resolved = resolve_path_for_read(&state, path)?;
    read_dir_recursive(&root, &resolved)
}

#[tauri::command]
fn read_dir_lazy(
    state: tauri::State<ProjectState>,
    path: String,
) -> Result<Vec<FileEntry>, String> {
    let root = project_root(&state)?;
    let resolved = resolve_path_for_read(&state, path)?;
    let mut entries = Vec::new();
    for entry in fs::read_dir(&resolved).map_err(|e| e.to_string())? {
        let entry = entry.map_err(|e| e.to_string())?;
        let path_buf = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();
        if ignored_name(&name) {
            continue;
        }
        let rel_path = path_buf
            .strip_prefix(&root)
            .unwrap_or(&path_buf)
            .to_string_lossy()
            .to_string();
        entries.push(FileEntry {
            name,
            path: if rel_path.is_empty() {
                ".".into()
            } else {
                rel_path
            },
            entry_type: if path_buf.is_dir() {
                "directory"
            } else {
                "file"
            }
            .into(),
            children: None,
        });
    }
    entries.sort_by(|a, b| {
        if a.entry_type != b.entry_type {
            a.entry_type.cmp(&b.entry_type)
        } else {
            a.name.to_lowercase().cmp(&b.name.to_lowercase())
        }
    });
    Ok(entries)
}

#[tauri::command]
fn start_file_watcher(
    app: AppHandle,
    state: tauri::State<ProjectState>,
    watcher_state: tauri::State<WatcherState>,
    index_state: tauri::State<CodeIndexState>,
) -> Result<(), String> {
    let root = project_root(&state)?;
    let emit_root = root.clone();
    let index_root = root.clone();
    let index_inner = index_state.inner.clone();
    let mut watcher = RecommendedWatcher::new(
        move |res: notify::Result<notify::Event>| {
            if let Ok(event) = res {
                let kind = match event.kind {
                    EventKind::Create(_) => "created",
                    EventKind::Modify(_) => "changed",
                    EventKind::Remove(_) => "deleted",
                    _ => "changed",
                };
                for path in event.paths {
                    let removed = matches!(event.kind, EventKind::Remove(_));
                    update_code_index_path(
                        &CodeIndexState {
                            inner: index_inner.clone(),
                        },
                        &index_root,
                        &path,
                        removed,
                    );
                    let rel = path
                        .strip_prefix(&emit_root)
                        .unwrap_or(&path)
                        .to_string_lossy()
                        .to_string();
                    let _ = app.emit(
                        "workspace-changed",
                        serde_json::json!({ "path": rel, "kind": kind }),
                    );
                }
            }
        },
        Config::default(),
    )
    .map_err(|e| e.to_string())?;
    watcher
        .watch(&root, RecursiveMode::Recursive)
        .map_err(|e| e.to_string())?;
    *watcher_state.watcher.lock().map_err(|e| e.to_string())? = Some(watcher);
    Ok(())
}

#[tauri::command]
fn stop_file_watcher(watcher_state: tauri::State<WatcherState>) -> Result<(), String> {
    *watcher_state.watcher.lock().map_err(|e| e.to_string())? = None;
    Ok(())
}

fn read_dir_recursive(root: &Path, path: &Path) -> Result<Vec<FileEntry>, String> {
    let mut entries = Vec::new();
    for entry in fs::read_dir(path).map_err(|e| e.to_string())? {
        let entry = entry.map_err(|e| e.to_string())?;
        let path_buf = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();
        if name == ".git" || name == "node_modules" || name == "target" || name == "dist" {
            continue;
        }

        let is_dir = path_buf.is_dir();
        let entry_type = if is_dir { "directory" } else { "file" }.to_string();
        let children = if is_dir {
            Some(read_dir_recursive(root, &path_buf)?)
        } else {
            None
        };
        let rel_path = path_buf
            .strip_prefix(root)
            .unwrap_or(&path_buf)
            .to_string_lossy()
            .to_string();

        entries.push(FileEntry {
            name,
            path: if rel_path.is_empty() {
                ".".into()
            } else {
                rel_path
            },
            entry_type,
            children,
        });
    }

    entries.sort_by(|a, b| {
        if a.entry_type != b.entry_type {
            a.entry_type.cmp(&b.entry_type)
        } else {
            a.name.to_lowercase().cmp(&b.name.to_lowercase())
        }
    });
    Ok(entries)
}

#[derive(serde::Serialize)]
struct SearchMatch {
    path: String,
    line: usize,
    column: usize,
    preview: String,
}

#[derive(serde::Deserialize, Default)]
#[serde(rename_all = "camelCase")]
struct SearchOptions {
    case_sensitive: Option<bool>,
    whole_word: Option<bool>,
    regex: Option<bool>,
    include: Option<String>,
    exclude: Option<String>,
}

#[derive(serde::Deserialize)]
struct ReplacePreviewOptions {
    query: String,
    replacement: String,
    #[serde(flatten)]
    search: SearchOptions,
}

#[derive(serde::Serialize)]
struct ReplacePreviewMatch {
    path: String,
    line: usize,
    column: usize,
    before: String,
    after: String,
}

#[derive(serde::Serialize)]
struct GitFileStatus {
    path: String,
    status: String,
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct GitDiffHunk {
    file: String,
    old_start: i64,
    old_lines: i64,
    new_start: i64,
    new_lines: i64,
    header: String,
    patch: String,
}

#[derive(serde::Serialize)]
struct TaskOutput {
    code: Option<i32>,
    stdout: String,
    stderr: String,
}

#[derive(serde::Serialize)]
struct GitDiffContent {
    original: String,
    modified: String,
}

#[derive(serde::Serialize, serde::Deserialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
struct DebugBreakpoint {
    file: String,
    line: u32,
    column: Option<u32>,
    condition: Option<String>,
    log_message: Option<String>,
    enabled: Option<bool>,
}

#[derive(serde::Serialize, serde::Deserialize, Clone, Default)]
#[serde(rename_all = "camelCase")]
struct DebugSessionRecord {
    session_id: String,
    adapter: String,
    cwd: String,
    launch: Option<serde_json::Value>,
    status: String,
    started_at: String,
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct ReleaseMetadata {
    package: PackagingMetadata,
    changelog: String,
    updater_configured: bool,
    crash_helpers: Vec<String>,
}

#[derive(serde::Serialize, serde::Deserialize, Default)]
struct WorkspaceSession {
    open_files: Vec<String>,
    active_file: Option<String>,
    recent_projects: Vec<String>,
}

#[tauri::command]
fn current_project_root(state: tauri::State<ProjectState>) -> Result<String, String> {
    Ok(project_root(&state)?.to_string_lossy().to_string())
}

fn ignored_name(name: &str) -> bool {
    matches!(name, ".git" | "node_modules" | "target" | "dist")
}

#[cfg(debug_assertions)]
fn log_level_filter() -> log::LevelFilter {
    log::LevelFilter::Debug
}

#[cfg(not(debug_assertions))]
fn log_level_filter() -> log::LevelFilter {
    log::LevelFilter::Info
}

fn wildcard_match(pattern: &str, text: &str) -> bool {
    let pattern = pattern.replace('\\', "/");
    let text = text.replace('\\', "/");
    let (mut p, mut t, mut star, mut mark) = (0usize, 0usize, None, 0usize);
    let pchars: Vec<char> = pattern.chars().collect();
    let tchars: Vec<char> = text.chars().collect();
    while t < tchars.len() {
        if p < pchars.len() && (pchars[p] == '?' || pchars[p] == tchars[t]) {
            p += 1;
            t += 1;
        } else if p < pchars.len() && pchars[p] == '*' {
            star = Some(p);
            p += 1;
            mark = t;
        } else if let Some(s) = star {
            p = s + 1;
            mark += 1;
            t = mark;
        } else {
            return false;
        }
    }
    while p < pchars.len() && pchars[p] == '*' {
        p += 1;
    }
    p == pchars.len()
}

fn glob_list_matches(patterns: &Option<String>, rel_path: &str) -> bool {
    patterns
        .as_deref()
        .unwrap_or("")
        .split(',')
        .map(str::trim)
        .filter(|p| !p.is_empty())
        .any(|p| {
            wildcard_match(p, rel_path)
                || wildcard_match(
                    p,
                    Path::new(rel_path)
                        .file_name()
                        .and_then(|n| n.to_str())
                        .unwrap_or(rel_path),
                )
        })
}

fn should_search_path(rel_path: &str, options: &SearchOptions) -> bool {
    if options
        .include
        .as_deref()
        .is_some_and(|s| !s.trim().is_empty())
        && !glob_list_matches(&options.include, rel_path)
    {
        return false;
    }
    !glob_list_matches(&options.exclude, rel_path)
}

fn build_search_regex(query: &str, options: &SearchOptions) -> Result<Regex, String> {
    let mut pattern = if options.regex.unwrap_or(false) {
        query.to_string()
    } else {
        regex::escape(query)
    };
    if options.whole_word.unwrap_or(false) {
        pattern = format!(r"\b(?:{})\b", pattern);
    }
    RegexBuilder::new(&pattern)
        .case_insensitive(!options.case_sensitive.unwrap_or(false))
        .build()
        .map_err(|e| e.to_string())
}

fn search_file(
    root: &Path,
    file: &Path,
    matcher: &Regex,
    options: &SearchOptions,
    matches: &mut Vec<SearchMatch>,
) {
    if matches.len() >= 500 {
        return;
    }
    let rel_path = file
        .strip_prefix(root)
        .unwrap_or(file)
        .to_string_lossy()
        .to_string();
    if !should_search_path(&rel_path, options) {
        return;
    }
    let Ok(content) = fs::read_to_string(file) else {
        return;
    };
    for (idx, line) in content.lines().enumerate() {
        if let Some(found) = matcher.find(line) {
            matches.push(SearchMatch {
                path: rel_path.clone(),
                line: idx + 1,
                column: found.start() + 1,
                preview: line.trim().chars().take(240).collect(),
            });
            if matches.len() >= 500 {
                return;
            }
        }
    }
}

fn search_dir(
    root: &Path,
    dir: &Path,
    matcher: &Regex,
    options: &SearchOptions,
    matches: &mut Vec<SearchMatch>,
) -> Result<(), String> {
    if matches.len() >= 500 {
        return Ok(());
    }
    for entry in fs::read_dir(dir).map_err(|e| e.to_string())? {
        let entry = entry.map_err(|e| e.to_string())?;
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();
        if ignored_name(&name) {
            continue;
        }
        if path.is_dir() {
            search_dir(root, &path, matcher, options, matches)?;
        } else if path.is_file() {
            search_file(root, &path, matcher, options, matches);
        }
    }
    Ok(())
}

#[tauri::command]
fn search_project(
    state: tauri::State<ProjectState>,
    query: String,
    options: Option<SearchOptions>,
) -> Result<Vec<SearchMatch>, String> {
    if query.trim().len() < 2 {
        return Ok(Vec::new());
    }
    let options = options.unwrap_or_default();
    let matcher = build_search_regex(query.trim(), &options)?;
    let root = project_root(&state)?;
    let mut matches = Vec::new();
    search_dir(&root, &root, &matcher, &options, &mut matches)?;
    Ok(matches)
}

fn replace_preview_file(
    root: &Path,
    file: &Path,
    matcher: &Regex,
    replacement: &str,
    options: &SearchOptions,
    previews: &mut Vec<ReplacePreviewMatch>,
) {
    if previews.len() >= 500 {
        return;
    }
    let rel_path = file
        .strip_prefix(root)
        .unwrap_or(file)
        .to_string_lossy()
        .to_string();
    if !should_search_path(&rel_path, options) {
        return;
    }
    let Ok(content) = fs::read_to_string(file) else {
        return;
    };
    for (idx, line) in content.lines().enumerate() {
        if let Some(found) = matcher.find(line) {
            let after = matcher.replace_all(line, replacement).to_string();
            previews.push(ReplacePreviewMatch {
                path: rel_path.clone(),
                line: idx + 1,
                column: found.start() + 1,
                before: line.trim().chars().take(240).collect(),
                after: after.trim().chars().take(240).collect(),
            });
            if previews.len() >= 500 {
                return;
            }
        }
    }
}

fn replace_preview_dir(
    root: &Path,
    dir: &Path,
    matcher: &Regex,
    replacement: &str,
    options: &SearchOptions,
    previews: &mut Vec<ReplacePreviewMatch>,
) -> Result<(), String> {
    if previews.len() >= 500 {
        return Ok(());
    }
    for entry in fs::read_dir(dir).map_err(|e| e.to_string())? {
        let entry = entry.map_err(|e| e.to_string())?;
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();
        if ignored_name(&name) {
            continue;
        }
        if path.is_dir() {
            replace_preview_dir(root, &path, matcher, replacement, options, previews)?;
        } else if path.is_file() {
            replace_preview_file(root, &path, matcher, replacement, options, previews);
        }
    }
    Ok(())
}

#[tauri::command]
fn preview_project_replace(
    state: tauri::State<ProjectState>,
    options: ReplacePreviewOptions,
) -> Result<Vec<ReplacePreviewMatch>, String> {
    if options.query.trim().len() < 2 {
        return Ok(Vec::new());
    }
    let matcher = build_search_regex(options.query.trim(), &options.search)?;
    let root = project_root(&state)?;
    let mut previews = Vec::new();
    replace_preview_dir(
        &root,
        &root,
        &matcher,
        &options.replacement,
        &options.search,
        &mut previews,
    )?;
    Ok(previews)
}

#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct ReplaceApplyResult {
    files_changed: usize,
    replacements: usize,
    preview: Vec<ReplacePreviewMatch>,
}

fn apply_replace_dir(
    root: &Path,
    dir: &Path,
    matcher: &Regex,
    replacement: &str,
    options: &SearchOptions,
    files_changed: &mut usize,
    replacements: &mut usize,
) -> Result<(), String> {
    for entry in fs::read_dir(dir).map_err(|e| e.to_string())? {
        let entry = entry.map_err(|e| e.to_string())?;
        let path = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();
        if ignored_name(&name) {
            continue;
        }
        if path.is_dir() {
            apply_replace_dir(
                root,
                &path,
                matcher,
                replacement,
                options,
                files_changed,
                replacements,
            )?;
        } else if path.is_file() {
            let rel = path
                .strip_prefix(root)
                .unwrap_or(&path)
                .to_string_lossy()
                .to_string();
            if !should_search_path(&rel, options) {
                continue;
            }
            let Ok(content) = fs::read_to_string(&path) else {
                continue;
            };
            let count = matcher.find_iter(&content).count();
            if count > 0 {
                fs::write(&path, matcher.replace_all(&content, replacement).as_bytes())
                    .map_err(|e| e.to_string())?;
                *files_changed += 1;
                *replacements += count;
            }
        }
    }
    Ok(())
}

#[tauri::command]
fn apply_project_replace(
    state: tauri::State<ProjectState>,
    options: ReplacePreviewOptions,
) -> Result<ReplaceApplyResult, String> {
    if options.query.trim().len() < 2 {
        return Err("Replace query must be at least 2 characters".into());
    }
    let root = project_root(&state)?;
    let matcher = build_search_regex(options.query.trim(), &options.search)?;
    let mut preview = Vec::new();
    replace_preview_dir(
        &root,
        &root,
        &matcher,
        &options.replacement,
        &options.search,
        &mut preview,
    )?;
    let mut files_changed = 0;
    let mut replacements = 0;
    apply_replace_dir(
        &root,
        &root,
        &matcher,
        &options.replacement,
        &options.search,
        &mut files_changed,
        &mut replacements,
    )?;
    Ok(ReplaceApplyResult {
        files_changed,
        replacements,
        preview,
    })
}

#[tauri::command]
fn git_status(state: tauri::State<ProjectState>) -> Result<Vec<GitFileStatus>, String> {
    let root = project_root(&state)?;
    let output = Command::new("git")
        .args(["status", "--porcelain"])
        .current_dir(root)
        .output()
        .map_err(|e| e.to_string())?;
    if !output.status.success() {
        return Ok(Vec::new());
    }
    let stdout = String::from_utf8_lossy(&output.stdout);
    Ok(stdout
        .lines()
        .filter_map(|line| {
            if line.len() < 4 {
                return None;
            }
            Some(GitFileStatus {
                status: line[..2].to_string(),
                path: line[3..].to_string(),
            })
        })
        .collect())
}

#[tauri::command]
fn git_diff(state: tauri::State<ProjectState>, path: Option<String>) -> Result<String, String> {
    let root = project_root(&state)?;
    let mut cmd = Command::new("git");
    cmd.arg("diff").arg("--").current_dir(root);
    if let Some(path) = path {
        cmd.arg(path);
    }
    let output = cmd.output().map_err(|e| e.to_string())?;
    Ok(String::from_utf8_lossy(&output.stdout).to_string())
}

#[tauri::command]
fn git_diff_content(
    state: tauri::State<ProjectState>,
    path: String,
) -> Result<GitDiffContent, String> {
    ensure_safe_relative_path(&path)?;
    let root = project_root(&state)?;
    let original_output = Command::new("git")
        .args(["show", &format!("HEAD:{path}")])
        .current_dir(&root)
        .output()
        .map_err(|e| e.to_string())?;
    let original = if original_output.status.success() {
        String::from_utf8_lossy(&original_output.stdout).to_string()
    } else {
        String::new()
    };
    let modified = fs::read_to_string(root.join(path)).unwrap_or_default();
    Ok(GitDiffContent { original, modified })
}

fn run_git(root: PathBuf, args: &[&str]) -> Result<String, String> {
    let output = Command::new("git")
        .args(args)
        .current_dir(root)
        .output()
        .map_err(|e| e.to_string())?;
    if output.status.success() {
        Ok(String::from_utf8_lossy(&output.stdout).to_string())
    } else {
        Err(String::from_utf8_lossy(&output.stderr).to_string())
    }
}

fn ensure_clean_git_index_for_branch(root: &Path) -> Result<(), String> {
    let status = run_git(root.to_path_buf(), &["status", "--porcelain"])?;
    if status.lines().any(|line| !line.trim().is_empty()) {
        Err("Working tree has uncommitted changes. Commit, stash, or discard before branch operations.".into())
    } else {
        Ok(())
    }
}

fn parse_unified_hunks(diff: &str) -> Vec<GitDiffHunk> {
    let hunk_re = Regex::new(r"^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(.*)$").unwrap();
    let mut hunks = Vec::new();
    let mut file = String::new();
    let mut current: Option<GitDiffHunk> = None;
    for line in diff.lines() {
        if let Some(rest) = line.strip_prefix("+++ b/") {
            file = rest.to_string();
        }
        if hunk_re.is_match(line) {
            if let Some(h) = current.take() {
                hunks.push(h);
            }
            let caps = hunk_re.captures(line).unwrap();
            current = Some(GitDiffHunk {
                file: file.clone(),
                old_start: caps[1].parse().unwrap_or(0),
                old_lines: caps
                    .get(2)
                    .map(|m| m.as_str().parse().unwrap_or(1))
                    .unwrap_or(1),
                new_start: caps[3].parse().unwrap_or(0),
                new_lines: caps
                    .get(4)
                    .map(|m| m.as_str().parse().unwrap_or(1))
                    .unwrap_or(1),
                header: line.to_string(),
                patch: format!("{line}\n"),
            });
        } else if let Some(h) = current.as_mut() {
            h.patch.push_str(line);
            h.patch.push('\n');
        }
    }
    if let Some(h) = current {
        hunks.push(h);
    }
    hunks
}

fn run_git_apply(root: &Path, patch: &str, cached: bool, reverse: bool) -> Result<String, String> {
    let mut cmd = Command::new("git");
    cmd.arg("apply");
    if cached {
        cmd.arg("--cached");
    }
    if reverse {
        cmd.arg("--reverse");
    }
    let mut child = cmd
        .current_dir(root)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| e.to_string())?;
    child
        .stdin
        .take()
        .ok_or("failed to open git apply stdin")?
        .write_all(patch.as_bytes())
        .map_err(|e| e.to_string())?;
    let output = child.wait_with_output().map_err(|e| e.to_string())?;
    if output.status.success() {
        Ok(String::from_utf8_lossy(&output.stdout).to_string())
    } else {
        Err(String::from_utf8_lossy(&output.stderr).to_string())
    }
}

#[tauri::command]
fn git_diff_hunks(
    state: tauri::State<ProjectState>,
    path: Option<String>,
    staged: Option<bool>,
) -> Result<Vec<GitDiffHunk>, String> {
    if let Some(path) = &path {
        ensure_safe_relative_path(path)?;
    }
    let root = project_root(&state)?;
    let mut cmd = Command::new("git");
    cmd.arg("diff").arg("--no-ext-diff");
    if staged.unwrap_or(false) {
        cmd.arg("--cached");
    }
    cmd.arg("--");
    if let Some(path) = path {
        cmd.arg(path);
    }
    let output = cmd.current_dir(root).output().map_err(|e| e.to_string())?;
    if !output.status.success() {
        return Err(String::from_utf8_lossy(&output.stderr).to_string());
    }
    Ok(parse_unified_hunks(&String::from_utf8_lossy(
        &output.stdout,
    )))
}

#[tauri::command]
fn git_stage_hunk(state: tauri::State<ProjectState>, patch: String) -> Result<String, String> {
    run_git_apply(&project_root(&state)?, &patch, true, false)
}

#[tauri::command]
fn git_unstage_hunk(state: tauri::State<ProjectState>, patch: String) -> Result<String, String> {
    run_git_apply(&project_root(&state)?, &patch, true, true)
}

#[tauri::command]
fn git_stage(state: tauri::State<ProjectState>, paths: Vec<String>) -> Result<String, String> {
    for path in &paths {
        ensure_safe_relative_path(path)?;
    }
    let mut args = vec!["add", "--"];
    args.extend(paths.iter().map(String::as_str));
    run_git(project_root(&state)?, &args)
}

#[tauri::command]
fn git_unstage(state: tauri::State<ProjectState>, paths: Vec<String>) -> Result<String, String> {
    for path in &paths {
        ensure_safe_relative_path(path)?;
    }
    let mut args = vec!["restore", "--staged", "--"];
    args.extend(paths.iter().map(String::as_str));
    run_git(project_root(&state)?, &args)
}

#[tauri::command]
fn git_commit(state: tauri::State<ProjectState>, message: String) -> Result<String, String> {
    if message.trim().is_empty() {
        return Err("Commit message is required".into());
    }
    let root = project_root(&state)?;
    let staged = run_git(root.clone(), &["diff", "--cached", "--name-only"])?;
    if staged.trim().is_empty() {
        return Err("No staged changes to commit".into());
    }
    run_git(root, &["commit", "-m", message.trim()])
}

#[tauri::command]
fn git_branches(state: tauri::State<ProjectState>) -> Result<Vec<String>, String> {
    Ok(run_git(
        project_root(&state)?,
        &["branch", "--format", "%(refname:short)"],
    )?
    .lines()
    .map(str::to_string)
    .collect())
}

#[tauri::command]
fn git_switch_branch(state: tauri::State<ProjectState>, branch: String) -> Result<String, String> {
    if branch.trim().is_empty() {
        return Err("Branch name is required".into());
    }
    let root = project_root(&state)?;
    ensure_clean_git_index_for_branch(&root)?;
    run_git(root, &["switch", branch.trim()])
}

#[tauri::command]
fn git_pull(state: tauri::State<ProjectState>) -> Result<String, String> {
    run_git(project_root(&state)?, &["pull", "--ff-only"])
}

#[tauri::command]
fn git_push(state: tauri::State<ProjectState>) -> Result<String, String> {
    run_git(project_root(&state)?, &["push"])
}

#[tauri::command]
fn git_blame(state: tauri::State<ProjectState>, path: String) -> Result<String, String> {
    ensure_safe_relative_path(&path)?;
    run_git(project_root(&state)?, &["blame", "--", &path])
}

#[tauri::command]
fn git_file_history(state: tauri::State<ProjectState>, path: String) -> Result<String, String> {
    ensure_safe_relative_path(&path)?;
    run_git(
        project_root(&state)?,
        &[
            "log",
            "--follow",
            "--date=iso",
            "--pretty=format:%h%x09%an%x09%ad%x09%s",
            "--",
            &path,
        ],
    )
}

#[tauri::command]
fn git_conflicts(state: tauri::State<ProjectState>) -> Result<Vec<String>, String> {
    Ok(run_git(
        project_root(&state)?,
        &["diff", "--name-only", "--diff-filter=U"],
    )?
    .lines()
    .map(str::to_string)
    .collect())
}

#[tauri::command]
fn git_create_branch(
    state: tauri::State<ProjectState>,
    branch: String,
    checkout: Option<bool>,
) -> Result<String, String> {
    let branch = branch.trim();
    if branch.is_empty() || branch.contains("..") || branch.starts_with('-') {
        return Err("Invalid branch name".into());
    }
    let root = project_root(&state)?;
    if checkout.unwrap_or(true) {
        ensure_clean_git_index_for_branch(&root)?;
        run_git(root, &["switch", "-c", branch])
    } else {
        run_git(root, &["branch", branch])
    }
}

fn hime_config_path(root: &Path) -> PathBuf {
    root.join(".hime").join("config.json")
}

#[tauri::command]
fn load_hime_config(state: tauri::State<ProjectState>) -> Result<HimeWorkspaceConfig, String> {
    let path = hime_config_path(&project_root(&state)?);
    if !path.exists() {
        return Ok(HimeWorkspaceConfig::default());
    }
    serde_json::from_str(&fs::read_to_string(path).map_err(|e| e.to_string())?)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn save_hime_config(
    state: tauri::State<ProjectState>,
    config: HimeWorkspaceConfig,
) -> Result<(), String> {
    let root = project_root(&state)?;
    let dir = root.join(".hime");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    fs::write(
        dir.join("config.json"),
        serde_json::to_string_pretty(&config).map_err(|e| e.to_string())?,
    )
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn workspace_roots(state: tauri::State<ProjectState>) -> Result<Vec<String>, String> {
    let config = load_hime_config(state.clone())?;
    if config.roots.is_empty() {
        Ok(vec![project_root(&state)?.to_string_lossy().to_string()])
    } else {
        Ok(config.roots)
    }
}

#[tauri::command]
fn save_workspace_roots(
    state: tauri::State<ProjectState>,
    roots: Vec<String>,
) -> Result<(), String> {
    let mut config = load_hime_config(state.clone())?;
    config.roots = roots;
    save_hime_config(state, config)
}

#[tauri::command]
fn workspace_tasks(state: tauri::State<ProjectState>) -> Result<Vec<HimeTaskDefinition>, String> {
    Ok(load_hime_config(state)?.tasks)
}

#[tauri::command]
fn save_workspace_tasks(
    state: tauri::State<ProjectState>,
    tasks: Vec<HimeTaskDefinition>,
) -> Result<(), String> {
    let mut config = load_hime_config(state.clone())?;
    config.tasks = tasks;
    save_hime_config(state, config)
}

#[tauri::command]
fn workspace_env(state: tauri::State<ProjectState>) -> Result<HashMap<String, String>, String> {
    Ok(load_hime_config(state)?.env)
}

#[tauri::command]
fn save_workspace_env(
    state: tauri::State<ProjectState>,
    env: HashMap<String, String>,
) -> Result<(), String> {
    let mut config = load_hime_config(state.clone())?;
    config.env = env;
    save_hime_config(state, config)
}

#[tauri::command]
fn set_workspace_trust(state: tauri::State<ProjectState>, trusted: bool) -> Result<(), String> {
    let mut config = load_hime_config(state.clone())?;
    config.trusted = Some(trusted);
    save_hime_config(state, config)
}

#[tauri::command]
fn workspace_trust_state(state: tauri::State<ProjectState>) -> Result<bool, String> {
    Ok(load_hime_config(state)?.trusted.unwrap_or(false))
}

fn audit_log_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_local_data_dir().map_err(|e| e.to_string())?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join("audit.log"))
}

#[tauri::command]
fn append_audit_log(app: AppHandle, action: String, detail: String) -> Result<(), String> {
    let line = format!(
        "{}\t{}\t{}\n",
        now_timestamp(),
        action,
        redact_secrets(detail)
    );
    fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(audit_log_path(&app)?)
        .and_then(|mut f| f.write_all(line.as_bytes()))
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn read_audit_log(app: AppHandle) -> Result<String, String> {
    let path = audit_log_path(&app)?;
    if path.exists() {
        fs::read_to_string(path).map_err(|e| e.to_string())
    } else {
        Ok(String::new())
    }
}

fn redact_secrets(input: String) -> String {
    let re = Regex::new(r"(?i)(api[_-]?key|token|secret|password)\s*[:=]\s*[^\s,;]+|[A-Za-z0-9_\-]{24,}\.[A-Za-z0-9_\-]{24,}\.[A-Za-z0-9_\-]{24,}").unwrap();
    re.replace_all(&input, "$1=[REDACTED]").to_string()
}

#[tauri::command]
fn redact_secrets_text(text: String) -> Result<String, String> {
    Ok(redact_secrets(text))
}

#[tauri::command]
fn check_command_permission(
    state: tauri::State<ProjectState>,
    command: String,
) -> Result<SecurityDecision, String> {
    let trusted = workspace_trust_state(state)?;
    let lowered = command.to_ascii_lowercase();
    let destructive = ["rm -rf", "sudo ", "chmod -r", "mkfs", "git reset --hard"]
        .iter()
        .any(|p| lowered.contains(p));
    Ok(SecurityDecision {
        allowed: trusted && !destructive,
        reason: if !trusted {
            "workspace is not trusted"
        } else if destructive {
            "command looks destructive"
        } else {
            "allowed"
        }
        .into(),
    })
}

#[tauri::command]
fn check_command_permission_logged(
    app: AppHandle,
    state: tauri::State<ProjectState>,
    command: String,
) -> Result<SecurityDecision, String> {
    let decision = check_command_permission(state, command.clone())?;
    append_audit_log(
        app,
        "command_permission".into(),
        format!(
            "allowed={} reason={} command={}",
            decision.allowed, decision.reason, command
        ),
    )?;
    Ok(decision)
}

#[tauri::command]
fn packaging_metadata() -> Result<PackagingMetadata, String> {
    Ok(PackagingMetadata {
        name: env!("CARGO_PKG_NAME").into(),
        version: env!("CARGO_PKG_VERSION").into(),
        description: env!("CARGO_PKG_DESCRIPTION").into(),
        authors: env!("CARGO_PKG_AUTHORS")
            .split(':')
            .map(str::to_string)
            .collect(),
        license: env!("CARGO_PKG_LICENSE").into(),
        platform: std::env::consts::OS.into(),
    })
}

#[tauri::command]
fn release_metadata(state: tauri::State<ProjectState>) -> Result<ReleaseMetadata, String> {
    let package = packaging_metadata()?;
    let root = project_root(&state)?;
    let changelog = ["CHANGELOG.md", "docs/RELEASE.md", "RELEASE.md"]
        .iter()
        .map(|p| root.join(p))
        .find(|p| p.exists())
        .and_then(|p| fs::read_to_string(p).ok())
        .unwrap_or_default();
    Ok(ReleaseMetadata {
        package,
        changelog,
        updater_configured: root.join("src-tauri/tauri.conf.json").exists(),
        crash_helpers: vec![
            "tauri-plugin-log file target".into(),
            "read_audit_log".into(),
            "get_memory_usage".into(),
        ],
    })
}

#[tauri::command]
fn run_task(state: tauri::State<ProjectState>, command: String) -> Result<TaskOutput, String> {
    let root = project_root(&state)?;
    let config = load_hime_config(state.clone()).unwrap_or_default();
    let output = shell_output(&command, &root, Some(&config.env))?;
    Ok(TaskOutput {
        code: output.status.code(),
        stdout: String::from_utf8_lossy(&output.stdout).to_string(),
        stderr: String::from_utf8_lossy(&output.stderr).to_string(),
    })
}

#[tauri::command]
fn eslint_fix_file(state: tauri::State<ProjectState>, path: String) -> Result<TaskOutput, String> {
    ensure_safe_relative_path(&path)?;
    let root = project_root(&state)?;
    let command = format!("npx eslint --fix -- {}", shell_escape_arg(&path));
    let output = shell_output(&command, &root, None)?;
    Ok(TaskOutput {
        code: output.status.code(),
        stdout: String::from_utf8_lossy(&output.stdout).to_string(),
        stderr: String::from_utf8_lossy(&output.stderr).to_string(),
    })
}

#[tauri::command]
fn eslint_check_file(
    state: tauri::State<ProjectState>,
    path: String,
) -> Result<TaskOutput, String> {
    ensure_safe_relative_path(&path)?;
    let root = project_root(&state)?;
    let command = format!("npx eslint --format stylish -- {}", shell_escape_arg(&path));
    let output = shell_output(&command, &root, None)?;
    Ok(TaskOutput {
        code: output.status.code(),
        stdout: String::from_utf8_lossy(&output.stdout).to_string(),
        stderr: String::from_utf8_lossy(&output.stderr).to_string(),
    })
}

fn shell_escape_arg(value: &str) -> String {
    if cfg!(windows) {
        format!("\"{}\"", value.replace('"', "\\\""))
    } else {
        format!("'{}'", value.replace('\'', "'\\''"))
    }
}

fn shell_output(
    command: &str,
    cwd: &Path,
    env: Option<&HashMap<String, String>>,
) -> Result<std::process::Output, String> {
    let mut cmd = if cfg!(windows) {
        let mut cmd =
            Command::new(std::env::var("COMSPEC").unwrap_or_else(|_| "cmd.exe".to_string()));
        cmd.args(["/C", command]);
        cmd
    } else {
        let mut cmd =
            Command::new(std::env::var("SHELL").unwrap_or_else(|_| "/bin/sh".to_string()));
        cmd.args(["-lc", command]);
        cmd
    };
    cmd.current_dir(cwd);
    if let Some(env) = env {
        cmd.envs(env);
    }
    cmd.output().map_err(|e| e.to_string())
}

fn shell_spawn(
    command: &str,
    cwd: &Path,
    env: &HashMap<String, String>,
) -> Result<std::process::Child, String> {
    let mut cmd = if cfg!(windows) {
        let mut cmd =
            Command::new(std::env::var("COMSPEC").unwrap_or_else(|_| "cmd.exe".to_string()));
        cmd.args(["/C", command]);
        cmd
    } else {
        let mut cmd =
            Command::new(std::env::var("SHELL").unwrap_or_else(|_| "/bin/sh".to_string()));
        cmd.args(["-lc", command]);
        cmd
    };
    cmd.current_dir(cwd)
        .envs(env)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn detect_tasks(state: tauri::State<ProjectState>) -> Result<Vec<String>, String> {
    let root = project_root(&state)?;
    let mut tasks = Vec::new();
    if root.join("package.json").exists() {
        tasks.extend(
            [
                "npm install",
                "npm run dev",
                "npm run build",
                "npm run lint",
                "npx eslint --fix .",
                "npm test",
            ]
            .into_iter()
            .map(String::from),
        );
    }
    if root.join("Cargo.toml").exists() || root.join("src-tauri/Cargo.toml").exists() {
        tasks.extend(
            [
                "cargo check",
                "cargo test",
                "cargo run",
                "cargo check --manifest-path src-tauri/Cargo.toml",
            ]
            .into_iter()
            .map(String::from),
        );
    }
    if root.join("Makefile").exists() {
        tasks.push("make".into());
    }
    Ok(tasks)
}

#[tauri::command]
fn run_task_stream(
    app: AppHandle,
    state: tauri::State<ProjectState>,
    task_state: tauri::State<TaskState>,
    command: String,
) -> Result<String, String> {
    let root = project_root(&state)?;
    let config = load_hime_config(state.clone()).unwrap_or_default();
    let task_id = uuid::Uuid::new_v4().to_string();
    let emit_id = task_id.clone();
    let running = task_state.running.clone();
    let history = task_state.history.clone();
    history
        .lock()
        .map_err(|e| e.to_string())?
        .push(TaskHistoryEntry {
            task_id: task_id.clone(),
            command: command.clone(),
            status: "running".into(),
            code: None,
        });
    thread::spawn(move || {
        let spawn_result = shell_spawn(&command, &root, &config.env);
        let Ok(mut child) = spawn_result else {
            let _ = app.emit("task-output", serde_json::json!({ "task_id": emit_id, "stream": "stderr", "data": "failed to spawn task" }));
            return;
        };
        if let Some(stdout) = child.stdout.take() {
            let out_app = app.clone();
            let out_id = emit_id.clone();
            thread::spawn(move || {
                for line in BufReader::new(stdout).lines().map_while(Result::ok) {
                    let _ = out_app.emit("task-output", serde_json::json!({ "task_id": out_id, "stream": "stdout", "data": format!("{}\n", line) }));
                }
            });
        }
        if let Some(stderr) = child.stderr.take() {
            let err_app = app.clone();
            let err_id = emit_id.clone();
            thread::spawn(move || {
                for line in BufReader::new(stderr).lines().map_while(Result::ok) {
                    let _ = err_app.emit("task-output", serde_json::json!({ "task_id": err_id, "stream": "stderr", "data": format!("{}\n", line) }));
                }
            });
        }
        let _ = running
            .lock()
            .map(|mut tasks| tasks.insert(emit_id.clone(), child.id()));
        let code = child.wait().ok().and_then(|s| s.code());
        let was_running = running
            .lock()
            .map(|mut tasks| tasks.remove(&emit_id).is_some())
            .unwrap_or(false);
        if let Ok(mut entries) = history.lock() {
            if let Some(entry) = entries
                .iter_mut()
                .rev()
                .find(|entry| entry.task_id == emit_id)
            {
                entry.status = if was_running { "finished" } else { "cancelled" }.into();
                entry.code = code;
            }
        }
        let _ = app.emit(
            "task-finished",
            serde_json::json!({ "task_id": emit_id, "code": code, "cancelled": !was_running }),
        );
    });
    Ok(task_id)
}

#[tauri::command]
fn cancel_task(task_state: tauri::State<TaskState>, task_id: String) -> Result<(), String> {
    let mut running = task_state.running.lock().map_err(|e| e.to_string())?;
    let pid = running.remove(&task_id).ok_or("Task is not running")?;
    #[cfg(windows)]
    let _ = Command::new("taskkill")
        .args(["/PID", &pid.to_string(), "/T", "/F"])
        .output();
    #[cfg(not(windows))]
    let _ = Command::new("kill")
        .args(["-TERM", &pid.to_string()])
        .output();
    if let Ok(mut entries) = task_state.history.lock() {
        if let Some(entry) = entries
            .iter_mut()
            .rev()
            .find(|entry| entry.task_id == task_id)
        {
            entry.status = "cancelled".into();
            entry.code = None;
        }
    }
    Ok(())
}

#[tauri::command]
fn task_history(task_state: tauri::State<TaskState>) -> Result<Vec<TaskHistoryEntry>, String> {
    Ok(task_state
        .history
        .lock()
        .map_err(|e| e.to_string())?
        .clone())
}

#[tauri::command]
fn start_debug_session(
    app: AppHandle,
    state: tauri::State<ProjectState>,
    adapter: String,
) -> Result<String, String> {
    let root = project_root(&state)?;
    let session_id = uuid::Uuid::new_v4().to_string();
    let record = DebugSessionRecord {
        session_id: session_id.clone(),
        adapter: adapter.clone(),
        cwd: root.to_string_lossy().to_string(),
        launch: None,
        status: "initialized".into(),
        started_at: now_timestamp(),
    };
    let _ = save_debug_session_record(app.clone(), record);
    let _ = app.emit(
        "debug-event",
        serde_json::json!({
            "session_id": session_id,
            "event": "initialized",
            "adapter": adapter,
            "cwd": root.to_string_lossy()
        }),
    );
    Ok(session_id)
}

fn debug_breakpoints_path(root: &Path) -> PathBuf {
    root.join(".hime").join("breakpoints.json")
}
fn debug_sessions_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_local_data_dir().map_err(|e| e.to_string())?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join("debug-sessions.json"))
}

#[tauri::command]
fn load_debug_breakpoints(
    state: tauri::State<ProjectState>,
) -> Result<Vec<DebugBreakpoint>, String> {
    let path = debug_breakpoints_path(&project_root(&state)?);
    if !path.exists() {
        return Ok(Vec::new());
    }
    serde_json::from_str(&fs::read_to_string(path).map_err(|e| e.to_string())?)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn save_debug_breakpoints(
    state: tauri::State<ProjectState>,
    breakpoints: Vec<DebugBreakpoint>,
) -> Result<(), String> {
    for bp in &breakpoints {
        ensure_safe_relative_path(&bp.file)?;
    }
    let root = project_root(&state)?;
    let dir = root.join(".hime");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    fs::write(
        debug_breakpoints_path(&root),
        serde_json::to_string_pretty(&breakpoints).map_err(|e| e.to_string())?,
    )
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn save_debug_session_record(app: AppHandle, record: DebugSessionRecord) -> Result<(), String> {
    let path = debug_sessions_path(&app)?;
    let mut records: Vec<DebugSessionRecord> = if path.exists() {
        serde_json::from_str(&fs::read_to_string(&path).map_err(|e| e.to_string())?)
            .unwrap_or_default()
    } else {
        Vec::new()
    };
    records.retain(|r| r.session_id != record.session_id);
    records.push(record);
    fs::write(
        path,
        serde_json::to_string_pretty(&records).map_err(|e| e.to_string())?,
    )
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn load_debug_session_records(app: AppHandle) -> Result<Vec<DebugSessionRecord>, String> {
    let path = debug_sessions_path(&app)?;
    if !path.exists() {
        return Ok(Vec::new());
    }
    serde_json::from_str(&fs::read_to_string(path).map_err(|e| e.to_string())?)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn send_debug_request(
    app: AppHandle,
    session_id: String,
    command: String,
    arguments: serde_json::Value,
) -> Result<(), String> {
    let _ = app.emit(
        "debug-event",
        serde_json::json!({
            "session_id": session_id,
            "event": "response",
            "command": command,
            "arguments": arguments,
            "success": true
        }),
    );
    Ok(())
}

#[tauri::command]
fn save_debug_launch_config(
    state: tauri::State<ProjectState>,
    config: serde_json::Value,
) -> Result<(), String> {
    let dir = project_root(&state)?.join(".hime");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    fs::write(
        dir.join("launch.json"),
        serde_json::to_string_pretty(&config).map_err(|e| e.to_string())?,
    )
    .map_err(|e| e.to_string())
}

#[tauri::command]
fn load_debug_launch_config(
    state: tauri::State<ProjectState>,
) -> Result<serde_json::Value, String> {
    let path = project_root(&state)?.join(".hime").join("launch.json");
    if !path.exists() {
        return Ok(serde_json::json!({"version":"0.1.0","configurations":[]}));
    }
    serde_json::from_str(&fs::read_to_string(path).map_err(|e| e.to_string())?)
        .map_err(|e| e.to_string())
}

fn session_path(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_local_data_dir().map_err(|e| e.to_string())?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir.join("workspace-session.json"))
}

#[tauri::command]
fn load_workspace_session(app: AppHandle) -> Result<WorkspaceSession, String> {
    let path = session_path(&app)?;
    if !path.exists() {
        return Ok(WorkspaceSession::default());
    }
    serde_json::from_str(&fs::read_to_string(path).map_err(|e| e.to_string())?)
        .map_err(|e| e.to_string())
}

#[tauri::command]
fn save_workspace_session(app: AppHandle, session: WorkspaceSession) -> Result<(), String> {
    let path = session_path(&app)?;
    fs::write(
        path,
        serde_json::to_string_pretty(&session).map_err(|e| e.to_string())?,
    )
    .map_err(|e| e.to_string())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .setup(|app| {
            let root = canonical_existing(&std::env::current_dir().map_err(|e| e.to_string())?)?;
            app.manage(ProjectState {
                root: Mutex::new(root),
            });
            app.manage(TerminalState::new());
            app.manage(LspState::new());
            app.manage(WatcherState::new());
            app.manage(CodeIndexState::new());
            app.manage(TaskState::new());
            Ok(())
        })
        .plugin(
            tauri_plugin_log::Builder::new()
                .level(log_level_filter())
                .targets([
                    Target::new(TargetKind::Stdout),
                    Target::new(TargetKind::LogDir {
                        file_name: Some("hime-native".into()),
                    }),
                ])
                .build(),
        )
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .invoke_handler(tauri::generate_handler![
            open_file,
            save_file,
            rename_file,
            delete_file,
            create_file,
            create_dir,
            set_project_root,
            current_project_root,
            read_dir,
            read_dir_lazy,
            start_file_watcher,
            stop_file_watcher,
            search_project,
            preview_project_replace,
            apply_project_replace,
            copilot_read_project_files,
            copilot_run_checks,
            git_status,
            git_diff,
            git_diff_hunks,
            git_stage_hunk,
            git_unstage_hunk,
            git_diff_content,
            git_stage,
            git_unstage,
            git_commit,
            git_branches,
            git_switch_branch,
            git_create_branch,
            git_pull,
            git_push,
            git_blame,
            git_file_history,
            git_conflicts,
            run_task,
            eslint_fix_file,
            eslint_check_file,
            run_task_stream,
            cancel_task,
            task_history,
            detect_tasks,
            start_debug_session,
            send_debug_request,
            save_debug_launch_config,
            load_debug_launch_config,
            load_debug_breakpoints,
            save_debug_breakpoints,
            save_debug_session_record,
            load_debug_session_records,
            load_workspace_session,
            save_workspace_session,
            load_hime_config,
            save_hime_config,
            workspace_roots,
            save_workspace_roots,
            workspace_tasks,
            save_workspace_tasks,
            workspace_env,
            save_workspace_env,
            set_workspace_trust,
            workspace_trust_state,
            append_audit_log,
            read_audit_log,
            redact_secrets_text,
            check_command_permission,
            check_command_permission_logged,
            packaging_metadata,
            release_metadata,
            list_copilot_conversations,
            save_copilot_conversation,
            delete_copilot_conversation,
            start_terminal,
            stop_terminal,
            write_to_terminal,
            resize_terminal,
            save_settings,
            load_settings,
            save_nim_api_key,
            has_nim_api_key,
            ai_project_context,
            nim_health_check,
            nim_settings_health_check,
            nim_chat_completion,
            nim_chat_completion_stream,
            start_lsp,
            start_lsp_session,
            stop_lsp,
            stop_lsp_session,
            list_lsp_sessions,
            send_lsp_message,
            send_lsp_message_to_session,
            send_lsp_request,
            get_next_lsp_id,
            get_memory_usage,
            open_file_picker
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application");

    app.run(|app_handle, event| {
        if let tauri::RunEvent::Exit = event {
            if let Some(lsp_state) = app_handle.try_state::<LspState>() {
                let _ = stop_lsp(lsp_state);
            }
            if let Some(term_state) = app_handle.try_state::<TerminalState>() {
                let ids = term_state
                    .sessions
                    .lock()
                    .map(|sessions| sessions.keys().cloned().collect::<Vec<_>>())
                    .unwrap_or_default();
                for id in ids {
                    let _ = stop_terminal(term_state.clone(), Some(id));
                }
            }
        }
    });
}
