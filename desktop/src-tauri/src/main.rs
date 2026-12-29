mod projects;
mod scheduler;

use portable_pty::{native_pty_system, Child as PtyChild, CommandBuilder, MasterPty, PtySize};
use projects::{project_key, session_path, Projects, SavedChat};
use serde_json::{json, Value};
use std::{
    collections::HashMap,
    env, fs,
    io::{BufRead, BufReader, Read, Write},
    path::{Path, PathBuf},
    process::{Child, ChildStdin, Command, Stdio},
    sync::{
        atomic::{AtomicBool, AtomicU64, Ordering},
        mpsc, Arc, Mutex,
    },
    thread,
    time::Duration,
};
#[cfg(unix)]
use std::os::unix::fs::{DirBuilderExt, PermissionsExt};
use tauri::{Emitter, LogicalPosition, LogicalSize, Manager, State, Url, WebviewWindow, WindowEvent};
use tauri_plugin_dialog::DialogExt;

const SIDECAR_EVENT: &str = "harbor-sidecar";
const TERMINAL_OUTPUT_EVENT: &str = "desktop-terminal-output";
const TERMINAL_EXIT_EVENT: &str = "desktop-terminal-exit";
const SESSIONS_CHANGED_EVENT: &str = "harbor-sessions-changed";

/// Имя бинарника Node.js в runtime-каталоге приложения.
const NODE_BINARY: &str = if cfg!(windows) { "node.exe" } else { "node" };

const WINDOW_STATE_FILE: &str = "window-state.json";
const DOCK_STATE_FILE: &str = "dock-state.json";
const WINDOW_MIN_LOGICAL_WIDTH: f64 = 480.0;
const WINDOW_MIN_LOGICAL_HEIGHT: f64 = 420.0;
const WINDOW_STATE_SAVE_DELAY: Duration = Duration::from_millis(350);

static WINDOW_STATE_GENERATION: AtomicU64 = AtomicU64::new(0);
static PENDING_WINDOW_STATE: Mutex<Option<(PathBuf, SavedWindowState)>> = Mutex::new(None);

struct Sidecar {
    child: Child,
    input: ChildStdin,
    generation: u64,
    request_id: u64,
    pending: Arc<Mutex<HashMap<u64, mpsc::Sender<Value>>>>,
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

/// Один встроенный терминал (вкладка панели справа) на окно приложения.
struct TerminalSession {
    writer: Box<dyn Write + Send>,
    master: Box<dyn MasterPty + Send>,
    child: Box<dyn PtyChild + Send + Sync>,
}

impl Drop for TerminalSession {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

/// Открытые терминалы: у каждой вкладки своя сессия со своим id.
#[derive(Default)]
struct TerminalState(Mutex<HashMap<u64, TerminalSession>>);

pub(crate) fn runtime_directory(window: &WebviewWindow) -> Result<PathBuf, String> {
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
    #[cfg(unix)]
    {
        fs::DirBuilder::new()
            .recursive(true)
            .mode(0o700)
            .create(&data)
            .map_err(|error| error.to_string())?;
        fs::set_permissions(&data, fs::Permissions::from_mode(0o700))
            .map_err(|error| error.to_string())?;
    }
    #[cfg(not(unix))]
    {
        fs::create_dir_all(&data).map_err(|error| error.to_string())?;
    }
    Ok(data)
}

/// Вкладки правой панели по сессиям (проект + чат), общие с браузерным режимом.
fn read_dock_state(path: &Path) -> Result<Value, String> {
    match fs::File::open(path) {
        Ok(file) => serde_json::from_reader(BufReader::new(file))
            .map_err(|error| format!("Не удалось прочитать состояние вкладок: {error}")),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(json!({})),
        Err(error) => Err(format!("Не удалось открыть состояние вкладок: {error}")),
    }
}

fn write_dock_state(path: &Path, sessions: &Value) -> Result<(), String> {
    let temp = path.with_file_name(format!("dock-state.{}.tmp", std::process::id()));
    let result = (|| -> Result<(), Box<dyn std::error::Error>> {
        let mut options = fs::OpenOptions::new();
        options.create(true).truncate(true).write(true);
        #[cfg(unix)]
        {
            use std::os::unix::fs::OpenOptionsExt;
            options.mode(0o600);
        }
        let file = options.open(&temp)?;
        serde_json::to_writer(&file, sessions)?;
        file.sync_all()?;
        fs::rename(&temp, path)?;
        Ok(())
    })();
    if result.is_err() {
        let _ = fs::remove_file(&temp);
    }
    result.map_err(|error| format!("Не удалось сохранить состояние вкладок: {error}"))
}

/// Логические размер и положение окна, запоминаемые между запусками.
#[derive(Clone, Copy, Debug, PartialEq, serde::Deserialize, serde::Serialize)]
struct SavedWindowState {
    width: f64,
    height: f64,
    x: f64,
    y: f64,
    maximized: bool,
}

impl SavedWindowState {
    fn is_valid(&self) -> bool {
        self.width.is_finite()
            && self.height.is_finite()
            && self.x.is_finite()
            && self.y.is_finite()
            && self.width >= WINDOW_MIN_LOGICAL_WIDTH
            && self.height >= WINDOW_MIN_LOGICAL_HEIGHT
    }
}

fn window_state_path(window: &WebviewWindow) -> Option<PathBuf> {
    data_directory(window)
        .ok()
        .map(|data| data.join(WINDOW_STATE_FILE))
}

fn read_window_state(path: &Path) -> Option<SavedWindowState> {
    let text = fs::read_to_string(path).ok()?;
    let state: SavedWindowState = serde_json::from_str(&text).ok()?;
    state.is_valid().then_some(state)
}

fn write_window_state(path: &Path, state: &SavedWindowState) {
    if let Ok(text) = serde_json::to_string(state) {
        let _ = fs::write(path, text);
    }
}

fn capture_window_state(window: &WebviewWindow) -> Option<SavedWindowState> {
    let scale = window.scale_factor().ok()?.max(0.1);
    if window.is_maximized().unwrap_or(false) {
        // В развёрнутом окне размеры принадлежат экрану — сохраняем только флаг.
        let mut state = window_state_path(window)
            .and_then(|path| read_window_state(&path))
            .or_else(|| {
                let size = window.inner_size().ok()?;
                let position = window.outer_position().ok()?;
                Some(SavedWindowState {
                    width: size.width as f64 / scale,
                    height: size.height as f64 / scale,
                    x: position.x as f64 / scale,
                    y: position.y as f64 / scale,
                    maximized: false,
                })
            })?;
        state.maximized = true;
        return Some(state);
    }
    let size = window.inner_size().ok()?;
    let position = window.outer_position().ok()?;
    Some(SavedWindowState {
        width: size.width as f64 / scale,
        height: size.height as f64 / scale,
        x: position.x as f64 / scale,
        y: position.y as f64 / scale,
        maximized: false,
    })
}

/// Сохраняет размер и положение окна после того, как пользователь перестал его тянуть.
fn schedule_window_state_save(window: &WebviewWindow) {
    let Some(path) = window_state_path(window) else {
        return;
    };
    let Some(state) = capture_window_state(window) else {
        return;
    };
    if let Ok(mut pending) = PENDING_WINDOW_STATE.lock() {
        *pending = Some((path, state));
    }
    let generation = WINDOW_STATE_GENERATION.fetch_add(1, Ordering::SeqCst) + 1;
    thread::spawn(move || {
        thread::sleep(WINDOW_STATE_SAVE_DELAY);
        if WINDOW_STATE_GENERATION.load(Ordering::SeqCst) == generation {
            flush_window_state();
        }
    });
}

fn save_window_state_now(window: &WebviewWindow) {
    WINDOW_STATE_GENERATION.fetch_add(1, Ordering::SeqCst);
    let Some(path) = window_state_path(window) else {
        return;
    };
    if let Some(state) = capture_window_state(window) {
        write_window_state(&path, &state);
    }
}

fn flush_window_state() {
    let pending = PENDING_WINDOW_STATE
        .lock()
        .ok()
        .and_then(|mut pending| pending.take());
    if let Some((path, state)) = pending {
        write_window_state(&path, &state);
    }
}

/// Проверяет, что сохранённая позиция окна всё ещё попадает на подключённый экран.
/// Экраны заданы в логических координатах: (x, y, ширина, высота).
fn window_position_on_screen(x: f64, y: f64, screens: &[(f64, f64, f64, f64)]) -> bool {
    screens.iter().any(|&(sx, sy, sw, sh)| {
        x >= sx - 40.0
            && x <= sx + sw - 120.0
            && y >= sy
            && y <= sy + sh - 80.0
    })
}

fn restore_window_state(window: &WebviewWindow) {
    let saved = window_state_path(window).and_then(|path| read_window_state(&path));
    let Some(saved) = saved else {
        let _ = window.center();
        return;
    };
    let _ = window.set_size(LogicalSize::new(saved.width, saved.height));
    let screens: Vec<(f64, f64, f64, f64)> = window
        .available_monitors()
        .map(|monitors| {
            monitors
                .iter()
                .map(|monitor| {
                    let scale = monitor.scale_factor().max(0.1);
                    (
                        monitor.position().x as f64 / scale,
                        monitor.position().y as f64 / scale,
                        monitor.size().width as f64 / scale,
                        monitor.size().height as f64 / scale,
                    )
                })
                .collect()
        })
        .unwrap_or_default();
    if screens.is_empty() || window_position_on_screen(saved.x, saved.y, &screens) {
        let _ = window.set_position(LogicalPosition::new(saved.x, saved.y));
    }
    if saved.maximized {
        let _ = window.maximize();
    }
}

/// На Windows `canonicalize` возвращает verbatim-путь (`\\?\C:\...`), а Node
/// (VS Code, JetBrains, веб-сервер) — обычный. Приводим к общему виду, иначе
/// sha256 пути (ключ общего файла сессии) не совпадёт между версиями.
fn normalize_project_folder(path: PathBuf) -> PathBuf {
    #[cfg(target_os = "windows")]
    {
        if let Some(text) = path.to_str() {
            if let Some(rest) = text.strip_prefix(r"\\?\") {
                if let Some(unc) = rest.strip_prefix(r"UNC\") {
                    return PathBuf::from(format!(r"\\{}", unc));
                }
                return PathBuf::from(rest);
            }
        }
    }
    path
}

fn canonical_project_folder(folder: PathBuf) -> Result<PathBuf, String> {
    let folder =
        fs::canonicalize(folder).map_err(|error| format!("Папка проекта недоступна: {error}"))?;
    let folder = normalize_project_folder(folder);
    if !folder.is_dir() {
        return Err("Выберите папку проекта.".into());
    }
    Ok(folder)
}

/// Следит за файлами сессий всех добавленных проектов: если их изменила
/// другая версия Harbor (VS Code, JetBrains, веб-версия), сообщает UI, чтобы
/// дерево чатов обновилось без переоткрытия проекта.
fn spawn_session_watcher(window: WebviewWindow, data: PathBuf) {
    thread::spawn(move || {
        let mut last: HashMap<String, Option<std::time::SystemTime>> = HashMap::new();
        loop {
            thread::sleep(Duration::from_millis(500));
            let Ok(projects) = Projects::load(&data) else {
                continue;
            };
            let current: Vec<(String, Option<std::time::SystemTime>)> = projects
                .folders
                .iter()
                .map(|folder| {
                    let file = session_path(&data, &folder.path);
                    let mtime = fs::metadata(&file).and_then(|meta| meta.modified()).ok();
                    (folder.path.clone(), mtime)
                })
                .collect();
            for (path, mtime) in current {
                match last.get(&path) {
                    None => {
                        last.insert(path, mtime);
                    }
                    Some(prev) if *prev != mtime => {
                        last.insert(path.clone(), mtime);
                        if mtime.is_some() {
                            let _ =
                                window.emit(SESSIONS_CHANGED_EVENT, json!({ "path": path }));
                        }
                    }
                    _ => {}
                }
            }
        }
    });
}

pub(crate) fn start_workspace(
    window: WebviewWindow,
    state: &WorkspaceState,
    folder: PathBuf,
    require_registered: bool,
    reveal: bool,
    make_active: bool,
) -> Result<Value, String> {
    let data = data_directory(&window)?;
    let mut state = state.lock().map_err(|error| error.to_string())?;
    let mut projects = Projects::load(&data)?;
    if require_registered && !folder.to_str().is_some_and(|path| projects.contains(path)) {
        return Err("Этот проект не добавлен.".into());
    }
    let folder = canonical_project_folder(folder)?;
    let folder_str = folder.to_str().ok_or("Путь к папке должен быть в UTF-8.")?;
    if make_active {
        projects.activate(folder_str, reveal);
    } else if !projects.contains(folder_str) {
        projects.add(folder_str, reveal);
    }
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
    let mut child = Command::new(runtime.join(NODE_BINARY))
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
        .env("HARBOR_SCHEDULER_PATH", data.join("scheduler.json"))
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::inherit())
        .spawn()
        .map_err(|error| format!("Не удалось запустить Pi: {error}"))?;
    let input = child.stdin.take().expect("piped sidecar stdin");
    let output = child.stdout.take().expect("piped sidecar stdout");
    let pending = Arc::new(Mutex::new(HashMap::new()));
    let pending_reader = Arc::clone(&pending);
    let sidecar = Sidecar {
        child,
        input,
        generation,
        request_id: 0,
        pending,
    };
    projects.save(&data)?;
    state.sidecars.insert(folder_str.into(), sidecar);
    state.next_generation = generation;

    thread::spawn(move || {
        for line in BufReader::new(output).lines().map_while(Result::ok) {
            if let Ok(payload) = serde_json::from_str::<Value>(&line) {
                if let Some(id) = payload.get("id").and_then(Value::as_u64) {
                    let sender = pending_reader
                        .lock()
                        .ok()
                        .and_then(|mut map| map.remove(&id));
                    if let Some(tx) = sender {
                        let _ = tx.send(payload);
                        continue;
                    }
                }
                let _ = window.emit(
                    SIDECAR_EVENT,
                    json!({ "generation": generation, "payload": payload }),
                );
            }
        }
        if let Ok(mut map) = pending_reader.lock() {
            map.clear();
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
            start_workspace(window, state.inner(), folder, false, true, true)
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
            return start_workspace(window, state.inner(), folder.into(), false, true, true).map(Some);
        }
    }
    let projects = Projects::load(&data_directory(&window)?)?;
    projects
        .active
        .map(|folder| start_workspace(window, state.inner(), folder.into(), true, false, true))
        .transpose()
}

#[tauri::command]
fn get_projects(window: WebviewWindow) -> Result<Projects, String> {
    Projects::load(&data_directory(&window)?)
}

#[tauri::command]
fn load_dock_state(window: WebviewWindow) -> Result<Value, String> {
    let data = data_directory(&window)?;
    read_dock_state(&data.join(DOCK_STATE_FILE))
}

#[tauri::command]
fn save_dock_state(window: WebviewWindow, sessions: Value) -> Result<(), String> {
    let data = data_directory(&window)?;
    write_dock_state(&data.join(DOCK_STATE_FILE), &sessions)
}

#[tauri::command]
fn select_project(
    window: WebviewWindow,
    state: State<'_, WorkspaceState>,
    path: String,
) -> Result<Value, String> {
    start_workspace(window, state.inner(), path.into(), true, true, true)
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
fn set_project_color(
    window: WebviewWindow,
    state: State<'_, WorkspaceState>,
    path: String,
    color: String,
) -> Result<(), String> {
    let data = data_directory(&window)?;
    let _workspace = state.lock().map_err(|error| error.to_string())?;
    let mut projects = Projects::load(&data)?;
    projects.set_color(&path, &color)?;
    projects.save(&data)
}

#[tauri::command]
fn remove_project(
    window: WebviewWindow,
    state: State<'_, WorkspaceState>,
    path: String,
) -> Result<Projects, String> {
    let data = data_directory(&window)?;
    let mut workspace = state.lock().map_err(|error| error.to_string())?;
    let mut projects = Projects::load(&data)?;
    projects.remove(&path)?;
    // Проект убран из меню — его sidecar больше не нужен; у активного
    // `active` уже сброшен, окно переключится на соседа или на пустое состояние.
    workspace.sidecars.remove(&path);
    projects.save(&data)?;
    Ok(projects)
}

#[tauri::command]
fn move_project(
    window: WebviewWindow,
    state: State<'_, WorkspaceState>,
    path: String,
    index: usize,
) -> Result<(), String> {
    let data = data_directory(&window)?;
    let _workspace = state.lock().map_err(|error| error.to_string())?;
    let mut projects = Projects::load(&data)?;
    projects.move_to(&path, index)?;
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

/// Локальный прокси-аннотатор для вкладки «Браузер» (см. `src/browserProxy.ts`):
/// sidecar поднимает прокси для localhost-страницы и возвращает его origin.
#[tauri::command]
fn browser_proxy(window: WebviewWindow, path: String, url: String) -> Result<Value, String> {
    let folder = canonical_project_folder(require_project(&window, &path)?)?;
    let folder_str = folder
        .to_str()
        .ok_or("Путь к папке должен быть в UTF-8.")?;
    sidecar_request(
        &window,
        folder_str,
        "browser.proxy",
        json!({ "url": url }),
        Duration::from_secs(15),
        None,
    )
}

pub(crate) fn sidecar_notify(
    window: &WebviewWindow,
    folder: &str,
    method: &str,
    params: Value,
) -> Result<(), String> {
    let state = window.state::<WorkspaceState>();
    let mut workspace = state.lock().map_err(|error| error.to_string())?;
    let sidecar = workspace
        .sidecars
        .get_mut(folder)
        .ok_or("Процесс Pi для проекта недоступен.")?;
    let rpc = json!({
        "jsonrpc": "2.0",
        "method": method,
        "params": params
    });
    writeln!(sidecar.input, "{rpc}")
        .map_err(|error| format!("Не удалось отправить сообщение в Pi: {error}"))
}

pub(crate) fn sidecar_request(
    window: &WebviewWindow,
    folder: &str,
    method: &str,
    params: Value,
    timeout: Duration,
    abort: Option<(&Arc<AtomicBool>, String)>,
) -> Result<Value, String> {
    let state = window.state::<WorkspaceState>();
    let (tx, rx) = mpsc::channel();
    let request_id;
    {
        let mut workspace = state.lock().map_err(|error| error.to_string())?;
        let sidecar = workspace
            .sidecars
            .get_mut(folder)
            .ok_or("Процесс Pi для проекта недоступен.")?;
        request_id = sidecar.request_id + 1;
        sidecar.request_id = request_id;
        sidecar
            .pending
            .lock()
            .map_err(|error| error.to_string())?
            .insert(request_id, tx);
        let rpc = json!({
            "jsonrpc": "2.0",
            "id": request_id,
            "method": method,
            "params": params
        });
        if let Err(error) = writeln!(sidecar.input, "{rpc}") {
            if let Ok(mut map) = sidecar.pending.lock() {
                map.remove(&request_id);
            }
            return Err(format!("Не удалось отправить сообщение в Pi: {error}"));
        }
    }
    let started = std::time::Instant::now();
    let mut abort_sent = false;
    loop {
        match rx.recv_timeout(Duration::from_millis(200)) {
            Ok(payload) => {
                if let Some(err) = payload.get("error") {
                    let message = err
                        .get("message")
                        .and_then(Value::as_str)
                        .unwrap_or("Ошибка Pi");
                    return Err(message.to_string());
                }
                return Ok(payload.get("result").cloned().unwrap_or(Value::Null));
            }
            Err(mpsc::RecvTimeoutError::Timeout) => {
                if let Some((flag, task_id)) = abort.as_ref() {
                    if flag.load(Ordering::SeqCst) && !abort_sent {
                        abort_sent = true;
                        let _ = sidecar_notify(
                            window,
                            folder,
                            "scheduler.abort",
                            json!({ "taskId": task_id }),
                        );
                    }
                    if abort_sent && started.elapsed() > timeout + Duration::from_secs(10) {
                        return Err("Запуск остановлен".into());
                    }
                }
                if started.elapsed() > timeout {
                    if let Some((flag, task_id)) = abort.as_ref() {
                        if !abort_sent && flag.load(Ordering::SeqCst) {
                            let _ = sidecar_notify(
                                window,
                                folder,
                                "scheduler.abort",
                                json!({ "taskId": task_id }),
                            );
                        }
                    }
                    return Err("Превышен таймаут".into());
                }
            }
            Err(mpsc::RecvTimeoutError::Disconnected) => {
                return Err("Процесс Pi завершился.".into());
            }
        }
    }
}

#[tauri::command]
fn scheduler_notify(app: tauri::AppHandle, title: String, body: String) -> Result<(), String> {
    use tauri_plugin_notification::NotificationExt;
    app.notification()
        .builder()
        .title(title)
        .body(body)
        .show()
        .map_err(|error| error.to_string())
}

/// Передаёт URL системному обработчику (браузеру).
fn launch_browser_url(url: &Url) -> Result<(), String> {
    #[cfg(target_os = "macos")]
    let mut command = {
        let mut command = Command::new("/usr/bin/open");
        command.arg(url.as_str());
        command
    };
    #[cfg(target_os = "windows")]
    let mut command = {
        // Пустой заголовок обязателен: иначе `start` примет URL за имя окна.
        let mut command = Command::new("cmd");
        command.args(["/C", "start", "", url.as_str()]);
        command
    };
    #[cfg(all(unix, not(target_os = "macos")))]
    let mut command = {
        let mut command = Command::new("xdg-open");
        command.arg(url.as_str());
        command
    };
    let status = command.status().map_err(|error| error.to_string())?;
    if status.success() {
        Ok(())
    } else {
        Err("Не удалось открыть ссылку.".into())
    }
}

#[tauri::command]
fn open_external(url: String) -> Result<(), String> {
    let url = Url::parse(&url).map_err(|error| error.to_string())?;
    if !matches!(url.scheme(), "http" | "https") {
        return Err("Поддерживаются ссылки HTTP и HTTPS.".into());
    }
    launch_browser_url(&url)
}

/// Открыть локальный HTML-артефакт (`render_artifact`) в системном браузере.
#[tauri::command]
fn open_artifact(path: String) -> Result<(), String> {
    let file = PathBuf::from(path.trim());
    if file.as_os_str().is_empty() {
        return Err("Не указан путь к артефакту.".into());
    }
    let extension = file
        .extension()
        .and_then(|ext| ext.to_str())
        .unwrap_or("")
        .to_ascii_lowercase();
    if !matches!(extension.as_str(), "html" | "htm") {
        return Err("В браузере открываются только HTML-артефакты.".into());
    }
    if !file.is_file() {
        return Err("Файл артефакта не найден.".into());
    }
    let url = Url::from_file_path(&file)
        .map_err(|_| "Некорректный путь к артефакту.".to_string())?;
    launch_browser_url(&url)
}

/// Забирает из буфера корректный UTF-8-префикс, оставляя недописанный символ.
fn take_utf8(pending: &mut Vec<u8>) -> String {
    if pending.is_empty() {
        return String::new();
    }
    match std::str::from_utf8(pending) {
        Ok(text) => {
            let out = text.to_string();
            pending.clear();
            out
        }
        Err(error) => {
            let valid = error.valid_up_to();
            let out = String::from_utf8_lossy(&pending[..valid]).to_string();
            match error.error_len() {
                Some(len) => pending.drain(..valid + len),
                None => pending.drain(..valid),
            };
            out
        }
    }
}

fn pty_size(cols: u16, rows: u16) -> PtySize {
    PtySize {
        rows: rows.max(1),
        cols: cols.max(1),
        pixel_width: 0,
        pixel_height: 0,
    }
}

/// Оболочка вкладки «Терминал»: macOS — `$SHELL -l`, Windows — PowerShell
/// (есть в любой Windows 10/11) или COMSPEC, если PowerShell не найден.
#[cfg(unix)]
fn terminal_shell_command(folder: &Path) -> CommandBuilder {
    let shell = env::var("SHELL").unwrap_or_else(|_| "/bin/zsh".into());
    let mut command = CommandBuilder::new(shell);
    command.arg("-l");
    command.cwd(folder);
    command.env("TERM", "xterm-256color");
    command
}

#[cfg(windows)]
fn terminal_shell_command(folder: &Path) -> CommandBuilder {
    let powershell = env::var("SystemRoot")
        .ok()
        .map(|root| {
            PathBuf::from(root)
                .join("System32")
                .join("WindowsPowerShell")
                .join("v1.0")
                .join("powershell.exe")
        })
        .filter(|path| path.is_file());
    let mut command = match powershell {
        Some(path) => {
            let mut command = CommandBuilder::new(path.to_string_lossy().into_owned());
            command.arg("-NoLogo");
            command
        }
        None => CommandBuilder::new(env::var("COMSPEC").unwrap_or_else(|_| "cmd.exe".into())),
    };
    command.cwd(folder);
    command.env("TERM", "xterm-256color");
    command
}

#[tauri::command]
fn terminal_open(
    window: WebviewWindow,
    state: State<'_, TerminalState>,
    path: String,
    cols: u16,
    rows: u16,
    id: u64,
) -> Result<(), String> {
    let folder = canonical_project_folder(require_project(&window, &path)?)?;
    let mut guard = state.0.lock().map_err(|error| error.to_string())?;
    guard.remove(&id);
    let pair = native_pty_system()
        .openpty(pty_size(cols, rows))
        .map_err(|error| format!("Не удалось открыть терминал: {error}"))?;
    let command = terminal_shell_command(&folder);
    let child = pair
        .slave
        .spawn_command(command)
        .map_err(|error| format!("Не удалось запустить оболочку: {error}"))?;
    drop(pair.slave);
    let writer = pair
        .master
        .take_writer()
        .map_err(|error| format!("Не удалось подключиться к терминалу: {error}"))?;
    let mut reader = pair
        .master
        .try_clone_reader()
        .map_err(|error| format!("Не удалось читать вывод терминала: {error}"))?;
    guard.insert(
        id,
        TerminalSession {
            writer,
            master: pair.master,
            child,
        },
    );
    drop(guard);

    let app = window.app_handle().clone();
    thread::spawn(move || {
        let mut buffer = [0u8; 8192];
        let mut pending: Vec<u8> = Vec::new();
        loop {
            match reader.read(&mut buffer) {
                Ok(0) => break,
                Ok(count) => {
                    pending.extend_from_slice(&buffer[..count]);
                    let text = take_utf8(&mut pending);
                    if !text.is_empty() {
                        let _ = window.emit(
                            TERMINAL_OUTPUT_EVENT,
                            json!({ "id": id, "data": text }),
                        );
                    }
                }
                Err(_) => break,
            }
        }
        if let Ok(mut guard) = app.state::<TerminalState>().0.lock() {
            guard.remove(&id);
        }
        let _ = window.emit(TERMINAL_EXIT_EVENT, json!({ "id": id }));
    });
    Ok(())
}

#[tauri::command]
fn terminal_write(
    state: State<'_, TerminalState>,
    id: u64,
    data: String,
) -> Result<(), String> {
    let mut guard = state.0.lock().map_err(|error| error.to_string())?;
    let session = guard.get_mut(&id).ok_or("Терминал не открыт.")?;
    session
        .writer
        .write_all(data.as_bytes())
        .and_then(|_| session.writer.flush())
        .map_err(|error| format!("Не удалось записать в терминал: {error}"))
}

#[tauri::command]
fn terminal_resize(
    state: State<'_, TerminalState>,
    id: u64,
    cols: u16,
    rows: u16,
) -> Result<(), String> {
    let guard = state.0.lock().map_err(|error| error.to_string())?;
    let Some(session) = guard.get(&id) else {
        return Ok(());
    };
    session
        .master
        .resize(pty_size(cols, rows))
        .map_err(|error| format!("Не удалось изменить размер терминала: {error}"))
}

#[tauri::command]
fn terminal_close(state: State<'_, TerminalState>, id: u64) -> Result<(), String> {
    let mut guard = state.0.lock().map_err(|error| error.to_string())?;
    guard.remove(&id);
    Ok(())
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

fn write_project_file(
    folder: &Path,
    file: &str,
    content: &str,
    remove_if_empty: bool,
) -> Result<(), String> {
    let relative = safe_relative_path(file)?;
    let target = folder.join(&relative);
    if remove_if_empty && content.is_empty() {
        return match fs::remove_file(&target) {
            Ok(()) => Ok(()),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
            Err(error) => Err(format!("Не удалось удалить файл: {error}")),
        };
    }
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent)
            .map_err(|error| format!("Не удалось создать каталог: {error}"))?;
    }
    let name = target
        .file_name()
        .and_then(|name| name.to_str())
        .ok_or_else(|| "Некорректный путь к файлу.".to_string())?;
    let temp = target.with_file_name(format!(".{name}.harbor-tmp-{}", std::process::id()));
    let result = (|| -> std::io::Result<()> {
        fs::write(&temp, content.as_bytes())?;
        if let Ok(metadata) = fs::metadata(&target) {
            fs::set_permissions(&temp, metadata.permissions())?;
        }
        fs::rename(&temp, &target)
    })();
    if result.is_err() {
        let _ = fs::remove_file(&temp);
    }
    result.map_err(|error| format!("Не удалось сохранить файл: {error}"))
}

#[tauri::command]
fn write_file_content(
    window: WebviewWindow,
    path: String,
    file: String,
    content: String,
    expected: String,
    remove_if_empty: bool,
) -> Result<(), String> {
    let folder = require_project(&window, &path)?;
    let relative = safe_relative_path(&file)?;
    let current = fs::read(folder.join(&relative))
        .ok()
        .map(|bytes| String::from_utf8_lossy(&bytes).to_string());
    let untouched_missing = expected.is_empty() && current.is_none();
    if !untouched_missing && current.as_deref() != Some(expected.as_str()) {
        return Err("Файл изменился с момента открытия изменений — обновите просмотр.".into());
    }
    write_project_file(&folder, &file, &content, remove_if_empty)
}

const MAX_PROJECT_FILES: usize = 20_000;
const MAX_TEXT_FILE_BYTES: usize = 1_500_000;
const PROJECT_SKIP_DIRS: &[&str] = &[
    "node_modules",
    "target",
    "dist",
    "build",
    "out",
    "coverage",
    "__pycache__",
    "venv",
    ".venv",
    ".harbor",
    ".next",
    ".nuxt",
    ".cache",
];

/// Список файлов проекта для вкладки «Открыть файл».
fn collect_project_files(root: &Path, out: &mut Vec<String>) {
    let mut stack = vec![root.to_path_buf()];
    while let Some(dir) = stack.pop() {
        if out.len() >= MAX_PROJECT_FILES {
            break;
        }
        let Ok(entries) = fs::read_dir(&dir) else {
            continue;
        };
        for entry in entries.flatten() {
            if out.len() >= MAX_PROJECT_FILES {
                break;
            }
            let Ok(file_type) = entry.file_type() else {
                continue;
            };
            let name = entry.file_name().to_string_lossy().to_string();
            if name.starts_with('.') || PROJECT_SKIP_DIRS.contains(&name.as_str()) {
                continue;
            }
            let path = entry.path();
            if file_type.is_dir() {
                stack.push(path);
            } else if file_type.is_file() {
                if let Ok(relative) = path.strip_prefix(root) {
                    out.push(relative.to_string_lossy().replace('\\', "/"));
                }
            }
        }
    }
}

#[tauri::command]
fn project_files(window: WebviewWindow, path: String) -> Result<Vec<String>, String> {
    let folder = canonical_project_folder(require_project(&window, &path)?)?;
    let mut files = Vec::new();
    collect_project_files(&folder, &mut files);
    files.sort();
    Ok(files)
}

#[derive(serde::Serialize)]
struct ProjectFileText {
    text: String,
    binary: bool,
    truncated: bool,
    size: u64,
}

#[tauri::command]
fn read_project_file(
    window: WebviewWindow,
    path: String,
    file: String,
) -> Result<ProjectFileText, String> {
    let folder = require_project(&window, &path)?;
    let relative = safe_relative_path(&file)?;
    let target = folder.join(&relative);
    let metadata =
        fs::metadata(&target).map_err(|error| format!("Не удалось открыть файл: {error}"))?;
    if !metadata.is_file() {
        return Err("Это не файл.".into());
    }
    let bytes = fs::read(&target).map_err(|error| format!("Не удалось прочитать файл: {error}"))?;
    let truncated = bytes.len() > MAX_TEXT_FILE_BYTES;
    let slice = &bytes[..bytes.len().min(MAX_TEXT_FILE_BYTES)];
    let binary = slice.contains(&0);
    Ok(ProjectFileText {
        text: if binary {
            String::new()
        } else {
            String::from_utf8_lossy(slice).to_string()
        },
        binary,
        truncated,
        size: bytes.len() as u64,
    })
}

fn main() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_notification::init())
        .manage(WorkspaceState::default())
        .manage(TerminalState::default())
        .manage(scheduler::SchedulerBridgeState::default())
        .invoke_handler(tauri::generate_handler![
            choose_workspace,
            initial_workspace,
            get_projects,
            load_dock_state,
            save_dock_state,
            select_project,
            set_project_expanded,
            set_project_color,
            remove_project,
            move_project,
            project_chats,
            panel_message,
            browser_proxy,
            open_external,
            open_artifact,
            terminal_open,
            terminal_write,
            terminal_resize,
            terminal_close,
            project_changes,
            chat_changed_files,
            file_diff,
            write_file_content,
            project_files,
            read_project_file,
            scheduler::scheduler_state,
            scheduler::scheduler_describe,
            scheduler::scheduler_save_task,
            scheduler::scheduler_delete_task,
            scheduler::scheduler_set_enabled,
            scheduler::scheduler_run_now,
            scheduler::scheduler_stop_run,
            scheduler_notify
        ])
        .setup(|app| {
            if let Some(window) = app.get_webview_window("main") {
                // Windows: окно без системной строки заголовка; кнопки
                // свернуть/развернуть/закрыть рисует оболочка (desktop.ts).
                // macOS: прозрачная строка заголовка задаётся в tauri.conf.json.
                #[cfg(target_os = "windows")]
                let _ = window.set_decorations(false);
                restore_window_state(&window);
                let events_window = window.clone();
                window.on_window_event(move |event| match event {
                    WindowEvent::Resized(_) | WindowEvent::Moved(_) => {
                        schedule_window_state_save(&events_window)
                    }
                    WindowEvent::CloseRequested { .. } => save_window_state_now(&events_window),
                    _ => {}
                });
                if let Ok(data) = data_directory(&window) {
                    spawn_session_watcher(window.clone(), data.clone());
                    scheduler::start_bridge(app.handle().clone(), window.clone(), data);
                }
                let _ = window.show();
            }
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("failed to initialize Harbor Desktop")
        .run(|app, event| {
            if matches!(event, tauri::RunEvent::Exit) {
                flush_window_state();
                if let Some(window) = app.get_webview_window("main") {
                    save_window_state_now(&window);
                }
                if let Ok(mut workspace) = app.state::<WorkspaceState>().lock() {
                    workspace.sidecars.clear();
                }
                if let Ok(mut terminal) = app.state::<TerminalState>().0.lock() {
                    terminal.clear();
                }
                if let Ok(mut bridge) = app.state::<scheduler::SchedulerBridgeState>().0.lock() {
                    bridge.take();
                }
            }
        });
}

#[cfg(test)]
mod changes_tests {
    use super::*;

    #[test]
    fn window_state_roundtrips_through_file() {
        let dir = temp_repo("window-state");
        let file = dir.join(WINDOW_STATE_FILE);
        assert!(read_window_state(&file).is_none());
        let state = SavedWindowState {
            width: 1440.0,
            height: 900.0,
            x: 120.0,
            y: 80.0,
            maximized: false,
        };
        write_window_state(&file, &state);
        assert_eq!(read_window_state(&file), Some(state));
    }

    #[test]
    fn rejects_undersized_or_broken_window_state() {
        let dir = temp_repo("window-state-bad");
        let file = dir.join(WINDOW_STATE_FILE);
        fs::write(
            &file,
            r#"{"width":200,"height":900,"x":0,"y":0,"maximized":false}"#,
        )
        .unwrap();
        assert!(read_window_state(&file).is_none());
        fs::write(&file, "not json").unwrap();
        assert!(read_window_state(&file).is_none());
    }

    #[test]
    fn dock_state_roundtrips_through_file() {
        let dir = temp_repo("dock-state");
        let file = dir.join(DOCK_STATE_FILE);
        assert_eq!(read_dock_state(&file).unwrap(), json!({}));
        let state = json!({
            "/tmp/project\u{0}chat-1": {
                "tabs": [{ "kind": "overview" }],
                "active": 0,
                "lastKind": "overview",
                "open": true
            }
        });
        write_dock_state(&file, &state).unwrap();
        assert_eq!(read_dock_state(&file).unwrap(), state);
        fs::write(&file, "not json").unwrap();
        assert!(read_dock_state(&file).is_err());
    }

    #[test]
    fn checks_saved_position_against_screens() {
        let screens = [(0.0, 0.0, 1440.0, 900.0), (1440.0, 0.0, 1920.0, 1080.0)];
        assert!(window_position_on_screen(100.0, 100.0, &screens));
        assert!(window_position_on_screen(1500.0, 50.0, &screens));
        assert!(!window_position_on_screen(-500.0, 100.0, &screens));
        assert!(!window_position_on_screen(100.0, 2000.0, &screens));
    }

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

    #[test]
    fn writes_file_content_and_removes_empty_new_file() {
        let dir = temp_repo("write");
        fs::write(dir.join("a.txt"), "old\n").unwrap();
        write_project_file(&dir, "a.txt", "new\n", false).unwrap();
        assert_eq!(fs::read_to_string(dir.join("a.txt")).unwrap(), "new\n");
        assert!(write_project_file(&dir, "../escape.txt", "x", false).is_err());

        fs::write(dir.join("fresh.txt"), "x\n").unwrap();
        write_project_file(&dir, "fresh.txt", "", true).unwrap();
        assert!(!dir.join("fresh.txt").exists());
    }
}
