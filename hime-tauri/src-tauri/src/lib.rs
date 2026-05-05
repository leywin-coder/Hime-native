use portable_pty::{native_pty_system, CommandBuilder, PtyPair, PtySize};
use std::collections::HashMap;
use std::fs;
use std::io::{BufRead, BufReader, Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, Mutex};
use std::thread;
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_dialog::DialogExt;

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
    child: Arc<Mutex<Option<std::process::Child>>>,
    stdin: Arc<Mutex<Option<std::process::ChildStdin>>>,
    next_id: AtomicU32,
}

impl LspState {
    fn new() -> Self {
        Self {
            child: Arc::new(Mutex::new(None)),
            stdin: Arc::new(Mutex::new(None)),
            next_id: AtomicU32::new(1),
        }
    }
}

struct ProjectState {
    root: Mutex<PathBuf>,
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

#[tauri::command]
fn start_lsp(
    app: AppHandle,
    state: tauri::State<LspState>,
    server_path: String,
) -> Result<(), String> {
    stop_lsp(state.clone())?;

    let mut child = std::process::Command::new(server_path)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .map_err(|e| e.to_string())?;

    let stdin = child.stdin.take().ok_or("Failed to open LSP stdin")?;
    let stdout = child.stdout.take().ok_or("Failed to open LSP stdout")?;
    let stderr = child.stderr.take().ok_or("Failed to open LSP stderr")?;

    let app_handle = app.clone();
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
                        let _ = app_handle.emit("lsp-error", err.to_string());
                        return;
                    }
                }
            }

            if content_length > 0 {
                let mut body = vec![0u8; content_length];
                match reader.read_exact(&mut body) {
                    Ok(_) => {
                        let message = String::from_utf8_lossy(&body).to_string();
                        let _ = app_handle.emit("lsp-message", message);
                    }
                    Err(err) => {
                        let _ = app_handle.emit("lsp-error", err.to_string());
                        return;
                    }
                }
            }
        }
    });

    let err_handle = app.clone();
    thread::spawn(move || {
        for line in BufReader::new(stderr).lines().map_while(Result::ok) {
            let _ = err_handle.emit("lsp-stderr", line);
        }
    });

    *state.stdin.lock().map_err(|e| e.to_string())? = Some(stdin);
    *state.child.lock().map_err(|e| e.to_string())? = Some(child);
    Ok(())
}

#[tauri::command]
fn stop_lsp(state: tauri::State<LspState>) -> Result<(), String> {
    *state.stdin.lock().map_err(|e| e.to_string())? = None;
    if let Some(mut child) = state.child.lock().map_err(|e| e.to_string())?.take() {
        let _ = child.kill();
        let _ = child.wait();
    }
    Ok(())
}

#[tauri::command]
fn get_next_lsp_id(state: tauri::State<LspState>) -> u32 {
    state.next_id.fetch_add(1, Ordering::SeqCst)
}

#[tauri::command]
fn send_lsp_message(state: tauri::State<LspState>, message: String) -> Result<(), String> {
    let mut stdin_guard = state.stdin.lock().map_err(|e| e.to_string())?;
    let stdin = stdin_guard.as_mut().ok_or("LSP server is not running")?;
    let content = format!(
        "Content-Length: {}\r\n\r\n{}",
        message.as_bytes().len(),
        message
    );
    stdin
        .write_all(content.as_bytes())
        .map_err(|e| e.to_string())?;
    stdin.flush().map_err(|e| e.to_string())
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
                    let _ = app_handle.emit("terminal-output", output.clone());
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
    theme: String,
    font_size: u32,
    last_project: String,
}

#[tauri::command]
fn save_settings(app: AppHandle, settings: AppSettings) -> Result<(), String> {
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
        return Ok(AppSettings {
            theme: "darcula".into(),
            font_size: 13,
            last_project: "".into(),
        });
    }
    let content = fs::read_to_string(path).map_err(|e| e.to_string())?;
    serde_json::from_str(&content).map_err(|e| e.to_string())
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
fn start_file_watcher(app: AppHandle, state: tauri::State<ProjectState>) -> Result<(), String> {
    let root = project_root(&state)?;
    thread::spawn(move || {
        let mut last_signature = String::new();
        loop {
            let signature = fs::read_dir(&root)
                .map(|rd| {
                    rd.filter_map(Result::ok)
                        .filter_map(|e| {
                            let md = e.metadata().ok()?;
                            let modified = md
                                .modified()
                                .ok()?
                                .duration_since(std::time::UNIX_EPOCH)
                                .ok()?
                                .as_secs();
                            Some(format!("{}:{}", e.file_name().to_string_lossy(), modified))
                        })
                        .collect::<Vec<_>>()
                        .join("|")
                })
                .unwrap_or_default();
            if !last_signature.is_empty() && signature != last_signature {
                let _ = app.emit("workspace-changed", serde_json::json!({ "path": "." }));
            }
            last_signature = signature;
            thread::sleep(std::time::Duration::from_secs(2));
        }
    });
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

#[derive(serde::Serialize)]
struct GitFileStatus {
    path: String,
    status: String,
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

fn search_file(root: &Path, file: &Path, query: &str, matches: &mut Vec<SearchMatch>) {
    if matches.len() >= 500 {
        return;
    }
    let Ok(content) = fs::read_to_string(file) else {
        return;
    };
    for (idx, line) in content.lines().enumerate() {
        if let Some(col) = line.to_lowercase().find(&query.to_lowercase()) {
            matches.push(SearchMatch {
                path: file
                    .strip_prefix(root)
                    .unwrap_or(file)
                    .to_string_lossy()
                    .to_string(),
                line: idx + 1,
                column: col + 1,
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
    query: &str,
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
            search_dir(root, &path, query, matches)?;
        } else if path.is_file() {
            search_file(root, &path, query, matches);
        }
    }
    Ok(())
}

#[tauri::command]
fn search_project(
    state: tauri::State<ProjectState>,
    query: String,
) -> Result<Vec<SearchMatch>, String> {
    if query.trim().len() < 2 {
        return Ok(Vec::new());
    }
    let root = project_root(&state)?;
    let mut matches = Vec::new();
    search_dir(&root, &root, query.trim(), &mut matches)?;
    Ok(matches)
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
                status: line[..2].trim().to_string(),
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
fn git_diff_content(state: tauri::State<ProjectState>, path: String) -> Result<GitDiffContent, String> {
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

#[tauri::command]
fn run_task(state: tauri::State<ProjectState>, command: String) -> Result<TaskOutput, String> {
    let root = project_root(&state)?;
    let output = if cfg!(windows) {
        Command::new("cmd")
            .args(["/C", &command])
            .current_dir(root)
            .output()
    } else {
        Command::new("sh")
            .args(["-lc", &command])
            .current_dir(root)
            .output()
    }
    .map_err(|e| e.to_string())?;
    Ok(TaskOutput {
        code: output.status.code(),
        stdout: String::from_utf8_lossy(&output.stdout).to_string(),
        stderr: String::from_utf8_lossy(&output.stderr).to_string(),
    })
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
                "cd src-tauri && cargo check",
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
    command: String,
) -> Result<String, String> {
    let root = project_root(&state)?;
    let task_id = uuid::Uuid::new_v4().to_string();
    let emit_id = task_id.clone();
    thread::spawn(move || {
        let spawn_result = if cfg!(windows) {
            Command::new("cmd")
                .args(["/C", &command])
                .current_dir(root)
                .stdout(Stdio::piped())
                .stderr(Stdio::piped())
                .spawn()
        } else {
            Command::new("sh")
                .args(["-lc", &command])
                .current_dir(root)
                .stdout(Stdio::piped())
                .stderr(Stdio::piped())
                .spawn()
        };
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
        let code = child.wait().ok().and_then(|s| s.code());
        let _ = app.emit(
            "task-finished",
            serde_json::json!({ "task_id": emit_id, "code": code }),
        );
    });
    Ok(task_id)
}

#[tauri::command]
fn start_debug_session(
    app: AppHandle,
    state: tauri::State<ProjectState>,
    adapter: String,
) -> Result<String, String> {
    let root = project_root(&state)?;
    let session_id = uuid::Uuid::new_v4().to_string();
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
            Ok(())
        })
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
            search_project,
            git_status,
            git_diff,
            git_diff_content,
            run_task,
            run_task_stream,
            detect_tasks,
            start_debug_session,
            send_debug_request,
            load_workspace_session,
            save_workspace_session,
            start_terminal,
            stop_terminal,
            write_to_terminal,
            resize_terminal,
            save_settings,
            load_settings,
            start_lsp,
            stop_lsp,
            send_lsp_message,
            get_next_lsp_id,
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
