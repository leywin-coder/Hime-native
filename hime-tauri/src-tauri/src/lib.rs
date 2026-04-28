// --- HIME NATIVE RUST LESSON #4: OWNERSHIP & CLONING ---
use std::fs;
use std::sync::{Arc, Mutex};
use std::sync::atomic::{AtomicU32, Ordering};
use std::thread;
use portable_pty::{native_pty_system, CommandBuilder, PtySize, PtyPair};
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_dialog::DialogExt;
use std::io::{BufRead, BufReader, Read, Write};

struct TerminalState {
    pty_pair: Arc<Mutex<PtyPair>>,
    writer: Arc<Mutex<Box<dyn Write + Send>>>,
    child: Arc<Mutex<Box<dyn portable_pty::Child + Send>>>,
}

struct LspState {
    child: Arc<Mutex<std::process::Child>>,
    stdin: Arc<Mutex<std::process::ChildStdin>>,
    next_id: AtomicU32,
}

struct ProjectState {
    root: Mutex<String>,
}

#[tauri::command]
fn start_lsp(app: AppHandle, server_path: String) -> Result<(), String> {
    let mut child = std::process::Command::new(server_path)
        .stdin(std::process::Stdio::piped())
        .stdout(std::process::Stdio::piped())
        .stderr(std::process::Stdio::piped())
        .spawn()
        .map_err(|e| e.to_string())?;

    let stdin = child.stdin.take().ok_or("Failed to open stdin")?;
    let stdout = child.stdout.take().ok_or("Failed to open stdout")?;
    
    let app_handle = app.clone();
    thread::spawn(move || {
        let mut reader = BufReader::new(stdout);
        loop {
            let mut line = String::new();
            let mut content_length = 0;
            
            // Read headers
            loop {
                line.clear();
                match reader.read_line(&mut line) {
                    Ok(0) => return, // EOF
                    Ok(_) => {
                        if line == "\r\n" || line == "\n" { break; }
                        if line.to_lowercase().starts_with("content-length:") {
                            if let Some(len_part) = line.split(':').nth(1) {
                                content_length = len_part.trim().parse().unwrap_or(0);
                            }
                        }
                    }
                    Err(_) => return,
                }
            }
            
            if content_length > 0 {
                let mut body = vec![0u8; content_length];
                if reader.read_exact(&mut body).is_ok() {
                    let message = String::from_utf8_lossy(&body).to_string();
                    let _ = app_handle.emit("lsp-message", message);
                }
            }
        }
    });

    app.manage(LspState {
        child: Arc::new(Mutex::new(child)),
        stdin: Arc::new(Mutex::new(stdin)),
        next_id: AtomicU32::new(1),
    });

    Ok(())
}

#[tauri::command]
fn get_next_lsp_id(state: tauri::State<LspState>) -> u32 {
    state.next_id.fetch_add(1, Ordering::SeqCst)
}

#[tauri::command]
fn send_lsp_message(state: tauri::State<LspState>, message: String) -> Result<(), String> {
    let mut stdin = state.stdin.lock().map_err(|e| e.to_string())?;
    let content = format!("Content-Length: {}\r\n\r\n{}", message.len(), message);
    stdin.write_all(content.as_bytes()).map_err(|e| e.to_string())?;
    stdin.flush().map_err(|e| e.to_string())
}

#[tauri::command]
fn start_terminal(app: AppHandle) -> Result<(), String> {
    let pty_system = native_pty_system();

    let pty_pair = pty_system
        .openpty(PtySize { rows: 24, cols: 80, pixel_width: 0, pixel_height: 0 })
        .map_err(|e| e.to_string())?;

    let cmd = CommandBuilder::new("/bin/bash");
    let child = pty_pair.slave.spawn_command(cmd).map_err(|e| e.to_string())?;

    let mut reader = pty_pair.master.try_clone_reader().map_err(|e| e.to_string())?;
    let writer = pty_pair.master.take_writer().map_err(|e| e.to_string())?;

    let writer = Arc::new(Mutex::new(writer));

    // LESSON #4: Ownership. 
    // 'app' is owned by this function. If we move it into the thread, we can't use it later.
    // So we .clone() it. 'AppHandle' is cheap to clone (like a pointer).
    let app_handle = app.clone();
    
    thread::spawn(move || {
        let mut buffer = [0u8; 1024];
        loop {
            if let Ok(n) = reader.read(&mut buffer) {
                if n > 0 {
                    let output = String::from_utf8_lossy(&buffer[..n]).to_string();
                    // Use the CLONED handle here.
                    app_handle.emit("terminal-output", output).unwrap();
                }
            } else {
                break;
            }
        }
    });

    // Now we can still use the ORIGINAL 'app' handle here!
    app.manage(TerminalState {
        pty_pair: Arc::new(Mutex::new(pty_pair)),
        writer,
        child: Arc::new(Mutex::new(child)),
    });

    Ok(())
}

#[tauri::command]
fn resize_terminal(state: tauri::State<TerminalState>, rows: u16, cols: u16) -> Result<(), String> {
    let pty_pair = state.pty_pair.lock().map_err(|e| e.to_string())?;
    pty_pair.master.resize(PtySize {
        rows,
        cols,
        pixel_width: 0,
        pixel_height: 0,
    }).map_err(|e| e.to_string())
}

#[tauri::command]
fn write_to_terminal(state: tauri::State<TerminalState>, data: String) -> Result<(), String> {
    let mut writer = state.writer.lock().map_err(|e| e.to_string())?;
    writer.write_all(data.as_bytes()).map_err(|e| e.to_string())?;
    writer.flush().map_err(|e| e.to_string())
}

#[derive(serde::Serialize, serde::Deserialize)]
struct AppSettings {
    theme: String,
    font_size: u32,
    last_project: String,
}

#[tauri::command]
fn save_settings(app: AppHandle, settings: AppSettings) -> Result<(), String> {
    let path = app.path().app_local_data_dir().map_err(|e| e.to_string())?.join("settings.json");
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let content = serde_json::to_string(&settings).map_err(|e| e.to_string())?;
    fs::write(path, content).map_err(|e| e.to_string())
}

#[tauri::command]
fn load_settings(app: AppHandle) -> Result<AppSettings, String> {
    let path = app.path().app_local_data_dir().map_err(|e| e.to_string())?.join("settings.json");
    if !path.exists() {
        return Ok(AppSettings {
            theme: "darcula".to_string(),
            font_size: 13,
            last_project: "".to_string(),
        });
    }
    let content = fs::read_to_string(path).map_err(|e| e.to_string())?;
    serde_json::from_str(&content).map_err(|e| e.to_string())
}

fn resolve_path(state: &tauri::State<ProjectState>, path: String) -> Result<std::path::PathBuf, String> {
    let p = std::path::Path::new(&path);
    if p.is_absolute() {
        Ok(p.to_path_buf())
    } else {
        let root = state.root.lock().map_err(|e| e.to_string())?;
        let root_path = std::path::Path::new(&*root);
        if path == "." || path.is_empty() {
            Ok(root_path.to_path_buf())
        } else {
            Ok(root_path.join(p))
        }
    }
}

#[tauri::command]
fn open_file(state: tauri::State<ProjectState>, path: String) -> Result<String, String> {
    let resolved = resolve_path(&state, path)?;
    fs::read_to_string(resolved).map_err(|err| err.to_string())
}

#[tauri::command]
fn save_file(state: tauri::State<ProjectState>, path: String, content: String) -> Result<(), String> {
    let resolved = resolve_path(&state, path)?;
    fs::write(resolved, content).map_err(|err| err.to_string())
}

#[tauri::command]
fn rename_file(state: tauri::State<ProjectState>, old_path: String, new_path: String) -> Result<(), String> {
    let old_resolved = resolve_path(&state, old_path)?;
    let new_resolved = resolve_path(&state, new_path)?;
    fs::rename(old_resolved, new_resolved).map_err(|e| e.to_string())
}

#[tauri::command]
fn delete_file(state: tauri::State<ProjectState>, path: String) -> Result<(), String> {
    let resolved = resolve_path(&state, path)?;
    let metadata = fs::metadata(&resolved).map_err(|e| e.to_string())?;
    if metadata.is_dir() {
        fs::remove_dir_all(resolved).map_err(|e| e.to_string())
    } else {
        fs::remove_file(resolved).map_err(|e| e.to_string())
    }
}

#[tauri::command]
fn create_file(state: tauri::State<ProjectState>, path: String) -> Result<(), String> {
    let resolved = resolve_path(&state, path)?;
    fs::File::create(resolved).map(|_| ()).map_err(|e| e.to_string())
}

#[tauri::command]
fn create_dir(state: tauri::State<ProjectState>, path: String) -> Result<(), String> {
    let resolved = resolve_path(&state, path)?;
    fs::create_dir_all(resolved).map_err(|e| e.to_string())
}

#[tauri::command]
fn set_project_root(state: tauri::State<ProjectState>, path: String) -> Result<(), String> {
    let mut root = state.root.lock().map_err(|e| e.to_string())?;
    *root = path;
    Ok(())
}

#[tauri::command]
async fn open_file_picker(app_handle: tauri::AppHandle) -> Result<String, String> {
    let folder = app_handle.dialog()
        .file()
        .set_title("Select Project Root")
        .blocking_pick_folder();
    
    match folder {
        Some(path) => Ok(path.to_string()),
        None => Err("Cancelled".into())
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
    let resolved = resolve_path(&state, path)?;
    read_dir_recursive(&resolved)
}

fn read_dir_recursive(path: &std::path::Path) -> Result<Vec<FileEntry>, String> {
    let mut entries = Vec::new();
    if let Ok(read_dir) = fs::read_dir(path) {
        for entry in read_dir {
            if let Ok(entry) = entry {
                let path_buf = entry.path();
                let name = entry.file_name().to_string_lossy().to_string();
                
                // Skip .git and node_modules for performance
                if name == ".git" || name == "node_modules" || name == "target" {
                    continue;
                }

                let is_dir = path_buf.is_dir();
                let entry_type = if is_dir { "directory" } else { "file" }.to_string();
                let children = if is_dir {
                    Some(read_dir_recursive(&path_buf)?)
                } else {
                    None
                };

                entries.push(FileEntry {
                    name,
                    path: path_buf.to_string_lossy().to_string(),
                    entry_type,
                    children,
                });
            }
        }
    }
    
    entries.sort_by(|a, b| {
        if a.entry_type != b.entry_type {
            // Directories first
            a.entry_type.cmp(&b.entry_type)
        } else {
            a.name.to_lowercase().cmp(&b.name.to_lowercase())
        }
    });
    
    Ok(entries)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .setup(|app| {
            // Default to the project root (one level up from src-tauri in dev)
            let mut root = std::env::current_dir().map_err(|e| e.to_string())?;
            if root.ends_with("src-tauri") {
                root.pop();
            }
            app.manage(ProjectState {
                root: Mutex::new(root.to_string_lossy().to_string()),
            });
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
            read_dir,
            start_terminal,
            write_to_terminal,
            resize_terminal,
            save_settings,
            load_settings,
            start_lsp,
            send_lsp_message,
            get_next_lsp_id,
            open_file_picker
        ])
        .build(tauri::generate_context!())
        .expect("error while building tauri application");

    app.run(|app_handle, event| match event {
        tauri::RunEvent::Exit => {
            // Gracefully terminate LSP process
            if let Some(lsp_state) = app_handle.try_state::<LspState>() {
                if let Ok(mut child) = lsp_state.child.lock() {
                    let _ = child.kill();
                }
            }
            // Gracefully terminate Terminal process
            if let Some(term_state) = app_handle.try_state::<TerminalState>() {
                if let Ok(mut child) = term_state.child.lock() {
                    let _ = child.kill();
                }
            }
        }
        _ => {}
    });
}
