//! Persistent Workline server connection store and Tauri IPC bridge commands/events.

use std::{
    fs,
    path::{Path, PathBuf},
    sync::{Arc, RwLock},
    time::Duration,
};

use serde::{Deserialize, Serialize};

const HTTP_TIMEOUT_SECS: u64 = 15;

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
pub struct WorklineConnectionConfig {
    pub base_url: String,
    pub token: String,
}

impl WorklineConnectionConfig {
    pub fn normalized(&self) -> Self {
        Self {
            base_url: normalize_workline_base_url(&self.base_url),
            token: self.token.trim().to_string(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, specta::Type)]
pub struct WorklineDataChangedPayload {
    pub source: String,
    pub tool_name: String,
    pub thread_id: Option<String>,
    pub task_id: Option<String>,
    pub timestamp_iso: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, specta::Type, tauri_specta::Event)]
pub struct WorklineDataChangedEvent(pub WorklineDataChangedPayload);

pub type WorklineWriteNotifier = Arc<dyn Fn(WorklineDataChangedPayload) + Send + Sync>;

/// Normalizes a Workline server base URL by trimming whitespace, stripping trailing `/`,
/// and stripping an accidental `/api/v1` suffix so desktop and web configs match.
pub fn normalize_workline_base_url(raw: &str) -> String {
    let trimmed = raw.trim().trim_end_matches('/');
    if trimmed.is_empty() {
        return String::new();
    }

    let suffix = "/api/v1";
    let without_api = if trimmed.len() >= suffix.len()
        && trimmed[trimmed.len() - suffix.len()..].eq_ignore_ascii_case(suffix)
    {
        trimmed[..trimmed.len() - suffix.len()].trim_end_matches('/')
    } else {
        trimmed
    };

    without_api.to_string()
}

/// Resolves `%LOCALAPPDATA%/KeelDesk/workline/connection.json` on Windows 11.
pub fn default_connection_config_path() -> PathBuf {
    if let Ok(local_app_data) = std::env::var("LOCALAPPDATA") {
        let trimmed = local_app_data.trim();
        if !trimmed.is_empty() {
            return PathBuf::from(trimmed)
                .join("KeelDesk")
                .join("workline")
                .join("connection.json");
        }
    }

    if let Ok(user_profile) = std::env::var("USERPROFILE") {
        let trimmed = user_profile.trim();
        if !trimmed.is_empty() {
            return PathBuf::from(trimmed)
                .join("AppData")
                .join("Local")
                .join("KeelDesk")
                .join("workline")
                .join("connection.json");
        }
    }

    std::env::temp_dir()
        .join("KeelDesk")
        .join("workline")
        .join("connection.json")
}

pub struct WorklineBridgeState {
    config_path: PathBuf,
    http_client: reqwest::Client,
    loopback_http_client: reqwest::Client,
    config: RwLock<WorklineConnectionConfig>,
    write_notifier: RwLock<Option<WorklineWriteNotifier>>,
}

impl WorklineBridgeState {
    pub fn new_default() -> Self {
        Self::with_config_path(default_connection_config_path())
    }

    pub fn with_config_path(config_path: impl Into<PathBuf>) -> Self {
        let config_path = config_path.into();
        let initial_config = load_config_from_disk(&config_path).unwrap_or_default();
        let user_agent = format!("keeldesk-workline/{}", env!("CARGO_PKG_VERSION"));

        let http_client = reqwest::Client::builder()
            .user_agent(user_agent.clone())
            .timeout(Duration::from_secs(HTTP_TIMEOUT_SECS))
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());

        let loopback_http_client = reqwest::Client::builder()
            .no_proxy()
            .user_agent(user_agent)
            .timeout(Duration::from_secs(HTTP_TIMEOUT_SECS))
            .build()
            .unwrap_or_else(|_| reqwest::Client::new());

        Self {
            config_path,
            http_client,
            loopback_http_client,
            config: RwLock::new(initial_config),
            write_notifier: RwLock::new(None),
        }
    }

    pub fn config_path(&self) -> &Path {
        &self.config_path
    }

    pub fn http_client(&self) -> &reqwest::Client {
        &self.http_client
    }

    pub fn client_for_url(&self, url: &reqwest::Url) -> &reqwest::Client {
        match url.host_str() {
            Some("127.0.0.1" | "localhost" | "::1" | "[::1]") => &self.loopback_http_client,
            _ => &self.http_client,
        }
    }

    pub fn get_connection(&self) -> Result<WorklineConnectionConfig, String> {
        let guard = self
            .config
            .read()
            .map_err(|_| "Workline connection store lock poisoned".to_string())?;
        Ok(guard.clone())
    }

    pub fn save_connection(
        &self,
        config: WorklineConnectionConfig,
    ) -> Result<WorklineConnectionConfig, String> {
        let normalized = config.normalized();

        if let Some(parent) = self.config_path.parent() {
            fs::create_dir_all(parent).map_err(|err| {
                format!(
                    "Failed to create Workline config directory '{}': {err}",
                    parent.display()
                )
            })?;
        }

        let serialized = serde_json::to_vec_pretty(&normalized)
            .map_err(|err| format!("Failed to serialize Workline connection config: {err}"))?;

        fs::write(&self.config_path, serialized).map_err(|err| {
            format!(
                "Failed to write Workline connection config '{}': {err}",
                self.config_path.display()
            )
        })?;

        let mut guard = self
            .config
            .write()
            .map_err(|_| "Workline connection store lock poisoned".to_string())?;
        *guard = normalized.clone();

        Ok(normalized)
    }

    pub fn set_write_notifier(&self, notifier: Option<WorklineWriteNotifier>) {
        if let Ok(mut guard) = self.write_notifier.write() {
            *guard = notifier;
        }
    }

    pub fn notify_data_changed(&self, payload: WorklineDataChangedPayload) {
        let notifier = self
            .write_notifier
            .read()
            .ok()
            .and_then(|guard| guard.clone());
        if let Some(cb) = notifier {
            cb(payload);
        }
    }
}

fn load_config_from_disk(path: &Path) -> Option<WorklineConnectionConfig> {
    let raw = fs::read(path).ok()?;
    let parsed: WorklineConnectionConfig = serde_json::from_slice(&raw).ok()?;
    Some(parsed.normalized())
}

#[tauri::command]
#[specta::specta]
pub fn get_workline_connection(
    state: tauri::State<'_, Arc<WorklineBridgeState>>,
) -> Result<WorklineConnectionConfig, String> {
    state.get_connection()
}

#[tauri::command]
#[specta::specta]
pub fn save_workline_connection(
    state: tauri::State<'_, Arc<WorklineBridgeState>>,
    config: WorklineConnectionConfig,
) -> Result<WorklineConnectionConfig, String> {
    state.save_connection(config)
}

#[cfg(test)]
mod tests {
    use std::sync::Mutex;
    use uuid::Uuid;

    use super::*;

    struct TempConfigDir {
        dir: PathBuf,
    }

    impl TempConfigDir {
        fn create() -> Self {
            let dir =
                std::env::temp_dir().join(format!("keeldesk-workline-bridge-{}", Uuid::new_v4()));
            fs::create_dir_all(&dir).expect("should create temp test directory");
            Self { dir }
        }

        fn config_file(&self) -> PathBuf {
            self.dir.join("nested").join("connection.json")
        }
    }

    impl Drop for TempConfigDir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.dir);
        }
    }

    #[test]
    fn bridge_state_persists_and_normalizes_connection_config_roundtrip() {
        let temp = TempConfigDir::create();
        let config_path = temp.config_file();

        let bridge = WorklineBridgeState::with_config_path(&config_path);
        assert_eq!(bridge.config_path(), config_path.as_path());
        assert_eq!(
            bridge.get_connection().expect("initial read succeeds"),
            WorklineConnectionConfig::default()
        );

        let saved = bridge
            .save_connection(WorklineConnectionConfig {
                base_url: "  http://127.0.0.1:8310///  ".to_string(),
                token: "  wl_secret_token_99  ".to_string(),
            })
            .expect("save_connection should persist normalized config");

        assert_eq!(
            saved,
            WorklineConnectionConfig {
                base_url: "http://127.0.0.1:8310".to_string(),
                token: "wl_secret_token_99".to_string(),
            }
        );
        assert!(config_path.is_file());

        // Reloading from disk into a fresh state preserves normalized base_url and token.
        let reloaded = WorklineBridgeState::with_config_path(&config_path);
        assert_eq!(
            reloaded.get_connection().expect("reloaded read succeeds"),
            saved
        );

        // Saving with accidental `/api/v1/` suffix also normalizes cleanly.
        let saved_api_suffix = reloaded
            .save_connection(WorklineConnectionConfig {
                base_url: " https://workline.example.com/api/v1/ ".to_string(),
                token: "  next_token  ".to_string(),
            })
            .expect("save_connection with /api/v1 suffix succeeds");
        assert_eq!(saved_api_suffix.base_url, "https://workline.example.com");
        assert_eq!(saved_api_suffix.token, "next_token");
    }

    #[test]
    fn write_notifier_emits_workline_data_changed_payload() {
        let temp = TempConfigDir::create();
        let bridge = WorklineBridgeState::with_config_path(temp.config_file());
        let captured: Arc<Mutex<Vec<WorklineDataChangedPayload>>> =
            Arc::new(Mutex::new(Vec::new()));

        let sink = Arc::clone(&captured);
        bridge.set_write_notifier(Some(Arc::new(move |payload| {
            sink.lock().unwrap().push(payload);
        })));

        let expected = WorklineDataChangedPayload {
            source: "mcp".to_string(),
            tool_name: "workline_upsert_task".to_string(),
            thread_id: Some("thr-1".to_string()),
            task_id: Some("tsk-1".to_string()),
            timestamp_iso: "2026-11-28T10:00:00Z".to_string(),
        };
        bridge.notify_data_changed(expected.clone());

        let events = captured.lock().unwrap();
        assert_eq!(events.len(), 1);
        assert_eq!(events[0], expected);
    }
}
