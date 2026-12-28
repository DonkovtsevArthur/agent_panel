use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::{
    collections::HashMap,
    fs::{self, File, OpenOptions},
    io::{BufReader, ErrorKind},
    path::{Path, PathBuf},
};
#[cfg(unix)]
use std::os::unix::fs::OpenOptionsExt;

#[derive(Default, Deserialize, Serialize)]
pub struct Projects {
    pub active: Option<String>,
    pub folders: Vec<Project>,
}

#[derive(Deserialize, Serialize)]
pub struct Project {
    pub path: String,
    pub expanded: bool,
    /// Цвет папки в дереве проектов (`#rrggbb`). Пустой — папка без цвета
    /// (значение по умолчанию).
    #[serde(default)]
    pub color: String,
}

fn is_hex_color(color: &str) -> bool {
    color.len() == 7
        && color.starts_with('#')
        && color[1..].chars().all(|ch| ch.is_ascii_hexdigit())
}

impl Projects {
    pub fn load(data: &Path) -> Result<Self, String> {
        match File::open(data.join("projects.json")) {
            Ok(file) => serde_json::from_reader(BufReader::new(file))
                .map_err(|error| format!("Не удалось прочитать список проектов: {error}")),
            Err(error) if error.kind() == ErrorKind::NotFound => Ok(Self::default()),
            Err(error) => Err(format!("Не удалось открыть список проектов: {error}")),
        }
    }

    pub fn save(&self, data: &Path) -> Result<(), String> {
        let temp = data.join(format!("projects.{}.tmp", std::process::id()));
        let target = data.join("projects.json");
        let result = (|| {
            let mut options = OpenOptions::new();
            options.create(true).truncate(true).write(true);
            #[cfg(unix)]
            options.mode(0o600);
            let file = options.open(&temp)?;
            serde_json::to_writer(&file, self)?;
            file.sync_all()?;
            fs::rename(&temp, target)
        })();
        if result.is_err() {
            let _ = fs::remove_file(temp);
        }
        result.map_err(|error| format!("Не удалось сохранить список проектов: {error}"))
    }

    pub fn contains(&self, path: &str) -> bool {
        self.folders.iter().any(|folder| folder.path == path)
    }

    pub fn add(&mut self, path: &str, reveal: bool) {
        if let Some(folder) = self.folders.iter_mut().find(|folder| folder.path == path) {
            if reveal {
                folder.expanded = true;
            }
        } else {
            self.folders.push(Project {
                path: path.into(),
                expanded: true,
                color: String::new(),
            });
        }
    }

    pub fn activate(&mut self, path: &str, reveal: bool) {
        self.add(path, reveal);
        self.active = Some(path.into());
    }

    /// Убирает папку из списка проектов. Активный проект при этом
    /// сбрасывается, если убирали именно его.
    pub fn remove(&mut self, path: &str) -> Result<(), String> {
        let index = self
            .folders
            .iter()
            .position(|folder| folder.path == path)
            .ok_or("Этот проект не добавлен.")?;
        self.folders.remove(index);
        if self.active.as_deref() == Some(path) {
            self.active = None;
        }
        Ok(())
    }

    /// Переставляет папку на позицию `to_index` (итоговый индекс в списке).
    pub fn move_to(&mut self, path: &str, to_index: usize) -> Result<(), String> {
        let from = self
            .folders
            .iter()
            .position(|folder| folder.path == path)
            .ok_or("Этот проект не добавлен.")?;
        let folder = self.folders.remove(from);
        let target = to_index.min(self.folders.len());
        self.folders.insert(target, folder);
        Ok(())
    }

    /// Пустая строка сбрасывает цвет папки — папка снова без цвета.
    pub fn set_color(&mut self, path: &str, color: &str) -> Result<(), String> {
        if !color.is_empty() && !is_hex_color(color) {
            return Err("Недопустимый цвет папки.".into());
        }
        let folder = self
            .folders
            .iter_mut()
            .find(|folder| folder.path == path)
            .ok_or("Этот проект не добавлен.")?;
        folder.color = color.to_ascii_lowercase();
        Ok(())
    }
}

pub fn project_key(path: &str) -> String {
    format!("{:x}", Sha256::digest(path.as_bytes()))
}

pub fn session_path(data: &Path, path: &str) -> PathBuf {
    data.join("sessions")
        .join(format!("{}.json", project_key(path)))
}

#[derive(Deserialize)]
struct SavedSession {
    #[serde(default)]
    agents: Vec<SavedAgent>,
    #[serde(default)]
    chats: HashMap<String, SavedThread>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SavedAgent {
    id: String,
    name: String,
    chat_id: String,
    archived_at: Option<u64>,
    pinned_at: Option<u64>,
    #[serde(default)]
    created_at: u64,
    #[serde(default)]
    updated_at: u64,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SavedThread {
    archived_at: Option<u64>,
    title: Option<String>,
    #[serde(default)]
    created_at: u64,
    #[serde(default)]
    updated_at: u64,
    #[serde(default)]
    selected_model: Option<String>,
    #[serde(default)]
    selected_mode: Option<String>,
    #[serde(default)]
    worktree: Option<SavedWorktree>,
    #[serde(default)]
    ui_messages: Vec<SavedMessage>,
}

#[derive(Deserialize)]
struct SavedWorktree {
    #[serde(default)]
    path: Option<String>,
}

#[derive(Deserialize)]
struct SavedMessage {
    #[serde(default)]
    role: Option<String>,
    #[serde(default)]
    text: Option<String>,
}

#[derive(Serialize)]
pub struct SavedChat {
    id: String,
    name: String,
    pinned: bool,
    ts: u64,
    /// Модель чата (id) — для карточки при наведении в дереве проектов.
    model: String,
    /// Режим чата (agent / plan / ask / custom id).
    mode: String,
    /// Папка проекта: worktree-папка, если чат в отдельной ветке.
    folder: String,
    /// В чате ещё нет сообщений.
    empty: bool,
}

pub fn saved_chats(data: &Path, path: &str) -> Result<Vec<SavedChat>, String> {
    let session = match File::open(session_path(data, path)) {
        Ok(file) => serde_json::from_reader::<_, SavedSession>(BufReader::new(file))
            .map_err(|error| format!("Не удалось прочитать чаты проекта: {error}"))?,
        Err(error) if error.kind() == ErrorKind::NotFound => return Ok(Vec::new()),
        Err(error) => return Err(format!("Не удалось открыть чаты проекта: {error}")),
    };
    let mut chats: Vec<_> = session
        .agents
        .into_iter()
        .filter_map(|agent| {
            let thread = session.chats.get(&agent.chat_id)?;
            if agent.archived_at.unwrap_or(0) != 0 || thread.archived_at.unwrap_or(0) != 0 {
                return None;
            }
            // Свежесть чата — последняя активность (updatedAt), а не создание.
            let timestamp = [
                thread.updated_at,
                agent.updated_at,
                thread.created_at,
                agent.created_at,
            ]
            .into_iter()
            .find(|time| *time != 0)
            .unwrap_or(0);
            let name = if agent.name.contains("```") {
                thread.title.clone().unwrap_or(agent.name)
            } else {
                agent.name
            };
            let empty = !thread.ui_messages.iter().any(|message| {
                let role = message.role.as_deref().unwrap_or("");
                (role == "user" || role == "assistant")
                    && !message.text.as_deref().unwrap_or("").trim().is_empty()
            });
            let worktree_folder = thread
                .worktree
                .as_ref()
                .and_then(|worktree| worktree.path.as_deref())
                .and_then(|path| Path::new(path).file_name())
                .and_then(|name| name.to_str())
                .map(|name| name.to_string());
            let folder = worktree_folder.unwrap_or_else(|| {
                Path::new(path)
                    .file_name()
                    .and_then(|name| name.to_str())
                    .unwrap_or("")
                    .to_string()
            });
            let mode = thread
                .selected_mode
                .as_deref()
                .map(str::trim)
                .filter(|mode| !mode.is_empty())
                .unwrap_or("agent")
                .to_string();
            Some((
                timestamp,
                SavedChat {
                    id: agent.id,
                    name,
                    pinned: agent.pinned_at.unwrap_or(0) != 0,
                    ts: timestamp,
                    model: thread.selected_model.clone().unwrap_or_default(),
                    mode,
                    folder,
                    empty,
                },
            ))
        })
        .collect();
    chats.sort_by_key(|(timestamp, chat)| std::cmp::Reverse((chat.pinned, *timestamp)));
    Ok(chats.into_iter().map(|(_, chat)| chat).collect())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    struct TestData(PathBuf);

    impl TestData {
        fn new() -> Self {
            // Имя каталога должно быть уникальным и при параллельных тестах:
            // одних nanos на macOS не хватает, create_dir коллизию не переживает.
            static SERIAL: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
            let timestamp = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos();
            let serial = SERIAL.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
            let directory = std::env::temp_dir().join(format!(
                "harbor-projects-{}-{timestamp}-{serial}",
                std::process::id()
            ));
            fs::create_dir(&directory).unwrap();
            Self(directory)
        }
    }

    impl Drop for TestData {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn restores_active_project_and_each_expansion_state() {
        let data = TestData::new();
        let mut projects = Projects::load(&data.0).unwrap();
        projects.activate("/tmp/alpha", true);
        projects.activate("/tmp/beta", true);
        projects.folders[1].expanded = false;
        projects.activate("/tmp/beta", false);
        projects.save(&data.0).unwrap();

        let loaded = Projects::load(&data.0).unwrap();
        assert_eq!(loaded.active.as_deref(), Some("/tmp/beta"));
        assert_eq!(loaded.folders.len(), 2);
        assert!(loaded.folders[0].expanded);
        assert!(!loaded.folders[1].expanded);
    }

    #[test]
    fn adding_a_folder_keeps_the_current_project() {
        let data = TestData::new();
        let mut projects = Projects::default();
        projects.activate("/tmp/alpha", true);
        projects.add("/tmp/beta", true);
        projects.add("/tmp/beta", true);
        projects.save(&data.0).unwrap();
        let loaded = Projects::load(&data.0).unwrap();
        assert_eq!(loaded.active.as_deref(), Some("/tmp/alpha"));
        assert_eq!(loaded.folders.len(), 2);
        assert!(loaded.folders[1].expanded);
    }

    #[test]
    fn new_folders_stay_uncolored_and_keep_a_chosen_color() {
        let data = TestData::new();
        let mut projects = Projects::default();
        projects.activate("/tmp/alpha", true);
        projects.add("/tmp/beta", true);
        assert!(projects.folders.iter().all(|folder| folder.color.is_empty()));
        projects.set_color("/tmp/beta", "#3B82C4").unwrap();
        projects.save(&data.0).unwrap();

        let mut loaded = Projects::load(&data.0).unwrap();
        assert!(loaded.folders[0].color.is_empty());
        assert_eq!(loaded.folders[1].color, "#3b82c4");
        assert!(loaded.set_color("/tmp/beta", "red").is_err());
        assert!(loaded.set_color("/tmp/missing", "#3b82c4").is_err());
        loaded.set_color("/tmp/beta", "").unwrap();
        assert!(loaded.folders[1].color.is_empty());
    }

    #[test]
    fn removing_a_folder_drops_it_and_clears_only_a_removed_active_project() {
        let mut projects = Projects::default();
        projects.activate("/tmp/alpha", true);
        projects.add("/tmp/beta", true);
        projects.add("/tmp/gamma", true);

        projects.remove("/tmp/beta").unwrap();
        assert_eq!(projects.active.as_deref(), Some("/tmp/alpha"));
        assert!(projects.remove("/tmp/beta").is_err());

        projects.remove("/tmp/alpha").unwrap();
        assert_eq!(projects.active, None);
        assert_eq!(
            projects
                .folders
                .iter()
                .map(|folder| folder.path.as_str())
                .collect::<Vec<_>>(),
            ["/tmp/gamma"]
        );
    }

    #[test]
    fn moving_reorders_folders_and_clamps_the_index() {
        let mut projects = Projects::default();
        for path in ["/tmp/alpha", "/tmp/beta", "/tmp/gamma"] {
            projects.add(path, true);
        }

        projects.move_to("/tmp/gamma", 0).unwrap();
        assert_eq!(
            projects
                .folders
                .iter()
                .map(|folder| folder.path.as_str())
                .collect::<Vec<_>>(),
            ["/tmp/gamma", "/tmp/alpha", "/tmp/beta"]
        );

        projects.move_to("/tmp/gamma", 99).unwrap();
        assert_eq!(
            projects
                .folders
                .iter()
                .map(|folder| folder.path.as_str())
                .collect::<Vec<_>>(),
            ["/tmp/alpha", "/tmp/beta", "/tmp/gamma"]
        );
        assert!(projects.move_to("/tmp/missing", 0).is_err());
    }

    #[test]
    fn legacy_folders_without_color_load_uncolored() {
        let data = TestData::new();
        let legacy = json!({
            "active": "/tmp/alpha",
            "folders": [
                { "path": "/tmp/alpha", "expanded": true },
                { "path": "/tmp/beta", "expanded": false }
            ]
        });
        fs::write(data.0.join("projects.json"), legacy.to_string()).unwrap();

        let loaded = Projects::load(&data.0).unwrap();
        assert!(loaded.folders.iter().all(|folder| folder.color.is_empty()));
    }

    #[test]
    fn reads_only_open_chats_from_the_requested_folder() {
        let data = TestData::new();
        fs::create_dir(data.0.join("sessions")).unwrap();
        let session = json!({
            "agents": [
                { "id": "old", "chatId": "c1", "name": "Older" },
                { "id": "pinned", "chatId": "c2", "name": "Pinned", "pinnedAt": 3 },
                { "id": "archived", "chatId": "c3", "name": "Archived" },
                { "id": "missing", "chatId": "c4", "name": "Missing" }
            ],
            "chats": {
                "c1": { "createdAt": 2 },
                "c2": { "createdAt": 1 },
                "c3": { "archivedAt": 4 }
            }
        });
        fs::write(session_path(&data.0, "/tmp/alpha"), session.to_string()).unwrap();

        let chats = saved_chats(&data.0, "/tmp/alpha").unwrap();
        assert_eq!(
            chats
                .iter()
                .map(|chat| chat.id.as_str())
                .collect::<Vec<_>>(),
            ["pinned", "old"]
        );
        assert!(saved_chats(&data.0, "/tmp/beta").unwrap().is_empty());
    }

    #[test]
    fn sorts_open_chats_by_last_activity_with_pinned_first() {
        let data = TestData::new();
        fs::create_dir(data.0.join("sessions")).unwrap();
        let session = json!({
            "agents": [
                { "id": "older", "chatId": "c1", "name": "Older" },
                { "id": "newer", "chatId": "c2", "name": "Newer" },
                { "id": "pinned", "chatId": "c3", "name": "Pinned", "pinnedAt": 1 }
            ],
            "chats": {
                "c1": { "createdAt": 1, "updatedAt": 10 },
                "c2": { "createdAt": 2, "updatedAt": 30 },
                "c3": { "createdAt": 3, "updatedAt": 5 }
            }
        });
        fs::write(session_path(&data.0, "/tmp/alpha"), session.to_string()).unwrap();

        let chats = saved_chats(&data.0, "/tmp/alpha").unwrap();
        assert_eq!(
            chats
                .iter()
                .map(|chat| chat.id.as_str())
                .collect::<Vec<_>>(),
            ["pinned", "newer", "older"]
        );
    }
}
