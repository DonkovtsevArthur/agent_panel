//! Harbor Desktop scheduler bridge (Tauri shell).
//!
//! Timers/store live in the bundled Node process (`schedulerBridge.js`); Rust
//! only proxies RPC commands from the UI and executes prompt tasks through the
//! project's Pi sidecar (so the task runs in the same session store as the UI).

use serde_json::{json, Value};
use std::{
    collections::HashMap,
    io::{BufRead, BufReader, Write},
    path::PathBuf,
    process::{Child, ChildStdin, Command, Stdio},
    sync::{
        atomic::{AtomicBool, AtomicU64, Ordering},
        mpsc, Arc, Mutex,
    },
    thread,
    time::Duration,
};
use tauri::{AppHandle, Emitter, Manager, State, WebviewWindow};

const SCHEDULER_EVENT: &str = "harbor-scheduler";
const NODE_BINARY: &str = if cfg!(windows) { "node.exe" } else { "node" };

struct BridgeShared {
    pending: Mutex<HashMap<u64, mpsc::Sender<Value>>>,
    next_id: AtomicU64,
    aborts: Mutex<HashMap<String, Arc<AtomicBool>>>,
}

pub struct SchedulerBridge {
    child: Mutex<Child>,
    input: Mutex<ChildStdin>,
    shared: Arc<BridgeShared>,
}

impl Drop for SchedulerBridge {
    fn drop(&mut self) {
        if let Ok(mut child) = self.child.lock() {
            let _ = child.kill();
            let _ = child.wait();
        }
    }
}

#[derive(Default)]
pub struct SchedulerBridgeState(pub Mutex<Option<SchedulerBridge>>);

fn bridge_request(
    state: &State<'_, SchedulerBridgeState>,
    method: &str,
    params: Value,
) -> Result<Value, String> {
    let (rx, id) = {
        let guard = state.0.lock().map_err(|error| error.to_string())?;
        let bridge = guard.as_ref().ok_or("Планировщик недоступен.")?;
        let id = bridge.shared.next_id.fetch_add(1, Ordering::SeqCst) + 1;
        let (tx, rx) = mpsc::channel();
        bridge
            .shared
            .pending
            .lock()
            .map_err(|error| error.to_string())?
            .insert(id, tx);
        let line = format!(
            "{}\n",
            json!({ "id": id, "method": method, "params": params })
        );
        let write_result = bridge
            .input
            .lock()
            .map_err(|error| error.to_string())?
            .write_all(line.as_bytes());
        if let Err(error) = write_result {
            if let Ok(mut map) = bridge.shared.pending.lock() {
                map.remove(&id);
            }
            return Err(format!(
                "Не удалось отправить запрос планировщику: {error}"
            ));
        }
        (rx, id)
    };
    let response = rx
        .recv_timeout(Duration::from_secs(15))
        .map_err(|_| "Планировщик не ответил.".to_string())?;
    if let Ok(guard) = state.0.lock() {
        if let Some(bridge) = guard.as_ref() {
            if let Ok(mut map) = bridge.shared.pending.lock() {
                map.remove(&id);
            }
        }
    }
    if let Some(err) = response.get("error") {
        let message = err
            .get("message")
            .and_then(Value::as_str)
            .unwrap_or("Ошибка планировщика");
        return Err(message.to_string());
    }
    Ok(response.get("result").cloned().unwrap_or(Value::Null))
}

#[tauri::command]
pub fn scheduler_state(state: State<'_, SchedulerBridgeState>) -> Result<Value, String> {
    bridge_request(&state, "scheduler_state", json!({}))
}

#[tauri::command]
pub fn scheduler_describe(
    state: State<'_, SchedulerBridgeState>,
    schedule: String,
) -> Result<Value, String> {
    bridge_request(&state, "scheduler_describe", json!({ "schedule": schedule }))
}

#[tauri::command]
pub fn scheduler_save_task(
    state: State<'_, SchedulerBridgeState>,
    task: Value,
) -> Result<Value, String> {
    bridge_request(&state, "scheduler_save_task", json!({ "task": task }))
}

#[tauri::command]
pub fn scheduler_delete_task(
    state: State<'_, SchedulerBridgeState>,
    id: String,
) -> Result<Value, String> {
    bridge_request(&state, "scheduler_delete_task", json!({ "id": id }))
}

#[tauri::command]
pub fn scheduler_set_enabled(
    state: State<'_, SchedulerBridgeState>,
    id: String,
    enabled: bool,
) -> Result<Value, String> {
    bridge_request(
        &state,
        "scheduler_set_enabled",
        json!({ "id": id, "enabled": enabled }),
    )
}

#[tauri::command]
pub fn scheduler_run_now(
    state: State<'_, SchedulerBridgeState>,
    id: String,
) -> Result<Value, String> {
    bridge_request(&state, "scheduler_run_now", json!({ "id": id }))
}

#[tauri::command]
pub fn scheduler_stop_run(
    state: State<'_, SchedulerBridgeState>,
    run_id: String,
) -> Result<Value, String> {
    bridge_request(&state, "scheduler_stop_run", json!({ "runId": run_id }))
}

pub fn start_bridge(app: AppHandle, window: WebviewWindow, data: PathBuf) {
    let runtime = match crate::runtime_directory(&window) {
        Ok(runtime) => runtime,
        Err(error) => {
            eprintln!("scheduler: {error}");
            return;
        }
    };
    let script = runtime.join("schedulerBridge.js");
    if !script.is_file() {
        eprintln!("scheduler: missing {}", script.display());
        return;
    }
    let mut child = match Command::new(runtime.join(NODE_BINARY))
        .arg(&script)
        .arg("--data-dir")
        .arg(&data)
        .current_dir(&runtime)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::inherit())
        .spawn()
    {
        Ok(child) => child,
        Err(error) => {
            eprintln!("scheduler: failed to start bridge: {error}");
            return;
        }
    };
    let input = child.stdin.take().expect("piped scheduler bridge stdin");
    let output = child.stdout.take().expect("piped scheduler bridge stdout");
    let shared = Arc::new(BridgeShared {
        pending: Mutex::new(HashMap::new()),
        next_id: AtomicU64::new(0),
        aborts: Mutex::new(HashMap::new()),
    });
    let bridge = SchedulerBridge {
        child: Mutex::new(child),
        input: Mutex::new(input),
        shared: Arc::clone(&shared),
    };
    if let Ok(mut guard) = app.state::<SchedulerBridgeState>().0.lock() {
        *guard = Some(bridge);
    }
    let shared_reader = Arc::clone(&shared);
    thread::spawn(move || {
        for line in BufReader::new(output).lines().map_while(Result::ok) {
            let Ok(message) = serde_json::from_str::<Value>(&line) else {
                continue;
            };
            if message.get("id").is_some()
                && (message.get("result").is_some() || message.get("error").is_some())
            {
                if let Some(id) = message.get("id").and_then(Value::as_u64) {
                    let sender = shared_reader
                        .pending
                        .lock()
                        .ok()
                        .and_then(|mut map| map.remove(&id));
                    if let Some(tx) = sender {
                        let _ = tx.send(message);
                        continue;
                    }
                }
            }
            let event = message.get("event").and_then(Value::as_str).unwrap_or("");
            match event {
                "changed" => {
                    let payload = message.get("payload").cloned().unwrap_or(json!({}));
                    let _ = window.emit(SCHEDULER_EVENT, payload);
                }
                "trigger" => {
                    spawn_trigger(
                        app.clone(),
                        window.clone(),
                        Arc::clone(&shared_reader),
                        message,
                    );
                }
                "triggerAbort" => {
                    let task_id = message
                        .get("taskId")
                        .and_then(Value::as_str)
                        .unwrap_or("");
                    if let Ok(map) = shared_reader.aborts.lock() {
                        if let Some(flag) = map.get(task_id) {
                            flag.store(true, Ordering::SeqCst);
                        }
                    }
                }
                _ => {}
            }
        }
        if let Ok(mut map) = shared_reader.pending.lock() {
            map.clear();
        }
    });
}

fn spawn_trigger(
    app: AppHandle,
    window: WebviewWindow,
    shared: Arc<BridgeShared>,
    message: Value,
) {
    let request_id = message
        .get("requestId")
        .and_then(Value::as_u64)
        .unwrap_or(0);
    let task = message.get("task").cloned().unwrap_or(json!({}));
    let task_id = task
        .get("id")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();
    let abort = Arc::new(AtomicBool::new(false));
    if !task_id.is_empty() {
        if let Ok(mut map) = shared.aborts.lock() {
            map.insert(task_id.clone(), Arc::clone(&abort));
        }
    }
    thread::spawn(move || {
        let result = match execute_prompt_trigger(&window, &task, &abort) {
            Ok(value) => value,
            Err(error) => json!({ "ok": false, "error": error }),
        };
        if let Ok(guard) = app.state::<SchedulerBridgeState>().0.lock() {
            if let Some(bridge) = guard.as_ref() {
                if let Ok(mut input) = bridge.input.lock() {
                    let line = format!(
                        "{}\n",
                        json!({
                            "type": "triggerResult",
                            "requestId": request_id,
                            "result": result
                        })
                    );
                    let _ = input.write_all(line.as_bytes());
                    let _ = input.flush();
                }
            }
        }
        if !task_id.is_empty() {
            if let Ok(mut map) = shared.aborts.lock() {
                map.remove(&task_id);
            }
        }
    });
}

fn execute_prompt_trigger(
    window: &WebviewWindow,
    task: &Value,
    abort: &Arc<AtomicBool>,
) -> Result<Value, String> {
    let project = task
        .get("projectPath")
        .and_then(Value::as_str)
        .ok_or("Не указан проект задачи.")?;
    let action = task.get("action").ok_or("У задачи нет действия.")?;
    if action.get("type").and_then(Value::as_str) != Some("prompt") {
        return Err("Ожидалась задача типа prompt.".into());
    }
    let state = window.state::<crate::WorkspaceState>();
    let started = crate::start_workspace(
        window.clone(),
        state.inner(),
        PathBuf::from(project),
        true,
        false,
        false,
    )?;
    let canonical = started
        .get("path")
        .and_then(Value::as_str)
        .ok_or("Не удалось определить папку проекта.")?
        .to_string();
    let task_id = task
        .get("id")
        .and_then(Value::as_str)
        .unwrap_or("")
        .to_string();
    let new_chat = action.get("chatStrategy").and_then(Value::as_str) == Some("new-chat");
    let params = json!({
        "taskId": task_id,
        "taskName": task.get("name").cloned().unwrap_or(json!("")),
        "text": action.get("prompt").cloned().unwrap_or(json!("")),
        "model": action.get("model").cloned().unwrap_or(Value::Null),
        "agentMode": action.get("agentMode").cloned().unwrap_or(Value::Null),
        "reasoningEffort": action.get("reasoningEffort").cloned().unwrap_or(Value::Null),
        "chatId": if new_chat { Value::Null } else { task.get("chatId").cloned().unwrap_or(Value::Null) },
        "newChat": new_chat,
    });
    let timeout_ms = task
        .get("timeoutMs")
        .and_then(Value::as_u64)
        .unwrap_or(20 * 60_000);
    let result = crate::sidecar_request(
        window,
        &canonical,
        "scheduler.turn",
        params,
        Duration::from_millis(timeout_ms + 30_000),
        Some((abort, task_id)),
    )?;
    let ok = result.get("ok").and_then(Value::as_bool).unwrap_or(true);
    let text = result
        .get("assistantText")
        .and_then(Value::as_str)
        .unwrap_or("")
        .trim()
        .to_string();
    let mut out = json!({ "ok": ok });
    if !text.is_empty() {
        let short: String = text.chars().take(300).collect();
        out["summary"] = json!(short);
        out["output"] = json!(text);
    }
    if let Some(chat_id) = result.get("chatId") {
        if !chat_id.is_null() {
            out["chatId"] = chat_id.clone();
        }
    }
    if let Some(agent_id) = result.get("agentId") {
        if !agent_id.is_null() {
            out["agentId"] = agent_id.clone();
        }
    }
    if !ok {
        out["error"] = result
            .get("error")
            .cloned()
            .unwrap_or(json!("Ошибка выполнения задачи."));
    }
    Ok(out)
}
