use std::{path::PathBuf, sync::Arc};

use axum::{
    extract::State,
    http::{header, Method, StatusCode},
    middleware,
    routing::{get, patch, post},
    Json, Router,
};
use tower_http::{
    cors::{Any, CorsLayer},
    services::{ServeDir, ServeFile},
    trace::TraceLayer,
};
use uuid::Uuid;
use workline_types::{
    AppendNoteToThreadDocRequest, AppendNoteToThreadDocResponse, ConvertNoteToTaskRequest,
    ConvertNoteToTaskResponse, CreateNoteRequest, CreateTaskRequest, CreateThreadRequest,
    DeferThreadReviewRequest, HealthResponse, Note, Task, Thread, ThreadDetailResponse,
    TodayOverviewResponse, UpdateNoteRequest, UpdateTaskRequest, UpdateThreadRequest,
};

use crate::{
    auth::require_bearer_auth,
    error::{ApiError, ApiJson, ApiPath, ApiQuery, OptionalApiJson},
    store::{
        AnyWorklineStore, ListNotesParams, ListTasksParams, ListThreadsParams, OverviewParams,
        ThreadDetailParams, WorklineStore,
    },
};

#[derive(Clone)]
pub struct AppState {
    pub store: AnyWorklineStore,
    pub api_token: Arc<str>,
}

#[derive(Clone)]
pub struct RouterConfig {
    pub store: AnyWorklineStore,
    pub api_token: String,
    pub static_dir: Option<PathBuf>,
}

/// Builds the complete Workline Axum `Router` (public `/healthz`, Bearer-protected `/api/v1/*`,
/// JSON `404` for unmatched `/api/*` paths, CORS, and optional SPA static asset fallback).
pub fn build_app_router(
    store: impl Into<AnyWorklineStore>,
    api_token: impl Into<String>,
    static_dir: Option<PathBuf>,
) -> Router {
    build_app_router_with_config(RouterConfig {
        store: store.into(),
        api_token: api_token.into(),
        static_dir,
    })
}

pub fn build_app_router_with_config(config: RouterConfig) -> Router {
    let state = AppState {
        store: config.store,
        api_token: Arc::from(config.api_token.trim()),
    };

    let api_v1 = Router::new()
        .route("/overview", get(get_overview))
        .route("/threads", get(list_threads).post(create_thread))
        .route("/threads/{id}", get(get_thread_detail).patch(update_thread))
        .route("/threads/{id}/resume", post(resume_thread))
        .route("/threads/{id}/defer", post(defer_thread_review))
        .route("/tasks", get(list_tasks).post(create_task))
        .route("/tasks/{id}", patch(update_task))
        .route("/notes", get(list_notes).post(create_note))
        .route("/notes/{id}", patch(update_note))
        .route(
            "/notes/{id}/convert-to-task",
            post(convert_note_to_task),
        )
        .route(
            "/notes/{id}/append-to-thread-doc",
            post(append_note_to_thread_doc),
        )
        .fallback(api_not_found)
        .layer(middleware::from_fn_with_state(
            state.clone(),
            require_bearer_auth,
        ));

    let api = Router::new().nest("/v1", api_v1).fallback(api_not_found);

    let app = Router::new()
        .route("/healthz", get(healthz))
        .nest("/api", api)
        .with_state(state);

    let app = match config
        .static_dir
        .filter(|dir| dir.is_dir() && dir.join("index.html").is_file())
    {
        Some(dir) => {
            let index_file = dir.join("index.html");
            let static_service = ServeDir::new(dir).fallback(ServeFile::new(index_file));
            app.fallback_service(static_service)
        }
        None => app.fallback(api_not_found),
    };

    app.layer(build_cors_layer())
        .layer(TraceLayer::new_for_http())
}

fn build_cors_layer() -> CorsLayer {
    CorsLayer::new()
        .allow_origin(Any)
        .allow_methods([
            Method::GET,
            Method::POST,
            Method::PATCH,
            Method::PUT,
            Method::DELETE,
            Method::OPTIONS,
        ])
        .allow_headers([
            header::AUTHORIZATION,
            header::CONTENT_TYPE,
            header::ACCEPT,
        ])
}

async fn healthz() -> Json<HealthResponse> {
    Json(HealthResponse {
        ok: true,
        service: "workline-server".to_string(),
        version: env!("CARGO_PKG_VERSION").to_string(),
    })
}

async fn api_not_found() -> ApiError {
    ApiError::NotFound("Not found".to_string())
}

async fn get_overview(
    State(state): State<AppState>,
    ApiQuery(params): ApiQuery<OverviewParams>,
) -> Result<Json<TodayOverviewResponse>, ApiError> {
    let overview = state.store.get_overview(params).await?;
    Ok(Json(overview))
}

async fn list_threads(
    State(state): State<AppState>,
    ApiQuery(params): ApiQuery<ListThreadsParams>,
) -> Result<Json<Vec<Thread>>, ApiError> {
    let threads = state.store.list_threads(params.mode).await?;
    Ok(Json(threads))
}

async fn create_thread(
    State(state): State<AppState>,
    ApiJson(req): ApiJson<CreateThreadRequest>,
) -> Result<(StatusCode, Json<Thread>), ApiError> {
    let thread = state.store.create_thread(req).await?;
    Ok((StatusCode::CREATED, Json(thread)))
}

async fn get_thread_detail(
    State(state): State<AppState>,
    ApiPath(id): ApiPath<Uuid>,
    ApiQuery(params): ApiQuery<ThreadDetailParams>,
) -> Result<Json<ThreadDetailResponse>, ApiError> {
    let detail = state.store.get_thread_detail(id, params).await?;
    Ok(Json(detail))
}

async fn update_thread(
    State(state): State<AppState>,
    ApiPath(id): ApiPath<Uuid>,
    ApiJson(req): ApiJson<UpdateThreadRequest>,
) -> Result<Json<Thread>, ApiError> {
    let thread = state.store.update_thread(id, req).await?;
    Ok(Json(thread))
}

async fn resume_thread(
    State(state): State<AppState>,
    ApiPath(id): ApiPath<Uuid>,
) -> Result<Json<Thread>, ApiError> {
    let thread = state.store.resume_thread(id).await?;
    Ok(Json(thread))
}

async fn defer_thread_review(
    State(state): State<AppState>,
    ApiPath(id): ApiPath<Uuid>,
    OptionalApiJson(req): OptionalApiJson<DeferThreadReviewRequest>,
) -> Result<Json<Thread>, ApiError> {
    let thread = state
        .store
        .defer_thread_review(id, req.unwrap_or_default())
        .await?;
    Ok(Json(thread))
}

async fn list_tasks(
    State(state): State<AppState>,
    ApiQuery(params): ApiQuery<ListTasksParams>,
) -> Result<Json<Vec<Task>>, ApiError> {
    let tasks = state.store.list_tasks(params).await?;
    Ok(Json(tasks))
}

async fn create_task(
    State(state): State<AppState>,
    ApiJson(req): ApiJson<CreateTaskRequest>,
) -> Result<(StatusCode, Json<Task>), ApiError> {
    let task = state.store.create_task(req).await?;
    Ok((StatusCode::CREATED, Json(task)))
}

async fn update_task(
    State(state): State<AppState>,
    ApiPath(id): ApiPath<Uuid>,
    ApiJson(req): ApiJson<UpdateTaskRequest>,
) -> Result<Json<Task>, ApiError> {
    let task = state.store.update_task(id, req).await?;
    Ok(Json(task))
}

async fn list_notes(
    State(state): State<AppState>,
    ApiQuery(params): ApiQuery<ListNotesParams>,
) -> Result<Json<Vec<Note>>, ApiError> {
    let notes = state.store.list_notes(params).await?;
    Ok(Json(notes))
}

async fn create_note(
    State(state): State<AppState>,
    ApiJson(req): ApiJson<CreateNoteRequest>,
) -> Result<(StatusCode, Json<Note>), ApiError> {
    let note = state.store.create_note(req).await?;
    Ok((StatusCode::CREATED, Json(note)))
}

async fn update_note(
    State(state): State<AppState>,
    ApiPath(id): ApiPath<Uuid>,
    ApiJson(req): ApiJson<UpdateNoteRequest>,
) -> Result<Json<Note>, ApiError> {
    let note = state.store.update_note(id, req).await?;
    Ok(Json(note))
}

async fn convert_note_to_task(
    State(state): State<AppState>,
    ApiPath(id): ApiPath<Uuid>,
    ApiJson(req): ApiJson<ConvertNoteToTaskRequest>,
) -> Result<Json<ConvertNoteToTaskResponse>, ApiError> {
    let res = state.store.convert_note_to_task(id, req).await?;
    Ok(Json(res))
}

async fn append_note_to_thread_doc(
    State(state): State<AppState>,
    ApiPath(id): ApiPath<Uuid>,
    ApiJson(req): ApiJson<AppendNoteToThreadDocRequest>,
) -> Result<Json<AppendNoteToThreadDocResponse>, ApiError> {
    let res = state.store.append_note_to_thread_doc(id, req).await?;
    Ok(Json(res))
}
