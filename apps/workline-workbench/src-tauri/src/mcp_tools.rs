//! Embedded KeelDesk Workline MCP server configuration and the 3 `Safe` tools:
//! - `workline_overview`
//! - `workline_get_thread`
//! - `workline_upsert_task`

use std::sync::Arc;

use chrono::Utc;
use keeldesk_core::{KeelConfig, KeelToolRegistry, ToolSafetyTier};
use reqwest::{header, Method, StatusCode, Url};
use rmcp::{
    handler::server::{tool::schema_for_type, wrapper::Parameters},
    model::Tool,
    ErrorData as McpError, Json,
};
use serde::{de::DeserializeOwned, Deserialize, Serialize};
use uuid::Uuid;
use workline_types::{
    CreateTaskRequest, Subtask, Task, TaskStatus, Thread, ThreadDetailResponse, ThreadMode,
    ThreadScope, TodayOverviewResponse, UpdateTaskRequest,
};

use crate::bridge::{WorklineBridgeState, WorklineConnectionConfig, WorklineDataChangedPayload};

pub const DEFAULT_WORKLINE_MCP_PORT: u16 = 19528;
pub const WORKLINE_MCP_PORT_ENV: &str = "WORKLINE_MCP_PORT";
pub const WORKLINE_MCP_INSTRUCTIONS: &str = "KeelDesk Workline local desktop MCP server. Read daily overview (`workline_overview`), inspect thread rules/milestones (`workline_get_thread`), and create or update tasks/subtasks (`workline_upsert_task`). Physical deletion is intentionally unavailable.";

pub const WORKLINE_OVERVIEW_TOOL_NAME: &str = "workline_overview";
pub const WORKLINE_GET_THREAD_TOOL_NAME: &str = "workline_get_thread";
pub const WORKLINE_UPSERT_TASK_TOOL_NAME: &str = "workline_upsert_task";

pub fn build_workline_keel_config() -> KeelConfig {
    let port = std::env::var(WORKLINE_MCP_PORT_ENV)
        .ok()
        .and_then(|val| val.trim().parse::<u16>().ok())
        .filter(|&p| p > 0)
        .unwrap_or(DEFAULT_WORKLINE_MCP_PORT);

    KeelConfig::default()
        .with_port(port)
        .with_server_name("keeldesk-workline")
        .with_instructions(WORKLINE_MCP_INSTRUCTIONS)
        .with_builtin_ping(false)
}

#[derive(Debug, Clone, Default, Deserialize, schemars::JsonSchema)]
pub struct WorklineOverviewParams {
    /// Optional local calendar date (`YYYY-MM-DD`) overriding server today calculation.
    #[serde(default)]
    pub today: Option<String>,
    /// Optional scope filter (`work` or `life`).
    #[serde(default)]
    pub scope: Option<ThreadScope>,
    /// Optional case-insensitive search query across tasks, threads, and recent notes.
    #[serde(default)]
    pub q: Option<String>,
    /// Optional maximum number of recent notes to include.
    #[serde(default)]
    pub recent_notes_limit: Option<u32>,
}

#[derive(Debug, Clone, Default, Deserialize, schemars::JsonSchema)]
pub struct WorklineGetThreadParams {
    /// Thread UUID. Optional when `thread_name` is provided.
    #[serde(default)]
    pub thread_id: Option<String>,
    /// Thread name lookup (exact match first, then case-insensitive substring match) when `thread_id` is omitted.
    #[serde(default)]
    pub thread_name: Option<String>,
    /// Optional inclusive start date (`YYYY-MM-DD`) filtering `completed_tasks`.
    #[serde(default)]
    pub completed_from: Option<String>,
    /// Optional inclusive end date (`YYYY-MM-DD`) filtering `completed_tasks`.
    #[serde(default)]
    pub completed_to: Option<String>,
    /// When `true`, includes archived notes attached to this thread.
    #[serde(default)]
    pub include_archived_notes: Option<bool>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, schemars::JsonSchema)]
pub struct McpSubtaskInput {
    /// Optional stable subtask ID; generated automatically when omitted or blank.
    #[serde(default)]
    pub id: Option<String>,
    /// Actionable checklist item text.
    pub text: String,
    /// Whether this subtask is completed.
    #[serde(default)]
    pub done: bool,
}

impl McpSubtaskInput {
    fn into_subtask(self) -> Subtask {
        let id = self
            .id
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(ToOwned::to_owned)
            .unwrap_or_else(|| format!("st_{}", Uuid::new_v4().simple()));

        Subtask {
            id,
            text: self.text.trim().to_string(),
            done: self.done,
        }
    }
}

#[derive(Debug, Clone, Default, Deserialize, schemars::JsonSchema)]
pub struct WorklineUpsertTaskParams {
    /// Existing task UUID to update (`PATCH /api/v1/tasks/{task_id}`). Omit to create a new task (`POST /api/v1/tasks`).
    #[serde(default)]
    pub task_id: Option<String>,
    /// Target thread UUID (required on create unless `thread_name` is provided; optional on update to move task).
    #[serde(default)]
    pub thread_id: Option<String>,
    /// Target thread name resolved via `GET /api/v1/threads` when creating or moving a task.
    #[serde(default)]
    pub thread_name: Option<String>,
    /// Task title (required when creating a new task; optional when updating).
    #[serde(default)]
    pub title: Option<String>,
    /// Task status (`todo`, `doing`, `waiting`, or `done`).
    #[serde(default)]
    pub status: Option<TaskStatus>,
    /// Waiting context note (used especially when `status` is `waiting`).
    #[serde(default)]
    pub waiting_note: Option<String>,
    /// Full replacement subtask checklist.
    #[serde(default)]
    pub subtasks: Option<Vec<McpSubtaskInput>>,
    /// Optional 0-based subtask index helper: flips `subtasks[idx].done` on an existing task when `subtasks` is omitted.
    #[serde(default)]
    pub toggle_subtask_index: Option<usize>,
    /// Optional explicit sort order.
    #[serde(default)]
    pub sort_order: Option<i32>,
}

pub fn register_workline_tools(registry: &mut KeelToolRegistry, bridge: Arc<WorklineBridgeState>) {
    let overview_bridge = Arc::clone(&bridge);
    registry.register_route(
        "workline",
        ToolSafetyTier::Safe,
        (
            Tool::new(
                WORKLINE_OVERVIEW_TOOL_NAME,
                "Read the Workline daily overview (doing, todo, waiting tasks with days waited, due paused threads, recent notes, and active threads).",
                schema_for_type::<WorklineOverviewParams>(),
            ),
            move |Parameters(params): Parameters<WorklineOverviewParams>| {
                let state = Arc::clone(&overview_bridge);
                async move { execute_workline_overview(&state, params).await }
            },
        ),
    );

    let thread_bridge = Arc::clone(&bridge);
    registry.register_route(
        "workline",
        ToolSafetyTier::Safe,
        (
            Tool::new(
                WORKLINE_GET_THREAD_TOOL_NAME,
                "Inspect a single Workline thread's pinned Markdown rules, milestones, open tasks, and completed tasks by `thread_id` or `thread_name`.",
                schema_for_type::<WorklineGetThreadParams>(),
            ),
            move |Parameters(params): Parameters<WorklineGetThreadParams>| {
                let state = Arc::clone(&thread_bridge);
                async move { execute_workline_get_thread(&state, params).await }
            },
        ),
    );

    let upsert_bridge = bridge;
    registry.register_route(
        "workline",
        ToolSafetyTier::Safe,
        (
            Tool::new(
                WORKLINE_UPSERT_TASK_TOOL_NAME,
                "Create a new Workline task or update an existing task's status, waiting note, thread, or subtasks (`toggle_subtask_index` supported). Physical deletion is unavailable.",
                schema_for_type::<WorklineUpsertTaskParams>(),
            ),
            move |Parameters(params): Parameters<WorklineUpsertTaskParams>| {
                let state = Arc::clone(&upsert_bridge);
                async move { execute_workline_upsert_task(&state, params).await }
            },
        ),
    );
}

fn non_empty_trimmed(opt: Option<&str>) -> Option<&str> {
    opt.map(str::trim).filter(|s| !s.is_empty())
}

fn scope_query_str(scope: ThreadScope) -> &'static str {
    match scope {
        ThreadScope::Work => "work",
        ThreadScope::Life => "life",
    }
}

fn validated_connection(bridge: &WorklineBridgeState) -> Result<(Url, String), McpError> {
    let WorklineConnectionConfig { base_url, token } = bridge
        .get_connection()
        .map_err(|err| McpError::internal_error(err, None))?;

    let normalized_base = base_url.trim().trim_end_matches('/');
    if normalized_base.is_empty() {
        return Err(McpError::invalid_params(
            "Workline server `base_url` is not configured in KeelDesk Workline connection settings.",
            None,
        ));
    }

    let trimmed_token = token.trim();
    if trimmed_token.is_empty() {
        return Err(McpError::invalid_params(
            "Workline Bearer `token` is not configured in KeelDesk Workline connection settings.",
            None,
        ));
    }

    let parsed_base = Url::parse(normalized_base).map_err(|err| {
        McpError::invalid_params(
            format!("Invalid Workline `base_url` '{normalized_base}': {err}"),
            None,
        )
    })?;

    match parsed_base.scheme() {
        "http" | "https" => {}
        other => {
            return Err(McpError::invalid_params(
                format!(
                    "Unsupported Workline `base_url` scheme '{other}' (expected http or https)."
                ),
                None,
            ));
        }
    }

    Ok((parsed_base, trimmed_token.to_string()))
}

fn build_api_url(base: &Url, api_path: &str, query: &[(&str, String)]) -> Result<Url, McpError> {
    let base_str = base.as_str().trim_end_matches('/');
    let rel_path = api_path.trim_start_matches('/');
    let mut url = Url::parse(&format!("{base_str}/{rel_path}")).map_err(|err| {
        McpError::internal_error(format!("Failed to construct Workline API URL: {err}"), None)
    })?;

    if !query.is_empty() {
        let mut pairs = url.query_pairs_mut();
        for (key, val) in query {
            pairs.append_pair(key, val);
        }
    }

    Ok(url)
}

fn extract_api_error_message(status: StatusCode, bytes: &[u8]) -> String {
    if let Ok(val) = serde_json::from_slice::<serde_json::Value>(bytes) {
        if let Some(err_str) = val
            .get("error")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            return err_str.to_string();
        }
        if let Some(msg_str) = val
            .get("message")
            .and_then(|v| v.as_str())
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            return msg_str.to_string();
        }
    }

    let raw_text = String::from_utf8_lossy(bytes);
    let trimmed = raw_text.trim();
    if !trimmed.is_empty() {
        trimmed.to_string()
    } else {
        format!("HTTP {}", status.as_u16())
    }
}

async fn send_workline_json<Res, Body>(
    bridge: &WorklineBridgeState,
    method: Method,
    api_path: &str,
    query: &[(&str, String)],
    body: Option<&Body>,
) -> Result<Res, McpError>
where
    Res: DeserializeOwned,
    Body: Serialize + ?Sized,
{
    let (base_url, token) = validated_connection(bridge)?;
    let url = build_api_url(&base_url, api_path, query)?;
    let client = bridge.client_for_url(&url);

    let mut request = client
        .request(method.clone(), url.clone())
        .header(header::AUTHORIZATION, format!("Bearer {token}"))
        .header(header::ACCEPT, "application/json");

    if let Some(payload) = body {
        let encoded = serde_json::to_vec(payload).map_err(|err| {
            McpError::internal_error(
                format!("Failed to serialize JSON request body: {err}"),
                None,
            )
        })?;
        request = request
            .header(header::CONTENT_TYPE, "application/json")
            .body(encoded);
    }

    let response = request.send().await.map_err(|err| {
        McpError::internal_error(
            format!("Workline HTTP {} {} failed: {err}", method.as_str(), url),
            None,
        )
    })?;

    let status = response.status();
    let bytes = response.bytes().await.map_err(|err| {
        McpError::internal_error(
            format!("Failed reading Workline HTTP response body: {err}"),
            None,
        )
    })?;

    if !status.is_success() {
        let detail = extract_api_error_message(status, &bytes);
        let formatted = format!(
            "Workline API {} {} ({}): {}",
            method.as_str(),
            api_path,
            status.as_u16(),
            detail
        );
        return Err(match status {
            StatusCode::BAD_REQUEST | StatusCode::NOT_FOUND | StatusCode::UNPROCESSABLE_ENTITY => {
                McpError::invalid_params(formatted, None)
            }
            StatusCode::UNAUTHORIZED | StatusCode::FORBIDDEN => {
                McpError::invalid_request(formatted, None)
            }
            _ => McpError::internal_error(formatted, None),
        });
    }

    serde_json::from_slice::<Res>(&bytes).map_err(|err| {
        McpError::internal_error(
            format!("Failed to parse Workline API response from {api_path}: {err}"),
            None,
        )
    })
}

async fn resolve_thread_id(
    bridge: &WorklineBridgeState,
    thread_id: Option<&str>,
    thread_name: Option<&str>,
) -> Result<Uuid, McpError> {
    if let Some(raw_id) = non_empty_trimmed(thread_id) {
        return Uuid::parse_str(raw_id).map_err(|err| {
            McpError::invalid_params(format!("Invalid `thread_id` UUID '{raw_id}': {err}"), None)
        });
    }

    let query_name = non_empty_trimmed(thread_name).ok_or_else(|| {
        McpError::invalid_params(
            "Either `thread_id` or `thread_name` must be provided.",
            None,
        )
    })?;

    let threads: Vec<Thread> =
        send_workline_json::<Vec<Thread>, ()>(bridge, Method::GET, "/api/v1/threads", &[], None)
            .await?;

    // 1. Exact case-sensitive name match
    if let Some(exact) = threads.iter().find(|t| t.name.trim() == query_name) {
        return Ok(exact.id);
    }

    // 2. Exact case-insensitive name match
    let query_lower = query_name.to_lowercase();
    if let Some(ci_exact) = threads
        .iter()
        .find(|t| t.name.trim().to_lowercase() == query_lower)
    {
        return Ok(ci_exact.id);
    }

    // 3. Case-insensitive substring match (prefer non-archived threads when unambiguous)
    let substring_matches: Vec<&Thread> = threads
        .iter()
        .filter(|t| t.name.to_lowercase().contains(&query_lower))
        .collect();

    match substring_matches.as_slice() {
        [] => Err(McpError::invalid_params(
            format!("No Workline thread matched `thread_name` '{query_name}'."),
            None,
        )),
        [single] => Ok(single.id),
        many => {
            let non_archived: Vec<&&Thread> = many
                .iter()
                .filter(|t| t.mode != ThreadMode::Archived)
                .collect();
            if non_archived.len() == 1 {
                return Ok(non_archived[0].id);
            }
            let candidates = many
                .iter()
                .map(|t| format!("{} ({})", t.name, t.id))
                .collect::<Vec<_>>()
                .join(", ");
            Err(McpError::invalid_params(
                format!(
                    "Ambiguous `thread_name` '{query_name}'; matched multiple threads: {candidates}. Specify `thread_id` or a more specific name."
                ),
                None,
            ))
        }
    }
}

async fn execute_workline_overview(
    bridge: &WorklineBridgeState,
    params: WorklineOverviewParams,
) -> Result<Json<TodayOverviewResponse>, McpError> {
    let mut query: Vec<(&str, String)> = Vec::new();
    if let Some(today) = non_empty_trimmed(params.today.as_deref()) {
        query.push(("today", today.to_string()));
    }
    if let Some(scope) = params.scope {
        query.push(("scope", scope_query_str(scope).to_string()));
    }
    if let Some(q) = non_empty_trimmed(params.q.as_deref()) {
        query.push(("q", q.to_string()));
    }
    if let Some(limit) = params.recent_notes_limit {
        query.push(("recent_notes_limit", limit.to_string()));
    }

    let overview: TodayOverviewResponse = send_workline_json::<TodayOverviewResponse, ()>(
        bridge,
        Method::GET,
        "/api/v1/overview",
        &query,
        None,
    )
    .await?;

    Ok(Json(overview))
}

async fn execute_workline_get_thread(
    bridge: &WorklineBridgeState,
    params: WorklineGetThreadParams,
) -> Result<Json<ThreadDetailResponse>, McpError> {
    let thread_uuid = resolve_thread_id(
        bridge,
        params.thread_id.as_deref(),
        params.thread_name.as_deref(),
    )
    .await?;

    let mut query: Vec<(&str, String)> = Vec::new();
    if let Some(from) = non_empty_trimmed(params.completed_from.as_deref()) {
        query.push(("completed_from", from.to_string()));
    }
    if let Some(to) = non_empty_trimmed(params.completed_to.as_deref()) {
        query.push(("completed_to", to.to_string()));
    }
    if let Some(include_archived) = params.include_archived_notes {
        query.push(("include_archived_notes", include_archived.to_string()));
    }

    let path = format!("/api/v1/threads/{thread_uuid}");
    let detail: ThreadDetailResponse =
        send_workline_json::<ThreadDetailResponse, ()>(bridge, Method::GET, &path, &query, None)
            .await?;

    Ok(Json(detail))
}

async fn fetch_existing_task_for_toggle(
    bridge: &WorklineBridgeState,
    task_uuid: Uuid,
    hinted_thread_id: Option<Uuid>,
) -> Result<Task, McpError> {
    if let Some(tid) = hinted_thread_id {
        let scoped_tasks: Vec<Task> = send_workline_json::<Vec<Task>, ()>(
            bridge,
            Method::GET,
            "/api/v1/tasks",
            &[
                ("thread_id", tid.to_string()),
                ("include_done", "true".to_string()),
            ],
            None,
        )
        .await?;
        if let Some(found) = scoped_tasks.into_iter().find(|t| t.id == task_uuid) {
            return Ok(found);
        }
    }

    let all_tasks: Vec<Task> = send_workline_json::<Vec<Task>, ()>(
        bridge,
        Method::GET,
        "/api/v1/tasks",
        &[("include_done", "true".to_string())],
        None,
    )
    .await?;

    all_tasks
        .into_iter()
        .find(|t| t.id == task_uuid)
        .ok_or_else(|| {
            McpError::invalid_params(format!("Workline task '{task_uuid}' was not found."), None)
        })
}

async fn execute_workline_upsert_task(
    bridge: &WorklineBridgeState,
    params: WorklineUpsertTaskParams,
) -> Result<Json<Task>, McpError> {
    if let Some(raw_task_id) = non_empty_trimmed(params.task_id.as_deref()) {
        let task_uuid = Uuid::parse_str(raw_task_id).map_err(|err| {
            McpError::invalid_params(
                format!("Invalid `task_id` UUID '{raw_task_id}': {err}"),
                None,
            )
        })?;

        let target_thread_id = if non_empty_trimmed(params.thread_id.as_deref()).is_some()
            || non_empty_trimmed(params.thread_name.as_deref()).is_some()
        {
            Some(
                resolve_thread_id(
                    bridge,
                    params.thread_id.as_deref(),
                    params.thread_name.as_deref(),
                )
                .await?,
            )
        } else {
            None
        };

        let resolved_subtasks: Option<Vec<Subtask>> = match (
            params.subtasks,
            params.toggle_subtask_index,
        ) {
            (Some(_), Some(_)) => {
                return Err(McpError::invalid_params(
                    "Provide either `subtasks` or `toggle_subtask_index`, not both.",
                    None,
                ));
            }
            (Some(items), None) => Some(
                items
                    .into_iter()
                    .map(McpSubtaskInput::into_subtask)
                    .collect(),
            ),
            (None, Some(toggle_idx)) => {
                let existing =
                    fetch_existing_task_for_toggle(bridge, task_uuid, target_thread_id).await?;
                let total = existing.subtasks.len();
                if toggle_idx >= total {
                    return Err(McpError::invalid_params(
                        format!(
                            "`toggle_subtask_index` {toggle_idx} is out of bounds for task '{task_uuid}' (has {total} subtasks)."
                        ),
                        None,
                    ));
                }
                let mut next_subtasks = existing.subtasks;
                next_subtasks[toggle_idx].done = !next_subtasks[toggle_idx].done;
                Some(next_subtasks)
            }
            (None, None) => None,
        };

        let title = match params.title {
            Some(raw_title) => {
                let trimmed = raw_title.trim().to_string();
                if trimmed.is_empty() {
                    return Err(McpError::invalid_params(
                        "`title` cannot be blank when updating a task.",
                        None,
                    ));
                }
                Some(trimmed)
            }
            None => None,
        };

        let update_req = UpdateTaskRequest {
            thread_id: target_thread_id,
            title,
            status: params.status,
            waiting_note: params.waiting_note,
            subtasks: resolved_subtasks,
            sort_order: params.sort_order,
        };

        let path = format!("/api/v1/tasks/{task_uuid}");
        let updated: Task =
            send_workline_json(bridge, Method::PATCH, &path, &[], Some(&update_req)).await?;

        bridge.notify_data_changed(WorklineDataChangedPayload {
            source: "mcp".to_string(),
            tool_name: WORKLINE_UPSERT_TASK_TOOL_NAME.to_string(),
            thread_id: Some(updated.thread_id.to_string()),
            task_id: Some(updated.id.to_string()),
            timestamp_iso: Utc::now().to_rfc3339(),
        });

        Ok(Json(updated))
    } else {
        if params.toggle_subtask_index.is_some() {
            return Err(McpError::invalid_params(
                "`toggle_subtask_index` can only be used when updating an existing task (`task_id` required).",
                None,
            ));
        }

        let title = non_empty_trimmed(params.title.as_deref())
            .ok_or_else(|| {
                McpError::invalid_params("`title` is required when creating a new task.", None)
            })?
            .to_string();

        let thread_uuid = resolve_thread_id(
            bridge,
            params.thread_id.as_deref(),
            params.thread_name.as_deref(),
        )
        .await?;

        let subtasks = params.subtasks.map(|items| {
            items
                .into_iter()
                .map(McpSubtaskInput::into_subtask)
                .collect()
        });

        let create_req = CreateTaskRequest {
            thread_id: thread_uuid,
            title,
            status: params.status,
            waiting_note: params.waiting_note,
            subtasks,
            sort_order: params.sort_order,
        };

        let created: Task = send_workline_json(
            bridge,
            Method::POST,
            "/api/v1/tasks",
            &[],
            Some(&create_req),
        )
        .await?;

        bridge.notify_data_changed(WorklineDataChangedPayload {
            source: "mcp".to_string(),
            tool_name: WORKLINE_UPSERT_TASK_TOOL_NAME.to_string(),
            thread_id: Some(created.thread_id.to_string()),
            task_id: Some(created.id.to_string()),
            timestamp_iso: Utc::now().to_rfc3339(),
        });

        Ok(Json(created))
    }
}

#[cfg(test)]
mod tests {
    use std::{path::PathBuf, sync::Arc, time::Duration};

    use keeldesk_core::{KeelRuntime, KeelServerStatus, KeelToolRegistry, ToolSafetyTier};
    use rmcp::{
        model::{CallToolRequestParams, JsonObject},
        transport::{
            streamable_http_client::StreamableHttpClientTransportConfig,
            StreamableHttpClientTransport,
        },
        ServiceExt,
    };
    use serde_json::json;
    use tokio::sync::mpsc;
    use workline_server::{
        build_app_router, AnyWorklineStore, InMemoryWorklineStore, WorklineStore,
    };
    use workline_types::{CreateNoteRequest, CreateThreadRequest, Milestone};

    use super::*;

    const TEST_API_TOKEN: &str = "wl_mcp_live_integration_token";

    struct TempBridgeConfig {
        dir: PathBuf,
    }

    impl TempBridgeConfig {
        fn create() -> Self {
            let dir =
                std::env::temp_dir().join(format!("keeldesk-workline-mcp-test-{}", Uuid::new_v4()));
            std::fs::create_dir_all(&dir).expect("create temp test dir");
            Self { dir }
        }

        fn path(&self) -> PathBuf {
            self.dir.join("connection.json")
        }
    }

    impl Drop for TempBridgeConfig {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.dir);
        }
    }

    fn json_args(value: serde_json::Value) -> JsonObject {
        match value {
            serde_json::Value::Object(map) => map,
            _ => panic!("expected JSON object for tool arguments"),
        }
    }

    #[tokio::test]
    async fn workline_http_mcp_server_exposes_exact_three_safe_tools_and_executes_live_workflows() {
        // 1. Verify default Workline MCP configuration contract (`http://127.0.0.1:19528/mcp`, no builtin ping).
        let base_config = build_workline_keel_config();
        assert_eq!(
            base_config.format_endpoint(DEFAULT_WORKLINE_MCP_PORT),
            "http://127.0.0.1:19528/mcp"
        );
        assert_eq!(base_config.server_name, "keeldesk-workline");
        assert_eq!(base_config.instructions, WORKLINE_MCP_INSTRUCTIONS);
        assert!(!base_config.include_builtin_ping);

        // 2. Spin up a real `workline-server` HTTP router backed by `InMemoryWorklineStore`.
        let store = InMemoryWorklineStore::new();
        let seeded_thread = store
            .create_thread(CreateThreadRequest {
                name: "KeelDesk Workline Release".to_string(),
                scope: Some(ThreadScope::Work),
                mode: Some(ThreadMode::Active),
                pinned_doc: Some(
                    "# Release Rules\n\nNever expose physical delete tools.".to_string(),
                ),
                milestones: Some(vec![Milestone {
                    id: "ms_step3b".to_string(),
                    title: "Ship Tauri MCP Spine".to_string(),
                    done: false,
                    is_current: true,
                }]),
                pause_note: None,
                next_review_date: None,
                sort_order: Some(1),
            })
            .await
            .expect("seed thread");

        store
            .create_note(CreateNoteRequest {
                content: "Verify Streamable HTTP MCP round-trip on Windows 11".to_string(),
                thread_id: Some(seeded_thread.id),
                is_pinned: Some(true),
            })
            .await
            .expect("seed note");

        let api_router = build_app_router(AnyWorklineStore::Memory(store), TEST_API_TOKEN, None);
        let api_listener = tokio::net::TcpListener::bind("127.0.0.1:0")
            .await
            .expect("bind local workline-server listener");
        let api_addr = api_listener
            .local_addr()
            .expect("workline-server local_addr");
        let (api_shutdown_tx, api_shutdown_rx) = tokio::sync::oneshot::channel::<()>();
        let api_server_handle = tokio::spawn(async move {
            let _ = axum::serve(api_listener, api_router)
                .with_graceful_shutdown(async move {
                    let _ = api_shutdown_rx.await;
                })
                .await;
        });

        // 3. Configure `WorklineBridgeState` and attach write-event channel.
        let temp_cfg = TempBridgeConfig::create();
        let bridge = Arc::new(WorklineBridgeState::with_config_path(temp_cfg.path()));
        bridge
            .save_connection(WorklineConnectionConfig {
                base_url: format!("http://{api_addr}/"),
                token: TEST_API_TOKEN.to_string(),
            })
            .expect("save test workline connection");

        let (event_tx, mut event_rx) = mpsc::unbounded_channel::<WorklineDataChangedPayload>();
        bridge.set_write_notifier(Some(Arc::new(move |payload| {
            let _ = event_tx.send(payload);
        })));

        // 4. Register Workline tools and start `KeelRuntime::start_headless` on `127.0.0.1:19528`
        //    (falling back to port `0` only if `19528` is already occupied by another process).
        let mut registry = KeelToolRegistry::new();
        register_workline_tools(&mut registry, Arc::clone(&bridge));

        let preferred_config = build_workline_keel_config().with_port(DEFAULT_WORKLINE_MCP_PORT);
        let mut runtime = KeelRuntime::start_headless(preferred_config, registry.clone());
        let mut snap = runtime.wait_until_ready(Duration::from_secs(3)).await;
        if snap.status != KeelServerStatus::Running {
            runtime.shutdown();
            let fallback_config = build_workline_keel_config().with_port(0);
            runtime = KeelRuntime::start_headless(fallback_config, registry);
            snap = runtime.wait_until_ready(Duration::from_secs(3)).await;
        }
        assert_eq!(
            snap.status,
            KeelServerStatus::Running,
            "KeelRuntime failed to start: {:?}",
            snap.error_message
        );

        // Verify runtime snapshot tools metadata: strictly 3 `Safe` tools, zero delete/remove/drop tools.
        assert_eq!(snap.tools.len(), 3);
        let descriptor_names: Vec<&str> = snap.tools.iter().map(|d| d.name.as_str()).collect();
        assert_eq!(
            descriptor_names,
            vec![
                "workline_overview",
                "workline_get_thread",
                "workline_upsert_task",
            ]
        );
        for desc in &snap.tools {
            assert_eq!(desc.source, "workline");
            assert_eq!(desc.safety, ToolSafetyTier::Safe);
            let lower = desc.name.to_lowercase();
            assert!(!lower.contains("delete"));
            assert!(!lower.contains("remove"));
            assert!(!lower.contains("drop"));
        }

        // 5. Connect a real `rmcp` Streamable HTTP client to `/mcp`.
        let mcp_http = reqwest::Client::builder()
            .no_proxy()
            .user_agent("workline-mcp-integration-test/0.1.0")
            .timeout(Duration::from_secs(5))
            .build()
            .expect("build mcp test reqwest client");
        let transport = StreamableHttpClientTransport::with_client(
            mcp_http,
            StreamableHttpClientTransportConfig::with_uri(snap.endpoint_url.clone()),
        );
        let client =
            ().serve(transport)
                .await
                .expect("MCP Streamable HTTP handshake should succeed");

        let listed_tools = client
            .list_all_tools()
            .await
            .expect("tools/list should succeed");
        let mut listed_names: Vec<String> =
            listed_tools.iter().map(|t| t.name.to_string()).collect();
        listed_names.sort();
        let mut expected_sorted = vec![
            "workline_get_thread".to_string(),
            "workline_overview".to_string(),
            "workline_upsert_task".to_string(),
        ];
        expected_sorted.sort();
        assert_eq!(listed_names, expected_sorted);
        for name in &listed_names {
            let lower = name.to_lowercase();
            assert!(!lower.contains("delete"));
            assert!(!lower.contains("remove"));
            assert!(!lower.contains("drop"));
        }

        // 6. Create a `todo` task with 2 subtasks by `thread_name` over HTTP MCP.
        let create_call = client
            .call_tool(
                CallToolRequestParams::new("workline_upsert_task").with_arguments(json_args(
                    json!({
                        "thread_name": "Workline Release",
                        "title": "Wire Specta bindings and host adapter",
                        "status": "todo",
                        "subtasks": [
                            { "text": "Generate bindings.ts", "done": false },
                            { "text": "Connect WorklineDataChangedEvent", "done": false }
                        ]
                    }),
                )),
            )
            .await
            .expect("workline_upsert_task create call should succeed");
        assert_ne!(create_call.is_error, Some(true));
        let created_task: Task = serde_json::from_value(
            create_call
                .structured_content
                .expect("structured Task output expected"),
        )
        .expect("deserialize created Task");
        assert_eq!(created_task.thread_id, seeded_thread.id);
        assert_eq!(created_task.status, TaskStatus::Todo);
        assert_eq!(created_task.subtasks.len(), 2);
        assert!(!created_task.subtasks[0].id.is_empty());
        assert!(!created_task.subtasks[0].done);
        assert!(!created_task.subtasks[1].done);

        let first_evt = tokio::time::timeout(Duration::from_secs(2), event_rx.recv())
            .await
            .expect("should receive write event promptly")
            .expect("event channel open");
        assert_eq!(first_evt.source, "mcp");
        assert_eq!(first_evt.tool_name, "workline_upsert_task");
        assert_eq!(
            first_evt.thread_id.as_deref(),
            Some(seeded_thread.id.to_string().as_str())
        );
        assert_eq!(
            first_evt.task_id.as_deref(),
            Some(created_task.id.to_string().as_str())
        );

        // 7. Toggle subtask index 0 -> promotes `todo -> doing` and emits second write event.
        let toggle_first_call = client
            .call_tool(
                CallToolRequestParams::new("workline_upsert_task").with_arguments(json_args(
                    json!({
                        "task_id": created_task.id.to_string(),
                        "toggle_subtask_index": 0
                    }),
                )),
            )
            .await
            .expect("toggle_subtask_index 0 should succeed");
        assert_ne!(toggle_first_call.is_error, Some(true));
        let after_first_toggle: Task = serde_json::from_value(
            toggle_first_call
                .structured_content
                .expect("structured Task output"),
        )
        .expect("deserialize toggled Task");
        assert_eq!(after_first_toggle.status, TaskStatus::Doing);
        assert!(after_first_toggle.subtasks[0].done);
        assert!(!after_first_toggle.subtasks[1].done);

        let second_evt = tokio::time::timeout(Duration::from_secs(2), event_rx.recv())
            .await
            .expect("should receive second write event promptly")
            .expect("event channel open");
        assert_eq!(second_evt.source, "mcp");
        assert_eq!(second_evt.tool_name, "workline_upsert_task");
        assert_eq!(
            second_evt.task_id.as_deref(),
            Some(created_task.id.to_string().as_str())
        );

        // 8. Toggle subtask index 1 -> all subtasks done, task MUST stay `doing` (never auto-completes `done`).
        let toggle_second_call = client
            .call_tool(
                CallToolRequestParams::new("workline_upsert_task").with_arguments(json_args(
                    json!({
                        "task_id": created_task.id.to_string(),
                        "toggle_subtask_index": 1
                    }),
                )),
            )
            .await
            .expect("toggle_subtask_index 1 should succeed");
        assert_ne!(toggle_second_call.is_error, Some(true));
        let after_second_toggle: Task = serde_json::from_value(
            toggle_second_call
                .structured_content
                .expect("structured Task output"),
        )
        .expect("deserialize second toggled Task");
        assert_eq!(after_second_toggle.status, TaskStatus::Doing);
        assert_eq!(after_second_toggle.completed_at, None);
        assert!(after_second_toggle.subtasks[0].done);
        assert!(after_second_toggle.subtasks[1].done);

        let third_evt = tokio::time::timeout(Duration::from_secs(2), event_rx.recv())
            .await
            .expect("should receive third write event promptly")
            .expect("event channel open");
        assert_eq!(third_evt.source, "mcp");
        assert_eq!(third_evt.tool_name, "workline_upsert_task");

        // 9. Call `workline_get_thread` and `workline_overview` over HTTP MCP and verify live state.
        let thread_call = client
            .call_tool(
                CallToolRequestParams::new("workline_get_thread").with_arguments(json_args(
                    json!({
                        "thread_name": "KeelDesk Workline Release"
                    }),
                )),
            )
            .await
            .expect("workline_get_thread should succeed");
        assert_ne!(thread_call.is_error, Some(true));
        let detail: ThreadDetailResponse = serde_json::from_value(
            thread_call
                .structured_content
                .expect("structured ThreadDetailResponse"),
        )
        .expect("deserialize ThreadDetailResponse");
        assert_eq!(detail.thread.id, seeded_thread.id);
        assert!(detail
            .thread
            .pinned_doc
            .contains("Never expose physical delete tools."));
        assert_eq!(detail.open_tasks.len(), 1);
        assert_eq!(detail.open_tasks[0].id, created_task.id);
        assert_eq!(detail.open_tasks[0].status, TaskStatus::Doing);
        assert!(detail.completed_tasks.is_empty());
        assert_eq!(detail.notes.len(), 1);

        let overview_call = client
            .call_tool(
                CallToolRequestParams::new("workline_overview").with_arguments(json_args(json!({
                    "scope": "work",
                    "recent_notes_limit": 5
                }))),
            )
            .await
            .expect("workline_overview should succeed");
        assert_ne!(overview_call.is_error, Some(true));
        let overview: TodayOverviewResponse = serde_json::from_value(
            overview_call
                .structured_content
                .expect("structured TodayOverviewResponse"),
        )
        .expect("deserialize TodayOverviewResponse");
        assert_eq!(overview.doing_tasks.len(), 1);
        assert_eq!(overview.doing_tasks[0].id, created_task.id);
        assert!(overview.todo_tasks.is_empty());
        assert_eq!(overview.threads.len(), 1);
        assert_eq!(overview.recent_notes.len(), 1);

        // Read-only tools must not emit write-completion events.
        assert!(event_rx.try_recv().is_err());

        let _ = client.cancel().await;
        runtime.shutdown();
        let _ = api_shutdown_tx.send(());
        let _ = api_server_handle.await;
    }

    #[tokio::test]
    async fn workline_mcp_tools_reject_missing_config_unauthorized_ambiguous_threads_and_bad_subtask_index(
    ) {
        let store = InMemoryWorklineStore::new();
        let alpha_one = store
            .create_thread(CreateThreadRequest {
                name: "Platform Alpha One".to_string(),
                scope: Some(ThreadScope::Work),
                mode: Some(ThreadMode::Active),
                pinned_doc: None,
                milestones: None,
                pause_note: None,
                next_review_date: None,
                sort_order: Some(1),
            })
            .await
            .expect("seed thread 1");
        store
            .create_thread(CreateThreadRequest {
                name: "Platform Alpha Two".to_string(),
                scope: Some(ThreadScope::Work),
                mode: Some(ThreadMode::Maintain),
                pinned_doc: None,
                milestones: None,
                pause_note: None,
                next_review_date: None,
                sort_order: Some(2),
            })
            .await
            .expect("seed thread 2");
        let existing_task = store
            .create_task(CreateTaskRequest {
                thread_id: alpha_one.id,
                title: "Single checklist task".to_string(),
                status: Some(TaskStatus::Todo),
                waiting_note: None,
                subtasks: Some(vec![Subtask {
                    id: "st_only".to_string(),
                    text: "Step 1".to_string(),
                    done: false,
                }]),
                sort_order: None,
            })
            .await
            .expect("seed task");

        let api_router = build_app_router(AnyWorklineStore::Memory(store), TEST_API_TOKEN, None);
        let api_listener = tokio::net::TcpListener::bind("127.0.0.1:0")
            .await
            .expect("bind test api listener");
        let api_addr = api_listener.local_addr().expect("local_addr");
        let (api_shutdown_tx, api_shutdown_rx) = tokio::sync::oneshot::channel::<()>();
        let api_server_handle = tokio::spawn(async move {
            let _ = axum::serve(api_listener, api_router)
                .with_graceful_shutdown(async move {
                    let _ = api_shutdown_rx.await;
                })
                .await;
        });

        let temp_cfg = TempBridgeConfig::create();
        let bridge = Arc::new(WorklineBridgeState::with_config_path(temp_cfg.path()));
        let (event_tx, mut event_rx) = mpsc::unbounded_channel::<WorklineDataChangedPayload>();
        bridge.set_write_notifier(Some(Arc::new(move |payload| {
            let _ = event_tx.send(payload);
        })));

        let mut registry = KeelToolRegistry::new();
        register_workline_tools(&mut registry, Arc::clone(&bridge));
        let runtime =
            KeelRuntime::start_headless(build_workline_keel_config().with_port(0), registry);
        let snap = runtime.wait_until_ready(Duration::from_secs(3)).await;
        assert_eq!(snap.status, KeelServerStatus::Running);

        let mcp_http = reqwest::Client::builder()
            .no_proxy()
            .timeout(Duration::from_secs(5))
            .build()
            .expect("build mcp test reqwest client");
        let transport = StreamableHttpClientTransport::with_client(
            mcp_http,
            StreamableHttpClientTransportConfig::with_uri(snap.endpoint_url.clone()),
        );
        let client = ().serve(transport).await.expect("MCP handshake should succeed");

        // 1. Calling with unconfigured `base_url` returns MCP error cleanly.
        let unconfigured_err = client
            .call_tool(CallToolRequestParams::new("workline_overview"))
            .await
            .expect_err("unconfigured base_url should return JSON-RPC error");
        assert!(unconfigured_err.to_string().contains("base_url"));

        // 2. Wrong Bearer token returns 401 error cleanly.
        bridge
            .save_connection(WorklineConnectionConfig {
                base_url: format!("http://{api_addr}"),
                token: "wrong_token".to_string(),
            })
            .expect("save wrong token");
        let unauth_err = client
            .call_tool(CallToolRequestParams::new("workline_overview"))
            .await
            .expect_err("401 unauthorized should return JSON-RPC error");
        assert!(unauth_err.to_string().contains("401"));

        // Restore valid token for parameter validation checks.
        bridge
            .save_connection(WorklineConnectionConfig {
                base_url: format!("http://{api_addr}"),
                token: TEST_API_TOKEN.to_string(),
            })
            .expect("save valid token");

        // 3. Ambiguous `thread_name` substring across multiple non-archived threads fails safely.
        let ambiguous_err = client
            .call_tool(
                CallToolRequestParams::new("workline_get_thread").with_arguments(json_args(
                    json!({
                        "thread_name": "Platform Alpha"
                    }),
                )),
            )
            .await
            .expect_err("ambiguous thread_name must return invalid_params");
        assert!(ambiguous_err.to_string().contains("Ambiguous"));

        // 4. Out-of-bounds `toggle_subtask_index` fails without emitting any write event.
        let oob_err = client
            .call_tool(
                CallToolRequestParams::new("workline_upsert_task").with_arguments(json_args(
                    json!({
                        "task_id": existing_task.id.to_string(),
                        "toggle_subtask_index": 5
                    }),
                )),
            )
            .await
            .expect_err("out-of-bounds toggle_subtask_index must fail");
        assert!(oob_err.to_string().contains("out of bounds"));
        assert!(event_rx.try_recv().is_err());

        let _ = client.cancel().await;
        runtime.shutdown();
        let _ = api_shutdown_tx.send(());
        let _ = api_server_handle.await;
    }
}
