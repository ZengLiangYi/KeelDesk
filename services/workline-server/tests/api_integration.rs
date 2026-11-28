use std::{
    fs,
    path::PathBuf,
    sync::{Arc, RwLock},
};

use axum::{
    body::Body,
    http::{header, Method, Request, StatusCode},
    Router,
};
use chrono::{DateTime, NaiveDate, TimeZone, Utc};
use http_body_util::BodyExt;
use serde::de::DeserializeOwned;
use serde_json::{json, Value};
use tower::ServiceExt;
use uuid::Uuid;
use workline_server::{build_app_router, InMemoryWorklineStore, MIGRATOR};
use workline_types::{
    AppendNoteToThreadDocResponse, ConvertNoteToTaskResponse, HealthResponse, Note, Subtask, Task,
    TaskStatus, Thread, ThreadDetailResponse, ThreadMode, ThreadScope, TodayOverviewResponse,
};

const TEST_TOKEN: &str = "wl_test_bearer_token_0123456789";

struct TestClock {
    current: Arc<RwLock<DateTime<Utc>>>,
}

impl TestClock {
    fn new(initial: DateTime<Utc>) -> Self {
        Self {
            current: Arc::new(RwLock::new(initial)),
        }
    }

    fn set(&self, next: DateTime<Utc>) {
        *self.current.write().unwrap() = next;
    }

    fn as_clock_fn(&self) -> workline_server::Clock {
        let state = Arc::clone(&self.current);
        Arc::new(move || *state.read().unwrap())
    }
}

struct TempStaticDir {
    path: PathBuf,
}

impl TempStaticDir {
    fn create() -> Self {
        let path = std::env::temp_dir().join(format!("workline-static-test-{}", Uuid::new_v4()));
        fs::create_dir_all(path.join("assets")).expect("create static assets dir");
        fs::write(
            path.join("index.html"),
            "<!doctype html><html><body><div id=\"root\">Workline SPA</div></body></html>",
        )
        .expect("write index.html");
        fs::write(
            path.join("assets").join("app.js"),
            "console.log('workline-bundle');",
        )
        .expect("write app.js");
        Self { path }
    }
}

impl Drop for TempStaticDir {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.path);
    }
}

async fn send_raw(app: &Router, req: Request<Body>) -> (StatusCode, header::HeaderMap, Vec<u8>) {
    let response = app
        .clone()
        .oneshot(req)
        .await
        .expect("router oneshot response");
    let status = response.status();
    let headers = response.headers().clone();
    let bytes = response
        .into_body()
        .collect()
        .await
        .expect("collect response body")
        .to_bytes()
        .to_vec();
    (status, headers, bytes)
}

async fn authed_json<T: DeserializeOwned>(
    app: &Router,
    method: Method,
    uri: &str,
    body: Option<Value>,
) -> (StatusCode, T) {
    let mut builder = Request::builder()
        .method(method)
        .uri(uri)
        .header(header::AUTHORIZATION, format!("Bearer {TEST_TOKEN}"))
        .header(header::ACCEPT, "application/json");

    let req = match body {
        Some(payload) => {
            builder = builder.header(header::CONTENT_TYPE, "application/json");
            builder
                .body(Body::from(serde_json::to_vec(&payload).unwrap()))
                .unwrap()
        }
        None => builder.body(Body::empty()).unwrap(),
    };

    let (status, _headers, bytes) = send_raw(app, req).await;
    let parsed: T = serde_json::from_slice(&bytes).unwrap_or_else(|err| {
        panic!(
            "failed to deserialize response from {uri} (status={status}): {err}; raw={}",
            String::from_utf8_lossy(&bytes)
        )
    });
    (status, parsed)
}

#[tokio::test]
async fn healthz_is_public_and_api_enforces_bearer_auth_and_cors() {
    let app = build_app_router(InMemoryWorklineStore::new(), TEST_TOKEN, None);

    // 1. /healthz works without any Authorization header.
    let (status, _, bytes) = send_raw(
        &app,
        Request::builder()
            .method(Method::GET)
            .uri("/healthz")
            .body(Body::empty())
            .unwrap(),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    let health: HealthResponse = serde_json::from_slice(&bytes).unwrap();
    assert!(health.ok);
    assert_eq!(health.service, "workline-server");
    assert_eq!(health.version, env!("CARGO_PKG_VERSION"));

    // 2. Missing Authorization header -> 401 JSON.
    let (status, _, bytes) = send_raw(
        &app,
        Request::builder()
            .method(Method::GET)
            .uri("/api/v1/overview")
            .body(Body::empty())
            .unwrap(),
    )
    .await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    let body: Value = serde_json::from_slice(&bytes).unwrap();
    assert_eq!(body, json!({ "error": "Unauthorized" }));

    // 3. Wrong auth scheme -> 401 JSON.
    let (status, _, bytes) = send_raw(
        &app,
        Request::builder()
            .method(Method::GET)
            .uri("/api/v1/overview")
            .header(header::AUTHORIZATION, format!("Basic {TEST_TOKEN}"))
            .body(Body::empty())
            .unwrap(),
    )
    .await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    let body: Value = serde_json::from_slice(&bytes).unwrap();
    assert_eq!(body, json!({ "error": "Unauthorized" }));

    // 4. Mismatched Bearer token -> 401 JSON.
    let (status, _, bytes) = send_raw(
        &app,
        Request::builder()
            .method(Method::GET)
            .uri("/api/v1/overview")
            .header(header::AUTHORIZATION, "Bearer wrong_token_value_999999")
            .body(Body::empty())
            .unwrap(),
    )
    .await;
    assert_eq!(status, StatusCode::UNAUTHORIZED);
    let body: Value = serde_json::from_slice(&bytes).unwrap();
    assert_eq!(body, json!({ "error": "Unauthorized" }));

    // 5. CORS preflight OPTIONS works without Authorization header for Tauri/browser origins.
    let (status, headers, _) = send_raw(
        &app,
        Request::builder()
            .method(Method::OPTIONS)
            .uri("/api/v1/overview")
            .header(header::ORIGIN, "http://tauri.localhost")
            .header(header::ACCESS_CONTROL_REQUEST_METHOD, "PATCH")
            .header(
                header::ACCESS_CONTROL_REQUEST_HEADERS,
                "authorization,content-type",
            )
            .body(Body::empty())
            .unwrap(),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(
        headers
            .get(header::ACCESS_CONTROL_ALLOW_ORIGIN)
            .and_then(|v| v.to_str().ok()),
        Some("*")
    );
    let allow_headers = headers
        .get(header::ACCESS_CONTROL_ALLOW_HEADERS)
        .and_then(|v| v.to_str().ok())
        .unwrap_or_default()
        .to_lowercase();
    assert!(allow_headers.contains("authorization"));

    // 6. Valid Bearer token -> 200 OK.
    let (status, overview): (_, TodayOverviewResponse) =
        authed_json(&app, Method::GET, "/api/v1/overview", None).await;
    assert_eq!(status, StatusCode::OK);
    assert!(overview.threads.is_empty());
}

#[test]
fn migration_sql_file_defines_mvp_tables_constraints_fks_and_indexes() {
    let migration_path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("migrations")
        .join("20261128000001_init_workline.sql");
    assert!(
        migration_path.is_file(),
        "expected migration file at {}",
        migration_path.display()
    );

    let sql = fs::read_to_string(&migration_path).expect("read migration sql");
    assert_eq!(MIGRATOR.migrations.len(), 1);
    assert_eq!(MIGRATOR.migrations[0].version, 20261128000001);

    for expected_fragment in [
        "CREATE TABLE threads",
        "scope TEXT NOT NULL DEFAULT 'work' CHECK (scope IN ('work', 'life'))",
        "mode TEXT NOT NULL DEFAULT 'active' CHECK (mode IN ('active', 'maintain', 'paused', 'archived'))",
        "pinned_doc TEXT NOT NULL DEFAULT ''",
        "milestones JSONB NOT NULL DEFAULT '[]'::jsonb",
        "pause_note TEXT NOT NULL DEFAULT ''",
        "next_review_date DATE NULL",
        "CREATE TABLE tasks",
        "thread_id UUID NOT NULL REFERENCES threads(id) ON DELETE RESTRICT",
        "status TEXT NOT NULL DEFAULT 'todo' CHECK (status IN ('todo', 'doing', 'waiting', 'done'))",
        "waiting_note TEXT NOT NULL DEFAULT ''",
        "waiting_since TIMESTAMPTZ NULL",
        "subtasks JSONB NOT NULL DEFAULT '[]'::jsonb",
        "completed_at TIMESTAMPTZ NULL",
        "CREATE TABLE notes",
        "thread_id UUID NULL REFERENCES threads(id) ON DELETE SET NULL",
        "is_pinned BOOLEAN NOT NULL DEFAULT FALSE",
        "is_archived BOOLEAN NOT NULL DEFAULT FALSE",
        "ON tasks(thread_id)",
        "ON tasks(status)",
        "ON tasks(completed_at)",
        "ON notes(created_at DESC)",
        "ON notes(thread_id)",
        "ON threads(mode, next_review_date)",
    ] {
        assert!(
            sql.contains(expected_fragment),
            "migration SQL missing expected fragment: {expected_fragment}"
        );
    }
}

#[tokio::test]
async fn waiting_since_lifecycle_days_waited_and_paused_thread_visibility() {
    let t0 = Utc.with_ymd_and_hms(2026, 11, 20, 9, 0, 0).unwrap();
    let t1 = Utc.with_ymd_and_hms(2026, 11, 21, 10, 0, 0).unwrap();
    let t2 = Utc.with_ymd_and_hms(2026, 11, 23, 14, 0, 0).unwrap();
    let t3 = Utc.with_ymd_and_hms(2026, 11, 26, 12, 0, 0).unwrap();

    let clock = TestClock::new(t0);
    let store = InMemoryWorklineStore::with_clock(clock.as_clock_fn());
    let app = build_app_router(store, TEST_TOKEN, None);

    let (status, thread): (_, Thread) = authed_json(
        &app,
        Method::POST,
        "/api/v1/threads",
        Some(json!({ "name": "Procurement", "scope": "work" })),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);

    // Create task in Todo -> waiting_since is None.
    let (status, task): (_, Task) = authed_json(
        &app,
        Method::POST,
        "/api/v1/tasks",
        Some(json!({
            "thread_id": thread.id,
            "title": "Sign hardware PO"
        })),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    assert_eq!(task.status, TaskStatus::Todo);
    assert_eq!(task.waiting_since, None);

    // Enter Waiting at t1 -> waiting_since set to t1.
    clock.set(t1);
    let (_, task): (_, Task) = authed_json(
        &app,
        Method::PATCH,
        &format!("/api/v1/tasks/{}", task.id),
        Some(json!({
            "status": "waiting",
            "waiting_note": "Waiting on finance approval"
        })),
    )
    .await;
    assert_eq!(task.status, TaskStatus::Waiting);
    assert_eq!(task.waiting_since, Some(t1));
    assert_eq!(task.waiting_note, "Waiting on finance approval");

    // Stay in Waiting at t2 -> waiting_since MUST be preserved as t1!
    clock.set(t2);
    let (_, task): (_, Task) = authed_json(
        &app,
        Method::PATCH,
        &format!("/api/v1/tasks/{}", task.id),
        Some(json!({
            "status": "waiting",
            "waiting_note": "Finance reviewing revised quote"
        })),
    )
    .await;
    assert_eq!(task.status, TaskStatus::Waiting);
    assert_eq!(task.waiting_since, Some(t1));
    assert_eq!(task.waiting_note, "Finance reviewing revised quote");

    // Pause the thread while it still has a Waiting task, then check overview at t3 (5 days after t1).
    clock.set(t3);
    let (_, paused_thread): (_, Thread) = authed_json(
        &app,
        Method::PATCH,
        &format!("/api/v1/threads/{}", thread.id),
        Some(json!({
            "mode": "paused",
            "pause_note": "Blocked on hardware delivery",
            "next_review_date": "2026-12-10"
        })),
    )
    .await;
    assert_eq!(paused_thread.mode, ThreadMode::Paused);

    let (_, overview): (_, TodayOverviewResponse) =
        authed_json(&app, Method::GET, "/api/v1/overview", None).await;
    assert_eq!(overview.waiting_tasks.len(), 1);
    let waiting_view = &overview.waiting_tasks[0];
    assert_eq!(waiting_view.task.id, task.id);
    assert_eq!(waiting_view.thread_name, "Procurement");
    assert_eq!(waiting_view.thread_mode, ThreadMode::Paused);
    assert!(waiting_view.from_paused_thread);
    assert_eq!(waiting_view.days_waited, 5);

    // Leave Waiting -> waiting_since cleared; Done sets completed_at.
    let (_, doing_task): (_, Task) = authed_json(
        &app,
        Method::PATCH,
        &format!("/api/v1/tasks/{}", task.id),
        Some(json!({ "status": "doing" })),
    )
    .await;
    assert_eq!(doing_task.status, TaskStatus::Doing);
    assert_eq!(doing_task.waiting_since, None);
    assert_eq!(doing_task.completed_at, None);

    let (_, done_task): (_, Task) = authed_json(
        &app,
        Method::PATCH,
        &format!("/api/v1/tasks/{}", task.id),
        Some(json!({ "status": "done" })),
    )
    .await;
    assert_eq!(done_task.status, TaskStatus::Done);
    assert_eq!(done_task.waiting_since, None);
    assert_eq!(done_task.completed_at, Some(t3));
}

#[tokio::test]
async fn subtask_promotion_promotes_todo_to_doing_without_auto_completing_to_done() {
    let app = build_app_router(InMemoryWorklineStore::new(), TEST_TOKEN, None);

    let (_, thread): (_, Thread) = authed_json(
        &app,
        Method::POST,
        "/api/v1/threads",
        Some(json!({ "name": "Backend API" })),
    )
    .await;

    let (_, task): (_, Task) = authed_json(
        &app,
        Method::POST,
        "/api/v1/tasks",
        Some(json!({
            "thread_id": thread.id,
            "title": "Implement endpoints",
            "subtasks": [
                { "id": "st_1", "text": "Write store", "done": false },
                { "id": "st_2", "text": "Write router", "done": false }
            ]
        })),
    )
    .await;
    assert_eq!(task.status, TaskStatus::Todo);

    // Checking the first subtask promotes Todo -> Doing.
    let (_, task): (_, Task) = authed_json(
        &app,
        Method::PATCH,
        &format!("/api/v1/tasks/{}", task.id),
        Some(json!({
            "subtasks": [
                { "id": "st_1", "text": "Write store", "done": true },
                { "id": "st_2", "text": "Write router", "done": false }
            ]
        })),
    )
    .await;
    assert_eq!(task.status, TaskStatus::Doing);
    assert_eq!(task.completed_at, None);

    // Checking ALL subtasks MUST NOT auto-complete the task to Done.
    let (_, task): (_, Task) = authed_json(
        &app,
        Method::PATCH,
        &format!("/api/v1/tasks/{}", task.id),
        Some(json!({
            "subtasks": [
                Subtask { id: "st_1".into(), text: "Write store".into(), done: true },
                Subtask { id: "st_2".into(), text: "Write router".into(), done: true }
            ]
        })),
    )
    .await;
    assert_eq!(task.status, TaskStatus::Doing);
    assert_eq!(task.completed_at, None);

    // Creating a new Todo task with all subtasks already checked promotes only to Doing, never Done.
    let (_, created_with_done_subtasks): (_, Task) = authed_json(
        &app,
        Method::POST,
        "/api/v1/tasks",
        Some(json!({
            "thread_id": thread.id,
            "title": "Pre-checked checklist",
            "subtasks": [
                { "id": "st_a", "text": "Already done step", "done": true }
            ]
        })),
    )
    .await;
    assert_eq!(created_with_done_subtasks.status, TaskStatus::Doing);
    assert_eq!(created_with_done_subtasks.completed_at, None);
}

#[tokio::test]
async fn transactional_note_actions_succeed_and_rollback_when_target_thread_missing() {
    let app = build_app_router(InMemoryWorklineStore::new(), TEST_TOKEN, None);

    let (_, thread): (_, Thread) = authed_json(
        &app,
        Method::POST,
        "/api/v1/threads",
        Some(json!({
            "name": "Architecture",
            "pinned_doc": "# Architecture\n\nKeep server stateless."
        })),
    )
    .await;

    let long_first_line = format!("  {}  \nSecond paragraph details", "A".repeat(200));
    let (_, note_for_task): (_, Note) = authed_json(
        &app,
        Method::POST,
        "/api/v1/notes",
        Some(json!({ "content": long_first_line })),
    )
    .await;
    assert!(!note_for_task.is_archived);
    assert_eq!(note_for_task.thread_id, None);

    // 1. convert-to-task with missing thread_id -> 404, note MUST remain unarchived & unassigned!
    let missing_thread_id = Uuid::new_v4();
    let (status, err_body): (_, Value) = authed_json(
        &app,
        Method::POST,
        &format!("/api/v1/notes/{}/convert-to-task", note_for_task.id),
        Some(json!({
            "thread_id": missing_thread_id,
            "archive_note": true
        })),
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    assert!(err_body["error"].as_str().unwrap().contains("not found"));

    let (_, notes_after_failed_convert): (_, Vec<Note>) = authed_json(
        &app,
        Method::GET,
        "/api/v1/notes?include_archived=true",
        None,
    )
    .await;
    assert_eq!(notes_after_failed_convert.len(), 1);
    assert!(!notes_after_failed_convert[0].is_archived);
    assert_eq!(notes_after_failed_convert[0].thread_id, None);

    // 2. convert-to-task happy path -> derives 160-char title, sets waiting_since, archives note.
    let (status, converted): (_, ConvertNoteToTaskResponse) = authed_json(
        &app,
        Method::POST,
        &format!("/api/v1/notes/{}/convert-to-task", note_for_task.id),
        Some(json!({
            "thread_id": thread.id,
            "status": "waiting",
            "waiting_note": "Need benchmark numbers"
        })),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(converted.task.title.chars().count(), 160);
    assert_eq!(converted.task.thread_id, thread.id);
    assert_eq!(converted.task.status, TaskStatus::Waiting);
    assert!(converted.task.waiting_since.is_some());
    assert!(converted.note.is_archived);
    assert_eq!(converted.note.thread_id, Some(thread.id));

    // 3. append-to-thread-doc with missing thread_id -> 404, note MUST remain unarchived!
    let (_, note_for_doc): (_, Note) = authed_json(
        &app,
        Method::POST,
        "/api/v1/notes",
        Some(json!({ "content": "Use constant-time token checks." })),
    )
    .await;

    let (status, _): (_, Value) = authed_json(
        &app,
        Method::POST,
        &format!("/api/v1/notes/{}/append-to-thread-doc", note_for_doc.id),
        Some(json!({
            "thread_id": missing_thread_id,
            "heading": "Security",
            "archive_note": true
        })),
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND);

    let (_, inbox_notes): (_, Vec<Note>) =
        authed_json(&app, Method::GET, "/api/v1/notes?unassigned=true", None).await;
    assert_eq!(inbox_notes.len(), 1);
    assert_eq!(inbox_notes[0].id, note_for_doc.id);
    assert!(!inbox_notes[0].is_archived);

    // 4. append-to-thread-doc happy path -> updates pinned_doc and archives note atomically.
    let (status, appended): (_, AppendNoteToThreadDocResponse) = authed_json(
        &app,
        Method::POST,
        &format!("/api/v1/notes/{}/append-to-thread-doc", note_for_doc.id),
        Some(json!({
            "thread_id": thread.id,
            "heading": "Security",
            "archive_note": true
        })),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(
        appended.thread.pinned_doc,
        "# Architecture\n\nKeep server stateless.\n\n## Security\n\nUse constant-time token checks."
    );
    assert!(appended.note.is_archived);
    assert_eq!(appended.note.thread_id, Some(thread.id));
}

#[tokio::test]
async fn overview_filtering_due_paused_threads_defer_and_resume_workflows() {
    let now = Utc.with_ymd_and_hms(2026, 11, 28, 9, 30, 0).unwrap();
    let clock = TestClock::new(now);
    let app = build_app_router(
        InMemoryWorklineStore::with_clock(clock.as_clock_fn()),
        TEST_TOKEN,
        None,
    );

    // Create Active, Maintain, Due-Paused, Future-Paused, and Archived threads.
    let (_, active_th): (_, Thread) = authed_json(
        &app,
        Method::POST,
        "/api/v1/threads",
        Some(json!({ "name": "Active Thread", "mode": "active", "scope": "work" })),
    )
    .await;
    let (_, maintain_th): (_, Thread) = authed_json(
        &app,
        Method::POST,
        "/api/v1/threads",
        Some(json!({ "name": "Maintain Thread", "mode": "maintain", "scope": "life" })),
    )
    .await;
    let (_, due_paused_th): (_, Thread) = authed_json(
        &app,
        Method::POST,
        "/api/v1/threads",
        Some(json!({
            "name": "Due Paused Thread",
            "mode": "paused",
            "pause_note": "Revisit end of November",
            "next_review_date": "2026-11-28"
        })),
    )
    .await;
    let (_, future_paused_th): (_, Thread) = authed_json(
        &app,
        Method::POST,
        "/api/v1/threads",
        Some(json!({
            "name": "Future Paused Thread",
            "mode": "paused",
            "next_review_date": "2026-12-05"
        })),
    )
    .await;
    let (_, archived_th): (_, Thread) = authed_json(
        &app,
        Method::POST,
        "/api/v1/threads",
        Some(json!({ "name": "Archived Thread", "mode": "archived" })),
    )
    .await;

    // Seed tasks across threads.
    for (tid, label) in [
        (active_th.id, "active"),
        (maintain_th.id, "maintain"),
        (due_paused_th.id, "paused"),
        (archived_th.id, "archived"),
    ] {
        let _: (_, Task) = authed_json(
            &app,
            Method::POST,
            "/api/v1/tasks",
            Some(json!({
                "thread_id": tid,
                "title": format!("Doing in {label}"),
                "status": "doing"
            })),
        )
        .await;
        let _: (_, Task) = authed_json(
            &app,
            Method::POST,
            "/api/v1/tasks",
            Some(json!({
                "thread_id": tid,
                "title": format!("Todo in {label}"),
                "status": "todo"
            })),
        )
        .await;
    }

    // Overview on 2026-11-28:
    // - doing_tasks and todo_tasks include ONLY active & maintain threads.
    // - due_paused_threads includes ONLY due_paused_th (not future_paused_th or archived_th).
    let (_, overview): (_, TodayOverviewResponse) = authed_json(
        &app,
        Method::GET,
        "/api/v1/overview?today=2026-11-28",
        None,
    )
    .await;
    assert_eq!(
        overview.today,
        NaiveDate::from_ymd_opt(2026, 11, 28).unwrap()
    );
    assert_eq!(overview.doing_tasks.len(), 2);
    assert_eq!(overview.todo_tasks.len(), 2);
    assert!(overview
        .doing_tasks
        .iter()
        .all(|t| t.thread_id == active_th.id || t.thread_id == maintain_th.id));
    assert!(overview
        .todo_tasks
        .iter()
        .all(|t| t.thread_id == active_th.id || t.thread_id == maintain_th.id));
    assert_eq!(overview.due_paused_threads.len(), 1);
    assert_eq!(overview.due_paused_threads[0].id, due_paused_th.id);
    assert_eq!(overview.threads.len(), 4); // All non-archived threads

    // Reading overview MUST NOT auto-mutate due_paused_th mode or next_review_date.
    let (_, detail_before): (_, ThreadDetailResponse) = authed_json(
        &app,
        Method::GET,
        &format!("/api/v1/threads/{}", due_paused_th.id),
        None,
    )
    .await;
    assert_eq!(detail_before.thread.mode, ThreadMode::Paused);
    assert_eq!(
        detail_before.thread.next_review_date,
        Some(NaiveDate::from_ymd_opt(2026, 11, 28).unwrap())
    );
    assert_eq!(detail_before.open_tasks.len(), 2);
    assert_eq!(detail_before.open_tasks[0].status, TaskStatus::Doing);
    assert_eq!(detail_before.open_tasks[1].status, TaskStatus::Todo);

    // Scope filter (`scope=life`) returns only Maintain Thread and its tasks.
    let (_, life_overview): (_, TodayOverviewResponse) = authed_json(
        &app,
        Method::GET,
        "/api/v1/overview?today=2026-11-28&scope=life",
        None,
    )
    .await;
    assert_eq!(life_overview.threads.len(), 1);
    assert_eq!(life_overview.threads[0].scope, ThreadScope::Life);
    assert_eq!(life_overview.doing_tasks.len(), 1);

    // Defer shifts next_review_date (+14 days for two_weeks) and keeps mode = Paused.
    let (_, deferred): (_, Thread) = authed_json(
        &app,
        Method::POST,
        &format!("/api/v1/threads/{}/defer", due_paused_th.id),
        Some(json!({ "preset": "two_weeks", "today": "2026-11-28" })),
    )
    .await;
    assert_eq!(deferred.mode, ThreadMode::Paused);
    assert_eq!(
        deferred.next_review_date,
        Some(NaiveDate::from_ymd_opt(2026, 12, 12).unwrap())
    );

    let (_, after_defer_overview): (_, TodayOverviewResponse) = authed_json(
        &app,
        Method::GET,
        "/api/v1/overview?today=2026-11-28",
        None,
    )
    .await;
    assert!(after_defer_overview.due_paused_threads.is_empty());

    // Resume (sent with empty body, matching WorklineClient) switches thread to Active and clears next_review_date.
    let (_, resumed): (_, Thread) = authed_json(
        &app,
        Method::POST,
        &format!("/api/v1/threads/{}/resume", due_paused_th.id),
        None,
    )
    .await;
    assert_eq!(resumed.mode, ThreadMode::Active);
    assert_eq!(resumed.next_review_date, None);

    let (_, after_resume_overview): (_, TodayOverviewResponse) = authed_json(
        &app,
        Method::GET,
        "/api/v1/overview?today=2026-11-28",
        None,
    )
    .await;
    assert_eq!(after_resume_overview.doing_tasks.len(), 3);
    assert_eq!(after_resume_overview.todo_tasks.len(), 3);

    // Verify future_paused_th becomes due once today >= 2026-12-05.
    let (_, dec_overview): (_, TodayOverviewResponse) = authed_json(
        &app,
        Method::GET,
        "/api/v1/overview?today=2026-12-05",
        None,
    )
    .await;
    assert_eq!(dec_overview.due_paused_threads.len(), 1);
    assert_eq!(dec_overview.due_paused_threads[0].id, future_paused_th.id);
}

#[tokio::test]
async fn static_web_hosting_serves_spa_and_preserves_api_json_404() {
    let temp_static = TempStaticDir::create();
    let app = build_app_router(
        InMemoryWorklineStore::new(),
        TEST_TOKEN,
        Some(temp_static.path.clone()),
    );

    // 1. Root `/` serves index.html.
    let (status, headers, bytes) = send_raw(
        &app,
        Request::builder()
            .method(Method::GET)
            .uri("/")
            .body(Body::empty())
            .unwrap(),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert!(headers
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or_default()
        .contains("text/html"));
    assert!(String::from_utf8_lossy(&bytes).contains("Workline SPA"));

    // 2. Static JS bundle asset is served directly.
    let (status, _, bytes) = send_raw(
        &app,
        Request::builder()
            .method(Method::GET)
            .uri("/assets/app.js")
            .body(Body::empty())
            .unwrap(),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(
        String::from_utf8_lossy(&bytes),
        "console.log('workline-bundle');"
    );

    // 3. Client-side SPA route falls back to index.html.
    let (status, _, bytes) = send_raw(
        &app,
        Request::builder()
            .method(Method::GET)
            .uri("/threads/7f9c2b10-client-route")
            .body(Body::empty())
            .unwrap(),
    )
    .await;
    assert_eq!(status, StatusCode::OK);
    assert!(String::from_utf8_lossy(&bytes).contains("Workline SPA"));

    // 4. `/api/v1/unknown` returns JSON 404 (never SPA HTML!).
    let (status, headers, bytes) = send_raw(
        &app,
        Request::builder()
            .method(Method::GET)
            .uri("/api/v1/unknown")
            .header(header::AUTHORIZATION, format!("Bearer {TEST_TOKEN}"))
            .body(Body::empty())
            .unwrap(),
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    assert!(headers
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or_default()
        .contains("application/json"));
    let parsed: Value = serde_json::from_slice(&bytes).unwrap();
    assert_eq!(parsed, json!({ "error": "Not found" }));

    // 5. Unmatched `/api/*` route outside `/v1` also returns JSON 404 (never SPA HTML!).
    let (status, headers, bytes) = send_raw(
        &app,
        Request::builder()
            .method(Method::GET)
            .uri("/api/nonexistent")
            .body(Body::empty())
            .unwrap(),
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    assert!(headers
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or_default()
        .contains("application/json"));
    let parsed: Value = serde_json::from_slice(&bytes).unwrap();
    assert_eq!(parsed, json!({ "error": "Not found" }));
}

#[tokio::test]
async fn completed_date_filtering_and_foreign_key_validation() {
    let day1 = Utc.with_ymd_and_hms(2026, 11, 20, 15, 0, 0).unwrap();
    let day2 = Utc.with_ymd_and_hms(2026, 11, 27, 18, 0, 0).unwrap();
    let clock = TestClock::new(day1);
    let app = build_app_router(
        InMemoryWorklineStore::with_clock(clock.as_clock_fn()),
        TEST_TOKEN,
        None,
    );

    // Creating task for non-existent thread returns 404.
    let (status, _): (_, Value) = authed_json(
        &app,
        Method::POST,
        "/api/v1/tasks",
        Some(json!({
            "thread_id": Uuid::new_v4(),
            "title": "Orphan task"
        })),
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND);

    let (_, thread): (_, Thread) = authed_json(
        &app,
        Method::POST,
        "/api/v1/threads",
        Some(json!({ "name": "Weekly Review Thread" })),
    )
    .await;

    let (_, old_done): (_, Task) = authed_json(
        &app,
        Method::POST,
        "/api/v1/tasks",
        Some(json!({
            "thread_id": thread.id,
            "title": "Completed last week",
            "status": "done"
        })),
    )
    .await;
    assert_eq!(old_done.completed_at, Some(day1));

    clock.set(day2);
    let (_, recent_done): (_, Task) = authed_json(
        &app,
        Method::POST,
        "/api/v1/tasks",
        Some(json!({
            "thread_id": thread.id,
            "title": "Completed this week",
            "status": "done"
        })),
    )
    .await;
    assert_eq!(recent_done.completed_at, Some(day2));

    let (_, detail): (_, ThreadDetailResponse) = authed_json(
        &app,
        Method::GET,
        &format!(
            "/api/v1/threads/{}?completed_from=2026-11-24&completed_to=2026-11-28",
            thread.id
        ),
        None,
    )
    .await;
    assert_eq!(detail.completed_tasks.len(), 1);
    assert_eq!(detail.completed_tasks[0].id, recent_done.id);

    let (_, weekly_tasks): (_, Vec<Task>) = authed_json(
        &app,
        Method::GET,
        "/api/v1/tasks?completed_from=2026-11-24&completed_to=2026-11-28",
        None,
    )
    .await;
    assert_eq!(weekly_tasks.len(), 1);
    assert_eq!(weekly_tasks[0].id, recent_done.id);
}

#[tokio::test]
async fn notes_search_pin_archive_and_clear_thread_id_workflows() {
    let t0 = Utc.with_ymd_and_hms(2026, 11, 28, 8, 0, 0).unwrap();
    let t1 = Utc.with_ymd_and_hms(2026, 11, 28, 9, 0, 0).unwrap();
    let clock = TestClock::new(t0);
    let app = build_app_router(
        InMemoryWorklineStore::with_clock(clock.as_clock_fn()),
        TEST_TOKEN,
        None,
    );

    let (_, thread): (_, Thread) = authed_json(
        &app,
        Method::POST,
        "/api/v1/threads",
        Some(json!({ "name": "Ops" })),
    )
    .await;

    let (_, pinned_older): (_, Note) = authed_json(
        &app,
        Method::POST,
        "/api/v1/notes",
        Some(json!({
            "content": "Pinned VPS memory budget: 128MB",
            "thread_id": thread.id,
            "is_pinned": true
        })),
    )
    .await;

    clock.set(t1);
    let (_, newer_unpinned): (_, Note) = authed_json(
        &app,
        Method::POST,
        "/api/v1/notes",
        Some(json!({
            "content": "Check LAN Tailscale connectivity"
        })),
    )
    .await;

    // Pinned notes sort ahead of newer unpinned notes in overview recent_notes.
    let (_, overview): (_, TodayOverviewResponse) =
        authed_json(&app, Method::GET, "/api/v1/overview", None).await;
    assert_eq!(overview.recent_notes.len(), 2);
    assert_eq!(overview.recent_notes[0].id, pinned_older.id);
    assert_eq!(overview.recent_notes[1].id, newer_unpinned.id);

    // Case-insensitive `q` filter on overview and `/api/v1/notes`.
    let (_, search_overview): (_, TodayOverviewResponse) = authed_json(
        &app,
        Method::GET,
        "/api/v1/overview?q=tailscale&recent_notes_limit=1",
        None,
    )
    .await;
    assert_eq!(search_overview.recent_notes.len(), 1);
    assert_eq!(search_overview.recent_notes[0].id, newer_unpinned.id);

    let (_, pinned_only): (_, Vec<Note>) = authed_json(
        &app,
        Method::GET,
        "/api/v1/notes?pinned_only=true",
        None,
    )
    .await;
    assert_eq!(pinned_only.len(), 1);
    assert_eq!(pinned_only[0].id, pinned_older.id);

    // Clear thread_id moves note back to unassigned inbox.
    let (_, detached): (_, Note) = authed_json(
        &app,
        Method::PATCH,
        &format!("/api/v1/notes/{}", pinned_older.id),
        Some(json!({ "clear_thread_id": true })),
    )
    .await;
    assert_eq!(detached.thread_id, None);

    let (_, unassigned): (_, Vec<Note>) =
        authed_json(&app, Method::GET, "/api/v1/notes?unassigned=true", None).await;
    assert_eq!(unassigned.len(), 2);
}

#[tokio::test]
async fn validation_and_bad_request_responses_return_json_errors() {
    let app = build_app_router(InMemoryWorklineStore::new(), TEST_TOKEN, None);

    // Blank thread name -> 400 JSON.
    let (status, err): (_, Value) = authed_json(
        &app,
        Method::POST,
        "/api/v1/threads",
        Some(json!({ "name": "   " })),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert!(err["error"].is_string());

    // Blank note content -> 400 JSON.
    let (status, err): (_, Value) = authed_json(
        &app,
        Method::POST,
        "/api/v1/notes",
        Some(json!({ "content": "\n\t  " })),
    )
    .await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert!(err["error"].is_string());

    // Invalid UUID path parameter -> 400 JSON.
    let (status, err): (_, Value) =
        authed_json(&app, Method::GET, "/api/v1/threads/not-a-uuid", None).await;
    assert_eq!(status, StatusCode::BAD_REQUEST);
    assert!(err["error"].is_string());
}

#[test]
fn deployment_artifacts_enforce_low_memory_postgres_and_isolated_rust_workspace() {
    let manifest_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));

    let compose = fs::read_to_string(manifest_dir.join("docker-compose.yml"))
        .expect("read docker-compose.yml");
    assert!(compose.contains("postgres:17-alpine"));
    assert!(compose.contains("mem_limit: 160m"));
    assert!(compose.contains("shared_buffers=48MB"));
    assert!(compose.contains("max_connections=20"));
    assert!(compose.contains("mem_limit: 128m"));
    assert!(compose.contains("127.0.0.1:8310:8310"));
    assert!(!compose.contains("5432:5432"));

    let dockerfile =
        fs::read_to_string(manifest_dir.join("Dockerfile")).expect("read Dockerfile");
    assert!(
        dockerfile.contains("CARGO_BUILD_JOBS=1") || dockerfile.contains("CARGO_BUILD_JOBS=2")
    );
    assert!(dockerfile.contains("\"crates/workline-types\""));
    assert!(dockerfile.contains("\"services/workline-server\""));
    assert!(!dockerfile.contains("tauri-plugin-keeldesk"));
    assert!(!dockerfile.contains("env-workbench"));
    assert!(dockerfile.contains("debian:bookworm-slim"));
    assert!(dockerfile.contains("ca-certificates"));

    assert!(manifest_dir.join(".env.example").is_file());
}

