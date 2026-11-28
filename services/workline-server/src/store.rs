use std::future::Future;

use chrono::{DateTime, NaiveDate, Utc};
use serde::Deserialize;
use uuid::Uuid;
use workline_types::{
    apply_task_status_transition, apply_task_subtasks_update, compute_deferred_review_date,
    AppendNoteToThreadDocRequest, AppendNoteToThreadDocResponse, ConvertNoteToTaskRequest,
    ConvertNoteToTaskResponse, CreateNoteRequest, CreateTaskRequest, CreateThreadRequest,
    DeferPreset, DeferThreadReviewRequest, Note, Task, TaskStatus, Thread, ThreadDetailResponse,
    ThreadMode, ThreadScope, TodayOverviewResponse, UpdateNoteRequest, UpdateTaskRequest,
    UpdateThreadRequest,
};

use crate::{
    error::{StoreError, StoreResult},
    memory_store::InMemoryWorklineStore,
    pg_store::PgWorklineStore,
};

pub const DEFAULT_RECENT_NOTES_LIMIT: usize = 50;
pub const DEFAULT_COMPLETED_TASKS_LIMIT: usize = 100;
pub const MAX_DERIVED_TASK_TITLE_CHARS: usize = 160;

#[derive(Debug, Clone, Default, Deserialize)]
pub struct OverviewParams {
    #[serde(default)]
    pub today: Option<NaiveDate>,
    #[serde(default)]
    pub scope: Option<ThreadScope>,
    #[serde(default)]
    pub q: Option<String>,
    #[serde(default)]
    pub recent_notes_limit: Option<usize>,
}

#[derive(Debug, Clone, Default, Deserialize)]
pub struct ListThreadsParams {
    #[serde(default)]
    pub mode: Option<ThreadMode>,
}

#[derive(Debug, Clone, Default, Deserialize)]
pub struct ThreadDetailParams {
    #[serde(default)]
    pub include_archived_notes: Option<bool>,
    #[serde(default)]
    pub completed_from: Option<NaiveDate>,
    #[serde(default)]
    pub completed_to: Option<NaiveDate>,
    #[serde(default)]
    pub completed_limit: Option<usize>,
}

#[derive(Debug, Clone, Default, Deserialize)]
pub struct ListTasksParams {
    #[serde(default)]
    pub thread_id: Option<Uuid>,
    #[serde(default)]
    pub status: Option<TaskStatus>,
    #[serde(default)]
    pub include_done: Option<bool>,
    #[serde(default)]
    pub completed_from: Option<NaiveDate>,
    #[serde(default)]
    pub completed_to: Option<NaiveDate>,
}

#[derive(Debug, Clone, Default, Deserialize)]
pub struct ListNotesParams {
    #[serde(default)]
    pub q: Option<String>,
    #[serde(default)]
    pub thread_id: Option<Uuid>,
    #[serde(default)]
    pub unassigned: Option<bool>,
    #[serde(default)]
    pub include_archived: Option<bool>,
    #[serde(default)]
    pub pinned_only: Option<bool>,
    #[serde(default)]
    pub limit: Option<usize>,
}

pub trait WorklineStore: Send + Sync + 'static {
    fn get_overview(
        &self,
        params: OverviewParams,
    ) -> impl Future<Output = StoreResult<TodayOverviewResponse>> + Send;

    fn list_threads(
        &self,
        mode: Option<ThreadMode>,
    ) -> impl Future<Output = StoreResult<Vec<Thread>>> + Send;

    fn create_thread(
        &self,
        req: CreateThreadRequest,
    ) -> impl Future<Output = StoreResult<Thread>> + Send;

    fn get_thread_detail(
        &self,
        id: Uuid,
        params: ThreadDetailParams,
    ) -> impl Future<Output = StoreResult<ThreadDetailResponse>> + Send;

    fn update_thread(
        &self,
        id: Uuid,
        req: UpdateThreadRequest,
    ) -> impl Future<Output = StoreResult<Thread>> + Send;

    fn resume_thread(&self, id: Uuid) -> impl Future<Output = StoreResult<Thread>> + Send;

    fn defer_thread_review(
        &self,
        id: Uuid,
        req: DeferThreadReviewRequest,
    ) -> impl Future<Output = StoreResult<Thread>> + Send;

    fn list_tasks(
        &self,
        params: ListTasksParams,
    ) -> impl Future<Output = StoreResult<Vec<Task>>> + Send;

    fn create_task(&self, req: CreateTaskRequest) -> impl Future<Output = StoreResult<Task>> + Send;

    fn update_task(
        &self,
        id: Uuid,
        req: UpdateTaskRequest,
    ) -> impl Future<Output = StoreResult<Task>> + Send;

    fn list_notes(
        &self,
        params: ListNotesParams,
    ) -> impl Future<Output = StoreResult<Vec<Note>>> + Send;

    fn create_note(&self, req: CreateNoteRequest) -> impl Future<Output = StoreResult<Note>> + Send;

    fn update_note(
        &self,
        id: Uuid,
        req: UpdateNoteRequest,
    ) -> impl Future<Output = StoreResult<Note>> + Send;

    fn convert_note_to_task(
        &self,
        note_id: Uuid,
        req: ConvertNoteToTaskRequest,
    ) -> impl Future<Output = StoreResult<ConvertNoteToTaskResponse>> + Send;

    fn append_note_to_thread_doc(
        &self,
        note_id: Uuid,
        req: AppendNoteToThreadDocRequest,
    ) -> impl Future<Output = StoreResult<AppendNoteToThreadDocResponse>> + Send;
}

/// Cloneable concrete wrapper over `PgWorklineStore` and `InMemoryWorklineStore`.
#[derive(Clone)]
pub enum AnyWorklineStore {
    Postgres(PgWorklineStore),
    Memory(InMemoryWorklineStore),
}

impl From<PgWorklineStore> for AnyWorklineStore {
    fn from(store: PgWorklineStore) -> Self {
        Self::Postgres(store)
    }
}

impl From<InMemoryWorklineStore> for AnyWorklineStore {
    fn from(store: InMemoryWorklineStore) -> Self {
        Self::Memory(store)
    }
}

impl WorklineStore for AnyWorklineStore {
    async fn get_overview(&self, params: OverviewParams) -> StoreResult<TodayOverviewResponse> {
        match self {
            Self::Postgres(s) => s.get_overview(params).await,
            Self::Memory(s) => s.get_overview(params).await,
        }
    }

    async fn list_threads(&self, mode: Option<ThreadMode>) -> StoreResult<Vec<Thread>> {
        match self {
            Self::Postgres(s) => s.list_threads(mode).await,
            Self::Memory(s) => s.list_threads(mode).await,
        }
    }

    async fn create_thread(&self, req: CreateThreadRequest) -> StoreResult<Thread> {
        match self {
            Self::Postgres(s) => s.create_thread(req).await,
            Self::Memory(s) => s.create_thread(req).await,
        }
    }

    async fn get_thread_detail(
        &self,
        id: Uuid,
        params: ThreadDetailParams,
    ) -> StoreResult<ThreadDetailResponse> {
        match self {
            Self::Postgres(s) => s.get_thread_detail(id, params).await,
            Self::Memory(s) => s.get_thread_detail(id, params).await,
        }
    }

    async fn update_thread(&self, id: Uuid, req: UpdateThreadRequest) -> StoreResult<Thread> {
        match self {
            Self::Postgres(s) => s.update_thread(id, req).await,
            Self::Memory(s) => s.update_thread(id, req).await,
        }
    }

    async fn resume_thread(&self, id: Uuid) -> StoreResult<Thread> {
        match self {
            Self::Postgres(s) => s.resume_thread(id).await,
            Self::Memory(s) => s.resume_thread(id).await,
        }
    }

    async fn defer_thread_review(
        &self,
        id: Uuid,
        req: DeferThreadReviewRequest,
    ) -> StoreResult<Thread> {
        match self {
            Self::Postgres(s) => s.defer_thread_review(id, req).await,
            Self::Memory(s) => s.defer_thread_review(id, req).await,
        }
    }

    async fn list_tasks(&self, params: ListTasksParams) -> StoreResult<Vec<Task>> {
        match self {
            Self::Postgres(s) => s.list_tasks(params).await,
            Self::Memory(s) => s.list_tasks(params).await,
        }
    }

    async fn create_task(&self, req: CreateTaskRequest) -> StoreResult<Task> {
        match self {
            Self::Postgres(s) => s.create_task(req).await,
            Self::Memory(s) => s.create_task(req).await,
        }
    }

    async fn update_task(&self, id: Uuid, req: UpdateTaskRequest) -> StoreResult<Task> {
        match self {
            Self::Postgres(s) => s.update_task(id, req).await,
            Self::Memory(s) => s.update_task(id, req).await,
        }
    }

    async fn list_notes(&self, params: ListNotesParams) -> StoreResult<Vec<Note>> {
        match self {
            Self::Postgres(s) => s.list_notes(params).await,
            Self::Memory(s) => s.list_notes(params).await,
        }
    }

    async fn create_note(&self, req: CreateNoteRequest) -> StoreResult<Note> {
        match self {
            Self::Postgres(s) => s.create_note(req).await,
            Self::Memory(s) => s.create_note(req).await,
        }
    }

    async fn update_note(&self, id: Uuid, req: UpdateNoteRequest) -> StoreResult<Note> {
        match self {
            Self::Postgres(s) => s.update_note(id, req).await,
            Self::Memory(s) => s.update_note(id, req).await,
        }
    }

    async fn convert_note_to_task(
        &self,
        note_id: Uuid,
        req: ConvertNoteToTaskRequest,
    ) -> StoreResult<ConvertNoteToTaskResponse> {
        match self {
            Self::Postgres(s) => s.convert_note_to_task(note_id, req).await,
            Self::Memory(s) => s.convert_note_to_task(note_id, req).await,
        }
    }

    async fn append_note_to_thread_doc(
        &self,
        note_id: Uuid,
        req: AppendNoteToThreadDocRequest,
    ) -> StoreResult<AppendNoteToThreadDocResponse> {
        match self {
            Self::Postgres(s) => s.append_note_to_thread_doc(note_id, req).await,
            Self::Memory(s) => s.append_note_to_thread_doc(note_id, req).await,
        }
    }
}

pub(crate) fn thread_scope_to_str(scope: ThreadScope) -> &'static str {
    match scope {
        ThreadScope::Work => "work",
        ThreadScope::Life => "life",
    }
}

pub(crate) fn thread_scope_from_str(raw: &str) -> StoreResult<ThreadScope> {
    match raw {
        "work" => Ok(ThreadScope::Work),
        "life" => Ok(ThreadScope::Life),
        other => Err(StoreError::Internal(format!(
            "Unknown thread scope in database: '{other}'"
        ))),
    }
}

pub(crate) fn thread_mode_to_str(mode: ThreadMode) -> &'static str {
    match mode {
        ThreadMode::Active => "active",
        ThreadMode::Maintain => "maintain",
        ThreadMode::Paused => "paused",
        ThreadMode::Archived => "archived",
    }
}

pub(crate) fn thread_mode_from_str(raw: &str) -> StoreResult<ThreadMode> {
    match raw {
        "active" => Ok(ThreadMode::Active),
        "maintain" => Ok(ThreadMode::Maintain),
        "paused" => Ok(ThreadMode::Paused),
        "archived" => Ok(ThreadMode::Archived),
        other => Err(StoreError::Internal(format!(
            "Unknown thread mode in database: '{other}'"
        ))),
    }
}

pub(crate) fn task_status_to_str(status: TaskStatus) -> &'static str {
    match status {
        TaskStatus::Todo => "todo",
        TaskStatus::Doing => "doing",
        TaskStatus::Waiting => "waiting",
        TaskStatus::Done => "done",
    }
}

pub(crate) fn task_status_from_str(raw: &str) -> StoreResult<TaskStatus> {
    match raw {
        "todo" => Ok(TaskStatus::Todo),
        "doing" => Ok(TaskStatus::Doing),
        "waiting" => Ok(TaskStatus::Waiting),
        "done" => Ok(TaskStatus::Done),
        other => Err(StoreError::Internal(format!(
            "Unknown task status in database: '{other}'"
        ))),
    }
}

pub(crate) fn open_task_status_rank(status: TaskStatus) -> u8 {
    match status {
        TaskStatus::Doing => 0,
        TaskStatus::Waiting => 1,
        TaskStatus::Todo => 2,
        TaskStatus::Done => 3,
    }
}

pub(crate) fn effective_include_done(params: &ListTasksParams) -> bool {
    params.include_done.unwrap_or_else(|| {
        params.status == Some(TaskStatus::Done)
            || params.completed_from.is_some()
            || params.completed_to.is_some()
    })
}

pub(crate) fn completed_date_matches(
    completed_at: Option<DateTime<Utc>>,
    completed_from: Option<NaiveDate>,
    completed_to: Option<NaiveDate>,
) -> bool {
    if completed_from.is_none() && completed_to.is_none() {
        return true;
    }
    let Some(ts) = completed_at else {
        return false;
    };
    let day = ts.date_naive();
    if let Some(from) = completed_from {
        if day < from {
            return false;
        }
    }
    if let Some(to) = completed_to {
        if day > to {
            return false;
        }
    }
    true
}

pub(crate) fn build_new_thread(req: CreateThreadRequest, now: DateTime<Utc>) -> StoreResult<Thread> {
    if req.name.trim().is_empty() {
        return Err(StoreError::BadRequest(
            "Thread name must not be empty".to_string(),
        ));
    }
    Ok(Thread {
        id: Uuid::new_v4(),
        name: req.name,
        scope: req.scope.unwrap_or_default(),
        mode: req.mode.unwrap_or_default(),
        pinned_doc: req.pinned_doc.unwrap_or_default(),
        milestones: req.milestones.unwrap_or_default(),
        pause_note: req.pause_note.unwrap_or_default(),
        next_review_date: req.next_review_date,
        sort_order: req.sort_order.unwrap_or(0),
        updated_at: now,
    })
}

pub(crate) fn apply_thread_patch(
    thread: &mut Thread,
    req: UpdateThreadRequest,
    now: DateTime<Utc>,
) -> StoreResult<()> {
    if let Some(name) = req.name {
        if name.trim().is_empty() {
            return Err(StoreError::BadRequest(
                "Thread name must not be empty".to_string(),
            ));
        }
        thread.name = name;
    }
    if let Some(scope) = req.scope {
        thread.scope = scope;
    }
    if let Some(mode) = req.mode {
        thread.mode = mode;
    }
    if let Some(pinned_doc) = req.pinned_doc {
        thread.pinned_doc = pinned_doc;
    }
    if let Some(milestones) = req.milestones {
        thread.milestones = milestones;
    }
    if let Some(pause_note) = req.pause_note {
        thread.pause_note = pause_note;
    }
    if req.clear_next_review_date == Some(true) {
        thread.next_review_date = None;
    } else if let Some(date) = req.next_review_date {
        thread.next_review_date = Some(date);
    }
    if let Some(sort_order) = req.sort_order {
        thread.sort_order = sort_order;
    }
    thread.updated_at = now;
    Ok(())
}

pub(crate) fn apply_thread_resume(thread: &mut Thread, now: DateTime<Utc>) {
    thread.mode = ThreadMode::Active;
    thread.next_review_date = None;
    thread.updated_at = now;
}

pub(crate) fn apply_thread_defer(
    thread: &mut Thread,
    req: DeferThreadReviewRequest,
    now: DateTime<Utc>,
) {
    thread.mode = ThreadMode::Paused;
    let base_today = req.today.unwrap_or_else(|| now.date_naive());
    let preset = req.preset.unwrap_or(DeferPreset::TwoWeeks);
    let next_date = req
        .next_review_date
        .unwrap_or_else(|| compute_deferred_review_date(base_today, preset));
    thread.next_review_date = Some(next_date);
    thread.updated_at = now;
}

pub(crate) fn build_new_task(req: CreateTaskRequest, now: DateTime<Utc>) -> StoreResult<Task> {
    if req.title.trim().is_empty() {
        return Err(StoreError::BadRequest(
            "Task title must not be empty".to_string(),
        ));
    }
    let mut task = Task {
        id: Uuid::new_v4(),
        thread_id: req.thread_id,
        title: req.title,
        status: TaskStatus::Todo,
        waiting_note: String::new(),
        waiting_since: None,
        subtasks: Vec::new(),
        sort_order: req.sort_order.unwrap_or(0),
        created_at: now,
        completed_at: None,
    };

    let initial_status = req.status.unwrap_or(TaskStatus::Todo);
    apply_task_status_transition(&mut task, initial_status, req.waiting_note, now);

    if let Some(subtasks) = req.subtasks {
        apply_task_subtasks_update(&mut task, subtasks);
    }

    Ok(task)
}

pub(crate) fn apply_task_patch(
    task: &mut Task,
    req: UpdateTaskRequest,
    now: DateTime<Utc>,
) -> StoreResult<()> {
    if let Some(thread_id) = req.thread_id {
        task.thread_id = thread_id;
    }
    if let Some(title) = req.title {
        if title.trim().is_empty() {
            return Err(StoreError::BadRequest(
                "Task title must not be empty".to_string(),
            ));
        }
        task.title = title;
    }
    if let Some(status) = req.status {
        apply_task_status_transition(task, status, req.waiting_note, now);
    } else if let Some(waiting_note) = req.waiting_note {
        task.waiting_note = waiting_note;
    }
    if let Some(subtasks) = req.subtasks {
        apply_task_subtasks_update(task, subtasks);
    }
    if let Some(sort_order) = req.sort_order {
        task.sort_order = sort_order;
    }
    Ok(())
}

pub(crate) fn build_new_note(req: CreateNoteRequest, now: DateTime<Utc>) -> StoreResult<Note> {
    if req.content.trim().is_empty() {
        return Err(StoreError::BadRequest(
            "Note content must not be empty".to_string(),
        ));
    }
    Ok(Note {
        id: Uuid::new_v4(),
        thread_id: req.thread_id,
        content: req.content,
        is_pinned: req.is_pinned.unwrap_or(false),
        is_archived: false,
        created_at: now,
        updated_at: now,
    })
}

pub(crate) fn apply_note_patch(
    note: &mut Note,
    req: UpdateNoteRequest,
    now: DateTime<Utc>,
) -> StoreResult<()> {
    if let Some(content) = req.content {
        if content.trim().is_empty() {
            return Err(StoreError::BadRequest(
                "Note content must not be empty".to_string(),
            ));
        }
        note.content = content;
    }
    if req.clear_thread_id == Some(true) {
        note.thread_id = None;
    } else if let Some(thread_id) = req.thread_id {
        note.thread_id = Some(thread_id);
    }
    if let Some(is_pinned) = req.is_pinned {
        note.is_pinned = is_pinned;
    }
    if let Some(is_archived) = req.is_archived {
        note.is_archived = is_archived;
    }
    note.updated_at = now;
    Ok(())
}

pub(crate) fn derive_task_title_from_note(
    explicit_title: Option<&str>,
    note_content: &str,
) -> StoreResult<String> {
    if let Some(explicit) = explicit_title.map(str::trim).filter(|s| !s.is_empty()) {
        return Ok(explicit.to_string());
    }
    let first_line = note_content
        .lines()
        .map(str::trim)
        .find(|line| !line.is_empty())
        .ok_or_else(|| {
            StoreError::BadRequest("Cannot derive task title from empty note content".to_string())
        })?;
    Ok(first_line
        .chars()
        .take(MAX_DERIVED_TASK_TITLE_CHARS)
        .collect())
}
