mod projects;

use projects::{project_key, session_path, Projects, SavedChat};
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    env, fs,
    io::{BufRead, BufReader, Write},
    os::unix::fs::{DirBuilderExt, PermissionsExt},
    path::{Path, PathBuf},
    process::{Child, ChildStdin, Command, Stdio},
    sync::Mutex,
    thread,
};
use tauri::{Emitter, Manager, State, Url, WebviewWindow};
use tauri_plugin_dialog::DialogExt;

const SIDECAR_EVENT: &str = "harbor-sidecar";

struct Sidecar {
    child: Child,
    input: ChildStdin,
    generation: u64,
    request_id: u64,
}

impl Drop for Sidecar {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

#[derive(Default)]
struct Workspace {
    next_generation: u64,
    sidecars: HashMap<String, Sidecar>,
}

type WorkspaceState = Mutex<Workspace>;

fn runtime_directory(window: &WebviewWindow) -> Result<PathBuf, String> {
    let packaged = window
        .path()
        .resource_dir()
        .map_err(|error| error.to_string())?
        .join("runtime");
    if packaged.join("harborSidecar.js").is_file() {
        return Ok(packaged);
    }
    #[cfg(debug_assertions)]
    {
        let local = Path::new(env!("CARGO_MANIFEST_DIR")).join("runtime");
        if local.join("harborSidecar.js").is_file() {
            return Ok(local);
        }
    }
    Err("Не найдены файлы Pi. Выполните сборку Harbor Desktop.".into())
}

fn data_directory(window: &WebviewWindow) -> Result<PathBuf, String> {
    let data = window
        .path()
        .app_data_dir()
        .map_err(|error| error.to_string())?;
    fs::DirBuilder::new()
        .recursive(true)
        .mode(0o700)
        .create(&data)
        .map_err(|error| error.to_string())?;
    fs::set_permissions(&data, fs::Permissions::from_mode(0o700))
        .map_err(|error| error.to_string())?;
    Ok(data)
}

fn canonical_project_folder(folder: PathBuf) -> Result<PathBuf, String> {
    let folder =
        fs::canonicalize(folder).map_err(|error| format!("Папка проекта недоступна: {error}"))?;
    if !folder.is_dir() {
        return Err("Выберите папку проекта.".into());
    }
    Ok(folder)
}

fn start_workspace(
    window: WebviewWindow,
    state: &WorkspaceState,
    folder: PathBuf,
    require_registered: bool,
    reveal: bool,
) -> Result<Value, String> {
    let data = data_directory(&window)?;
    let mut state = state.lock().map_err(|error| error.to_string())?;
    let mut projects = Projects::load(&data)?;
    if require_registered && !folder.to_str().is_some_and(|path| projects.contains(path)) {
        return Err("Этот проект не добавлен.".into());
    }
    let folder = canonical_project_folder(folder)?;
    let folder_str = folder.to_str().ok_or("Путь к папке должен быть в UTF-8.")?;
    projects.activate(folder_str, reveal);
    if let Some(sidecar) = state.sidecars.get_mut(folder_str) {
        if matches!(sidecar.child.try_wait(), Ok(None)) {
            projects.save(&data)?;
            return Ok(
                json!({ "generation": sidecar.generation, "path": folder_str, "projects": projects }),
            );
        }
    }
    let runtime = runtime_directory(&window)?;
    let generation = state.next_generation + 1;
    let mut child = Command::new(runtime.join("node"))
        .arg(runtime.join("harborSidecar.js"))
        .current_dir(&runtime)
        .env("HARBOR_WORKSPACE", &folder)
        .env("HARBOR_OUT_DIR", &runtime)
        .env("HARBOR_HOST_IDE", "Harbor Desktop")
        .env("HARBOR_LANG", "ru")
        .env("HARBOR_SETTINGS_PATH", data.join("settings.json"))
        .env("HARBOR_SESSION_PATH", session_path(&data, folder_str))
        .env(
            "HARBOR_PI_RUNTIME_DIR",
            data.join("pi").join(project_key(folder_str)),
        )
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::inherit())
        .spawn()
        .map_err(|error| format!("Не удалось запустить Pi: {error}"))?;
    let input = child.stdin.take().expect("piped sidecar stdin");
    let output = child.stdout.take().expect("piped sidecar stdout");
    let sidecar = Sidecar {
        child,
        input,
        generation,
        request_id: 0,
    };
    projects.save(&data)?;
    state.sidecars.insert(folder_str.into(), sidecar);
    state.next_generation = generation;

    thread::spawn(move || {
        for line in BufReader::new(output).lines().map_while(Result::ok) {
            if let Ok(payload) = serde_json::from_str::<Value>(&line) {
                let _ = window.emit(
                    SIDECAR_EVENT,
                    json!({ "generation": generation, "payload": payload }),
                );
            }
        }
        let _ = window.emit(
            SIDECAR_EVENT,
            json!({ "generation": generation, "exited": true }),
        );
    });

    Ok(json!({
        "generation": generation,
        "path": folder_str,
        "projects": projects
    }))
}

#[tauri::command]
async fn choose_workspace(
    window: WebviewWindow,
    state: State<'_, WorkspaceState>,
) -> Result<Option<Value>, String> {
    let folder = window
        .dialog()
        .file()
        .set_title("Выберите папку проекта")
        .blocking_pick_folder();
    folder
        .map(|folder| {
            let folder = folder.into_path().map_err(|error| error.to_string())?;
            let folder = canonical_project_folder(folder)?;
            let path = folder.to_str().ok_or("Путь к папке должен быть в UTF-8.")?;
            let mut workspace = state.lock().map_err(|error| error.to_string())?;
            let data = data_directory(&window)?;
            let mut projects = Projects::load(&data)?;
            let active = projects
                .active
                .as_ref()
                .and_then(|path| workspace.sidecars.get_mut(path));
            if let Some(sidecar) = active {
                if matches!(sidecar.child.try_wait(), Ok(None)) {
                    projects.add(path, true);
                    projects.save(&data)?;
                    return Ok(json!({ "projects": projects }));
                }
            }
            drop(workspace);
            start_workspace(window, state.inner(), folder, false, true)
        })
        .transpose()
}

#[tauri::command]
fn initial_workspace(
    window: WebviewWindow,
    state: State<'_, WorkspaceState>,
) -> Result<Option<Value>, String> {
    let mut args = env::args_os().skip(1);
    while let Some(arg) = args.next() {
        if arg == "--project" {
            let folder = args.next().ok_or("Укажите папку после --project.")?;
            return start_workspace(window, state.inner(), folder.into(), false, true).map(Some);
        }
    }
    let projects = Projects::load(&data_directory(&window)?)?;
    projects
        .active
        .map(|folder| start_workspace(window, state.inner(), folder.into(), true, false))
        .transpose()
}

#[tauri::command]
fn get_projects(window: WebviewWindow) -> Result<Projects, String> {
    Projects::load(&data_directory(&window)?)
}

#[tauri::command]
fn select_project(
    window: WebviewWindow,
    state: State<'_, WorkspaceState>,
    path: String,
) -> Result<Value, String> {
    start_workspace(window, state.inner(), path.into(), true, true)
}

#[tauri::command]
fn set_project_expanded(
    window: WebviewWindow,
    state: State<'_, WorkspaceState>,
    path: String,
    expanded: bool,
) -> Result<(), String> {
    let data = data_directory(&window)?;
    let _workspace = state.lock().map_err(|error| error.to_string())?;
    let mut projects = Projects::load(&data)?;
    let folder = projects
        .folders
        .iter_mut()
        .find(|folder| folder.path == path)
        .ok_or("Этот проект не добавлен.")?;
    folder.expanded = expanded;
    projects.save(&data)
}

#[tauri::command]
async fn project_chats(window: WebviewWindow, path: String) -> Result<Vec<SavedChat>, String> {
    let data = data_directory(&window)?;
    if !Projects::load(&data)?.contains(&path) {
        return Err("Этот проект не добавлен.".into());
    }
    projects::saved_chats(&data, &path)
}

#[tauri::command]
fn panel_message(
    state: State<'_, WorkspaceState>,
    generation: u64,
    message: Value,
    reveal: Option<bool>,
) -> Result<(), String> {
    if message.get("type").and_then(Value::as_str).is_none() {
        return Err("Неизвестный формат сообщения панели.".into());
    }
    let mut state = state.lock().map_err(|error| error.to_string())?;
    let sidecar = state
        .sidecars
        .values_mut()
        .find(|sidecar| sidecar.generation == generation)
        .ok_or("Процесс Pi для проекта недоступен.")?;
    sidecar.request_id += 1;
    let rpc = json!({
        "jsonrpc": "2.0",
        "id": sidecar.request_id,
        "method": if reveal == Some(true) { "webview.reveal" } else { "webview.handle" },
        "params": message
    });
    let result = writeln!(sidecar.input, "{rpc}");
    result.map_err(|error| format!("Не удалось отправить сообщение в Pi: {error}"))
}

#[tauri::command]
fn open_external(url: String) -> Result<(), String> {
    let url = Url::parse(&url).map_err(|error| error.to_string())?;
    if !matches!(url.scheme(), "http" | "https") {
        return Err("Поддерживаются ссылки HTTP и HTTPS.".into());
    }
    let status = Command::new("/usr/bin/open")
        .arg(url.as_str())
        .status()
        .map_err(|error| error.to_string())?;
    if status.success() {
        Ok(())
    } else {
        Err("Не удалось открыть ссылку.".into())
    }
}

#[derive(serde::Serialize)]
struct ProjectChangeFile {
    path: String,
    status: String,
    added: i64,
    removed: i64,
}

#[derive(serde::Serialize)]
struct FileDiff {
    old: String,
    #[serde(rename = "new")]
    new_text: String,
    #[serde(rename = "oldExists")]
    old_exists: bool,
    #[serde(rename = "newExists")]
    new_exists: bool,
    binary: bool,
}

const MAX_DIFF_FILE_BYTES: usize = 1_500_000;

fn require_project(window: &WebviewWindow, path: &str) -> Result<PathBuf, String> {
    let data = data_directory(window)?;
    let projects = Projects::load(&data)?;
    if !projects.contains(path) {
        return Err("Этот проект не добавлен.".into());
    }
    Ok(PathBuf::from(path))
}

fn run_git(folder: &Path, args: &[&str]) -> Result<Vec<u8>, String> {
    let output = Command::new("git")
        .arg("-C")
        .arg(folder)
        .args(args)
        .output()
        .map_err(|error| format!("Не удалось запустить git: {error}"))?;
    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Err(if stderr.is_empty() {
            "Команда git завершилась с ошибкой.".into()
        } else {
            stderr
        });
    }
    Ok(output.stdout)
}

/// Разбор `git diff --numstat -z`: `added\tremoved\tpath\0`.
fn parse_numstat(stdout: &[u8], stats: &mut HashMap<String, (i64, i64)>) {
    for entry in stdout.split(|byte| *byte == 0) {
        if entry.is_empty() {
            continue;
        }
        let text = String::from_utf8_lossy(entry);
        let mut parts = text.splitn(3, '\t');
        let added = parts.next().unwrap_or("");
        let removed = parts.next().unwrap_or("");
        let path = parts.next().unwrap_or("");
        if path.is_empty() {
            continue;
        }
        let added = added.parse::<i64>().unwrap_or(0);
        let removed = removed.parse::<i64>().unwrap_or(0);
        stats.insert(path.to_string(), (added, removed));
    }
}

fn collect_numstat(folder: &Path) -> HashMap<String, (i64, i64)> {
    let mut stats = HashMap::new();
    if let Ok(stdout) = run_git(folder, &["diff", "--numstat", "-z", "HEAD"]) {
        parse_numstat(&stdout, &mut stats);
        return stats;
    }
    // Нет HEAD (пустой репозиторий) — собираем индекс и рабочую копию отдельно.
    if let Ok(stdout) = run_git(folder, &["diff", "--cached", "--numstat", "-z"]) {
        parse_numstat(&stdout, &mut stats);
    }
    if let Ok(stdout) = run_git(folder, &["diff", "--numstat", "-z"]) {
        let mut work = HashMap::new();
        parse_numstat(&stdout, &mut work);
        for (path, (added, removed)) in work {
            let entry = stats.entry(path).or_insert((0, 0));
            entry.0 += added;
            entry.1 += removed;
        }
    }
    stats
}

fn collect_changes(folder: &Path) -> Result<Vec<ProjectChangeFile>, String> {
    let status_stdout = run_git(folder, &["status", "--porcelain", "-z", "-uall"])?;
    let stats = collect_numstat(folder);
    let mut files = Vec::new();
    let mut entries = status_stdout
        .split(|byte| *byte == 0)
        .filter(|entry| !entry.is_empty());
    while let Some(entry) = entries.next() {
        if entry.len() < 4 {
            continue;
        }
        let code = String::from_utf8_lossy(&entry[..2]).to_string();
        let file = String::from_utf8_lossy(&entry[3..]).to_string();
        // В -z-формате переименование/копирование: `XY new\0old\0`.
        if code.contains('R') || code.contains('C') {
            let _ = entries.next();
        }
        let untracked = code == "??";
        let (added, removed) = if untracked {
            let count = fs::read(folder.join(&file))
                .map(|bytes| String::from_utf8_lossy(&bytes).lines().count() as i64)
                .unwrap_or(0);
            (count, 0)
        } else {
            stats.get(&file).copied().unwrap_or((0, 0))
        };
        files.push(ProjectChangeFile {
            path: file,
            status: code.trim().to_string(),
            added,
            removed,
        });
    }
    files.sort_by(|a, b| a.path.cmp(&b.path));
    Ok(files)
}

#[tauri::command]
fn project_changes(window: WebviewWindow, path: String) -> Result<Vec<ProjectChangeFile>, String> {
    let folder = require_project(&window, &path)?;
    collect_changes(&folder)
}

/// Инструменты, меняющие файлы (шаги чата в сессии хранят только имя и argsPreview).
fn is_edit_tool(name: &str) -> bool {
    matches!(
        name,
        "edit"
            | "write"
            | "editor"
            | "apply_patch"
            | "create_file"
            | "write_to_file"
            | "replace_in_file"
            | "str_replace_editor"
            | "str_replace_based_edit_tool"
            | "patch"
    )
}

fn push_session_path(out: &mut Vec<String>, raw: &str, project: &str) {
    let mut path = raw.trim().replace('\\', "/");
    if path.is_empty() {
        return;
    }
    let prefix = format!("{}/", project.trim_end_matches('/'));
    if let Some(rest) = path.strip_prefix(&prefix) {
        path = rest.to_string();
    }
    while let Some(rest) = path.strip_prefix("./") {
        path = rest.to_string();
    }
    if path.is_empty() || path.starts_with('/') || path.split('/').any(|part| part == "..") {
        return;
    }
    if !out.iter().any(|existing| existing == &path) {
        out.push(path);
    }
}

fn paths_from_tool_args(args: &Value, out: &mut Vec<String>, project: &str) {
    for key in ["path", "file_path", "file", "target_file"] {
        if let Some(value) = args.get(key).and_then(Value::as_str) {
            push_session_path(out, value, project);
        }
    }
    if let Some(items) = args.get("paths").and_then(Value::as_array) {
        for item in items {
            if let Some(value) = item.as_str() {
                push_session_path(out, value, project);
            }
        }
    }
    if let Some(items) = args.get("files").and_then(Value::as_array) {
        for item in items {
            if let Some(value) = item.get("path").and_then(Value::as_str) {
                push_session_path(out, value, project);
            }
        }
    }
    for key in ["patch", "input", "content"] {
        let Some(text) = args.get(key).and_then(Value::as_str) else {
            continue;
        };
        for line in text.lines() {
            for marker in ["*** Add File: ", "*** Update File: ", "*** Delete File: "] {
                if let Some(rest) = line.strip_prefix(marker) {
                    push_session_path(out, rest, project);
                }
            }
        }
    }
}

/// Файлы, правки которых сделаны инструментами в сообщениях чата.
fn edited_paths_from_messages(messages: &[Value], project: &str) -> Vec<String> {
    let mut out = Vec::new();
    for message in messages {
        if message.get("role").and_then(Value::as_str) != Some("tool") {
            continue;
        }
        let Some(step) = message.get("step") else {
            continue;
        };
        let name = step
            .get("name")
            .and_then(Value::as_str)
            .unwrap_or("")
            .to_ascii_lowercase();
        if !is_edit_tool(&name) {
            continue;
        }
        if let Some(args) = step
            .get("argsPreview")
            .and_then(Value::as_str)
            .and_then(|text| serde_json::from_str::<Value>(text).ok())
        {
            paths_from_tool_args(&args, &mut out, project);
            continue;
        }
        // argsPreview обрезан — достаём путь регуляркой по тексту шага.
        let text = message.get("text").and_then(Value::as_str).unwrap_or("");
        if let Some(start) = text.find("\"path\":\"") {
            let rest = &text[start + 8..];
            if let Some(end) = rest.find('"') {
                push_session_path(&mut out, &rest[..end], project);
            }
        }
    }
    out.sort();
    out
}

/// Файлы, правленные инструментами в активном чате проекта (из файла сессии).
#[tauri::command]
fn chat_changed_files(window: WebviewWindow, path: String) -> Result<Vec<String>, String> {
    require_project(&window, &path)?;
    let data = data_directory(&window)?;
    let session_file = session_path(&data, &path);
    let raw = match fs::read_to_string(&session_file) {
        Ok(raw) => raw,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(error) => return Err(format!("Не удалось открыть сессию проекта: {error}")),
    };
    let session: Value =
        serde_json::from_str(&raw).map_err(|error| format!("Сессия проекта повреждена: {error}"))?;
    let Some(chat_id) = session.get("activeChatId").and_then(Value::as_str) else {
        return Ok(Vec::new());
    };
    let messages = session
        .get("chats")
        .and_then(|chats| chats.get(chat_id))
        .and_then(|chat| chat.get("uiMessages"))
        .and_then(Value::as_array);
    let Some(messages) = messages else {
        return Ok(Vec::new());
    };
    Ok(edited_paths_from_messages(messages, &path))
}

fn safe_relative_path(file: &str) -> Result<PathBuf, String> {
    let path = Path::new(file);
    if file.is_empty() || path.is_absolute() {
        return Err("Некорректный путь к файлу.".into());
    }
    let mut relative = PathBuf::new();
    for component in path.components() {
        match component {
            std::path::Component::Normal(part) => relative.push(part),
            std::path::Component::CurDir => {}
            _ => return Err("Некорректный путь к файлу.".into()),
        }
    }
    if relative.as_os_str().is_empty() {
        return Err("Некорректный путь к файлу.".into());
    }
    Ok(relative)
}

fn read_file_diff(folder: &Path, file: &str) -> Result<FileDiff, String> {
    let relative = safe_relative_path(file)?;
    let relative_text = relative.to_string_lossy().replace('\\', "/");
    let spec = format!("HEAD:{relative_text}");

    let old_bytes = run_git(&folder, &["show", &spec]).ok();
    let old_exists = old_bytes.is_some();
    let old_bytes = old_bytes.unwrap_or_default();

    let new_bytes = fs::read(folder.join(&relative)).ok();
    let new_exists = new_bytes.is_some();
    let new_bytes = new_bytes.unwrap_or_default();

    if old_bytes.len() > MAX_DIFF_FILE_BYTES || new_bytes.len() > MAX_DIFF_FILE_BYTES {
        return Err("Файл слишком большой для просмотра изменений.".into());
    }
    if old_bytes.contains(&0) || new_bytes.contains(&0) {
        return Ok(FileDiff {
            old: String::new(),
            new_text: String::new(),
            old_exists,
            new_exists,
            binary: true,
        });
    }
    Ok(FileDiff {
        old: String::from_utf8_lossy(&old_bytes).to_string(),
        new_text: String::from_utf8_lossy(&new_bytes).to_string(),
        old_exists,
        new_exists,
        binary: false,
    })
}

#[tauri::command]
fn file_diff(window: WebviewWindow, path: String, file: String) -> Result<FileDiff, String> {
    let folder = require_project(&window, &path)?;
    read_file_diff(&folder, &file)
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(WorkspaceState::default())
        .invoke_handler(tauri::generate_handler![
            choose_workspace,
            initial_workspace,
            get_projects,
            select_project,
            set_project_expanded,
            project_chats,
            panel_message,
            open_external,
            project_changes,
            chat_changed_files,
            file_diff
        ])
        .build(tauri::generate_context!())
        .expect("failed to initialize Harbor Desktop")
        .run(|app, event| {
            if matches!(event, tauri::RunEvent::Exit) {
                if let Ok(mut workspace) = app.state::<WorkspaceState>().lock() {
                    workspace.sidecars.clear();
                }
            }
        });
}

#[cfg(test)]
mod changes_tests {
    use super::*;

    fn temp_repo(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "harbor-desktop-test-{name}-{}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn git(dir: &Path, args: &[&str]) {
        let status = Command::new("git")
            .arg("-C")
            .arg(dir)
            .args(args)
            .status()
            .unwrap();
        assert!(status.success(), "git {:?} failed", args);
    }

    #[test]
    fn lists_modified_and_untracked_files() {
        let dir = temp_repo("changes");
        git(&dir, &["init", "-q"]);
        git(&dir, &["config", "user.email", "t@example.com"]);
        git(&dir, &["config", "user.name", "Test"]);
        fs::write(dir.join("a.txt"), "1\n2\n").unwrap();
        git(&dir, &["add", "a.txt"]);
        git(&dir, &["commit", "-q", "-m", "init"]);
        fs::write(dir.join("a.txt"), "1\n3\n4\n").unwrap();
        fs::write(dir.join("b.txt"), "x\ny\nz\n").unwrap();

        let files = collect_changes(&dir).unwrap();
        let a = files.iter().find(|f| f.path == "a.txt").expect("a.txt");
        assert_eq!((a.added, a.removed), (2, 1));
        let b = files.iter().find(|f| f.path == "b.txt").expect("b.txt");
        assert_eq!((b.added, b.removed), (3, 0));
    }

    #[test]
    fn extracts_edited_paths_from_chat_messages() {
        let messages: Vec<Value> = serde_json::from_str(
            r#"[
              {"role":"user","text":"измени версию"},
              {"role":"tool","text":"⚙ editor(...)","step":{"name":"editor","argsPreview":"{\"path\":\"package.json\",\"edits\":[]}"}},
              {"role":"tool","text":"⚙ bash(...)","step":{"name":"bash","argsPreview":"{\"command\":\"ls\"}"}},
              {"role":"tool","text":"⚙ write(...)","step":{"name":"write","argsPreview":"{\"file_path\":\"/repo/AGENTS.md\"}"}},
              {"role":"tool","text":"⚙ apply_patch(...)","step":{"name":"apply_patch","argsPreview":"{\"input\":\"*** Begin Patch\\n*** Update File: src/app.ts\\n*** End Patch\"}"}}
            ]"#,
        )
        .unwrap();
        let paths = edited_paths_from_messages(&messages, "/repo");
        assert_eq!(paths, vec!["AGENTS.md", "package.json", "src/app.ts"]);
    }

    #[test]
    fn diff_shows_head_and_worktree_text() {
        let dir = temp_repo("diff");
        git(&dir, &["init", "-q"]);
        git(&dir, &["config", "user.email", "t@example.com"]);
        git(&dir, &["config", "user.name", "Test"]);
        fs::write(dir.join("a.txt"), "old\n").unwrap();
        git(&dir, &["add", "a.txt"]);
        git(&dir, &["commit", "-q", "-m", "init"]);
        fs::write(dir.join("a.txt"), "new\n").unwrap();

        let diff = read_file_diff(&dir, "a.txt").unwrap();
        assert_eq!(diff.old, "old\n");
        assert_eq!(diff.new_text, "new\n");
        assert!(diff.old_exists && diff.new_exists && !diff.binary);

        let untracked = read_file_diff(&dir, "fresh.txt");
        assert!(untracked.is_ok());
        assert!(safe_relative_path("../x").is_err());
    }
}
