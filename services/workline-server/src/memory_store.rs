use std::{
    cmp::Reverse,
    collections::HashMap,
    sync::{Arc, RwLock},
};

use chrono::{DateTime, Utc};
use uuid::Uuid;
use workline_types::{
    append_note_to_pinned_doc, compute_days_waited, is_paused_thread_due,
    is_today_actionable_thread, AppendNoteToThreadDocRequest, AppendNoteToThreadDocResponse,
    ConvertNoteToTaskRequest, ConvertNoteToTaskResponse, CreateNoteRequest, CreateTaskRequest,
    CreateThreadRequest, DeferThreadReviewRequest, Note, Task, TaskStatus, Thread,
    ThreadDetailResponse, ThreadMode, TodayOverviewResponse, UpdateNoteRequest, UpdateTaskRequest,
    UpdateThreadRequest, WaitingTaskView,
};

use crate::{
    error::{StoreError, StoreResult},
    store::{
        apply_note_patch, apply_task_patch, apply_thread_defer, apply_thread_patch,
        apply_thread_resume, build_new_note, build_new_task, build_new_thread,
        completed_date_matches, derive_task_title_from_note, effective_include_done,
        open_task_status_rank, ListNotesParams, ListTasksParams, OverviewParams,
        ThreadDetailParams, WorklineStore, DEFAULT_COMPLETED_TASKS_LIMIT,
        DEFAULT_RECENT_NOTES_LIMIT,
    },
};

pub type Clock = Arc<dyn Fn() -> DateTime<Utc> + Send + Sync>;

#[derive(Default)]
struct MemoryState {
    threads: HashMap<Uuid, Thread>,
    tasks: HashMap<Uuid, Task>,
    notes: HashMap<Uuid, Note>,
}

#[derive(Clone)]
pub struct InMemoryWorklineStore {
    state: Arc<RwLock<MemoryState>>,
    clock: Clock,
}

impl Default for InMemoryWorklineStore {
    fn default() -> Self {
        Self::new()
    }
}

impl InMemoryWorklineStore {
    pub fn new() -> Self {
        Self::with_clock(Arc::new(Utc::now))
    }

    pub fn with_clock(clock: Clock) -> Self {
        Self {
            state: Arc::new(RwLock::new(MemoryState::default())),
            clock,
        }
    }

    fn now(&self) -> DateTime<Utc> {
        (self.clock)()
    }
}

impl WorklineStore for InMemoryWorklineStore {
    async fn get_overview(&self, params: OverviewParams) -> StoreResult<TodayOverviewResponse> {
        let now = self.now();
        let today = params.today.unwrap_or_else(|| now.date_naive());
        let recent_notes_limit = params
            .recent_notes_limit
            .unwrap_or(DEFAULT_RECENT_NOTES_LIMIT);
        let needle_lower = params
            .q
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_lowercase);

        let guard = self
            .state
            .read()
            .unwrap_or_else(|poisoned| poisoned.into_inner());

        let mut threads: Vec<Thread> = guard
            .threads
            .values()
            .filter(|th| {
                th.mode != ThreadMode::Archived && params.scope.is_none_or(|s| th.scope == s)
            })
            .cloned()
            .collect();
        threads.sort_by_key(|th| (th.sort_order, Reverse(th.updated_at), th.id));

        let mut due_paused_threads: Vec<Thread> = threads
            .iter()
            .filter(|th| is_paused_thread_due(th, today))
            .cloned()
            .collect();
        due_paused_threads.sort_by_key(|th| {
            (
                th.next_review_date,
                th.sort_order,
                Reverse(th.updated_at),
                th.id,
            )
        });

        let mut doing_tasks = Vec::new();
        let mut todo_tasks = Vec::new();
        let mut waiting_tasks = Vec::new();

        for task in guard.tasks.values() {
            let Some(thread) = guard.threads.get(&task.thread_id) else {
                continue;
            };
            if thread.mode == ThreadMode::Archived {
                continue;
            }
            if params.scope.is_some_and(|s| thread.scope != s) {
                continue;
            }

            match task.status {
                TaskStatus::Doing if is_today_actionable_thread(thread.mode) => {
                    doing_tasks.push(task.clone());
                }
                TaskStatus::Todo if is_today_actionable_thread(thread.mode) => {
                    todo_tasks.push(task.clone());
                }
                TaskStatus::Waiting => {
                    waiting_tasks.push(WaitingTaskView {
                        days_waited: compute_days_waited(task.waiting_since, now),
                        thread_name: thread.name.clone(),
                        thread_mode: thread.mode,
                        from_paused_thread: thread.mode == ThreadMode::Paused,
                        task: task.clone(),
                    });
                }
                _ => {}
            }
        }

        doing_tasks.sort_by_key(|tk| (tk.sort_order, tk.created_at, tk.id));
        todo_tasks.sort_by_key(|tk| (tk.sort_order, tk.created_at, tk.id));
        waiting_tasks.sort_by_key(|wv| {
            (
                wv.task.waiting_since.is_none(),
                wv.task.waiting_since,
                wv.task.sort_order,
                wv.task.created_at,
                wv.task.id,
            )
        });

        let mut recent_notes: Vec<Note> = guard
            .notes
            .values()
            .filter(|n| {
                if n.is_archived {
                    return false;
                }
                if let Some(scope) = params.scope {
                    if let Some(tid) = n.thread_id {
                        if !guard.threads.get(&tid).is_some_and(|th| th.scope == scope) {
                            return false;
                        }
                    }
                }
                if let Some(ref needle) = needle_lower {
                    if !n.content.to_lowercase().contains(needle) {
                        return false;
                    }
                }
                true
            })
            .cloned()
            .collect();
        recent_notes.sort_by_key(|n| {
            (
                Reverse(n.is_pinned),
                Reverse(n.updated_at),
                Reverse(n.created_at),
                n.id,
            )
        });
        recent_notes.truncate(recent_notes_limit);

        Ok(TodayOverviewResponse {
            today,
            doing_tasks,
            todo_tasks,
            waiting_tasks,
            due_paused_threads,
            recent_notes,
            threads,
        })
    }

    async fn list_threads(&self, mode: Option<ThreadMode>) -> StoreResult<Vec<Thread>> {
        let guard = self
            .state
            .read()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        let mut threads: Vec<Thread> = guard
            .threads
            .values()
            .filter(|th| mode.is_none_or(|m| th.mode == m))
            .cloned()
            .collect();
        threads.sort_by_key(|th| (th.sort_order, Reverse(th.updated_at), th.id));
        Ok(threads)
    }

    async fn create_thread(&self, req: CreateThreadRequest) -> StoreResult<Thread> {
        let now = self.now();
        let thread = build_new_thread(req, now)?;
        let mut guard = self
            .state
            .write()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        guard.threads.insert(thread.id, thread.clone());
        Ok(thread)
    }

    async fn get_thread_detail(
        &self,
        id: Uuid,
        params: ThreadDetailParams,
    ) -> StoreResult<ThreadDetailResponse> {
        let include_archived_notes = params.include_archived_notes.unwrap_or(false);
        let completed_limit = params
            .completed_limit
            .unwrap_or(DEFAULT_COMPLETED_TASKS_LIMIT);

        let guard = self
            .state
            .read()
            .unwrap_or_else(|poisoned| poisoned.into_inner());

        let thread = guard
            .threads
            .get(&id)
            .cloned()
            .ok_or_else(|| StoreError::NotFound(format!("Thread {id} not found")))?;

        let mut open_tasks: Vec<Task> = guard
            .tasks
            .values()
            .filter(|tk| tk.thread_id == id && tk.status != TaskStatus::Done)
            .cloned()
            .collect();
        open_tasks.sort_by_key(|tk| {
            (
                open_task_status_rank(tk.status),
                tk.sort_order,
                tk.created_at,
                tk.id,
            )
        });

        let mut completed_tasks: Vec<Task> = guard
            .tasks
            .values()
            .filter(|tk| {
                tk.thread_id == id
                    && tk.status == TaskStatus::Done
                    && completed_date_matches(
                        tk.completed_at,
                        params.completed_from,
                        params.completed_to,
                    )
            })
            .cloned()
            .collect();
        completed_tasks.sort_by_key(|tk| {
            (
                tk.completed_at.is_none(),
                Reverse(tk.completed_at),
                Reverse(tk.created_at),
                tk.id,
            )
        });
        completed_tasks.truncate(completed_limit);

        let mut notes: Vec<Note> = guard
            .notes
            .values()
            .filter(|n| n.thread_id == Some(id) && (include_archived_notes || !n.is_archived))
            .cloned()
            .collect();
        notes.sort_by_key(|n| {
            (
                Reverse(n.is_pinned),
                Reverse(n.updated_at),
                Reverse(n.created_at),
                n.id,
            )
        });

        Ok(ThreadDetailResponse {
            thread,
            open_tasks,
            completed_tasks,
            notes,
        })
    }

    async fn update_thread(&self, id: Uuid, req: UpdateThreadRequest) -> StoreResult<Thread> {
        let now = self.now();
        let mut guard = self
            .state
            .write()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        let thread = guard
            .threads
            .get_mut(&id)
            .ok_or_else(|| StoreError::NotFound(format!("Thread {id} not found")))?;
        apply_thread_patch(thread, req, now)?;
        Ok(thread.clone())
    }

    async fn resume_thread(&self, id: Uuid) -> StoreResult<Thread> {
        let now = self.now();
        let mut guard = self
            .state
            .write()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        let thread = guard
            .threads
            .get_mut(&id)
            .ok_or_else(|| StoreError::NotFound(format!("Thread {id} not found")))?;
        apply_thread_resume(thread, now);
        Ok(thread.clone())
    }

    async fn defer_thread_review(
        &self,
        id: Uuid,
        req: DeferThreadReviewRequest,
    ) -> StoreResult<Thread> {
        let now = self.now();
        let mut guard = self
            .state
            .write()
            .unwrap_or_else(|poisoned| poisoned.into_inner());
        let thread = guard
            .threads
            .get_mut(&id)
            .ok_or_else(|| StoreError::NotFound(format!("Thread {id} not found")))?;
        apply_thread_defer(thread, req, now);
        Ok(thread.clone())
    }

    async fn list_tasks(&self, params: ListTasksParams) -> StoreResult<Vec<Task>> {
        let include_done = effective_include_done(&params);
        let guard = self
            .state
            .read()
            .unwrap_or_else(|poisoned| poisoned.into_inner());

        let mut tasks: Vec<Task> = guard
            .tasks
            .values()
            .filter(|tk| {
                if let Some(tid) = params.thread_id {
                    if tk.thread_id != tid {
                        return false;
                    }
                }
                if let Some(st) = params.status {
                    if tk.status != st {
                        return false;
                    }
                } else if !include_done && tk.status == TaskStatus::Done {
                    return false;
                }
                if !completed_date_matches(
                    tk.completed_at,
                    params.completed_from,
                    params.completed_to,
                ) {
                    return false;
                }
                true
            })
            .cloned()
            .collect();
        tasks.sort_by_key(|tk| (tk.sort_order, tk.created_at, tk.id));
        Ok(tasks)
    }

    async fn create_task(&self, req: CreateTaskRequest) -> StoreResult<Task> {
        let now = self.now();
        let mut guard = self
            .state
            .write()
            .unwrap_or_else(|poisoned| poisoned.into_inner());

        if !guard.threads.contains_key(&req.thread_id) {
            return Err(StoreError::NotFound(format!(
                "Thread {} not found",
                req.thread_id
            )));
        }

        let task = build_new_task(req, now)?;
        guard.tasks.insert(task.id, task.clone());
        Ok(task)
    }

    async fn update_task(&self, id: Uuid, req: UpdateTaskRequest) -> StoreResult<Task> {
        let now = self.now();
        let mut guard = self
            .state
            .write()
            .unwrap_or_else(|poisoned| poisoned.into_inner());

        if let Some(target_thread_id) = req.thread_id {
            if !guard.threads.contains_key(&target_thread_id) {
                return Err(StoreError::NotFound(format!(
                    "Thread {target_thread_id} not found"
                )));
            }
        }

        let existing = guard
            .tasks
            .get(&id)
            .cloned()
            .ok_or_else(|| StoreError::NotFound(format!("Task {id} not found")))?;

        let mut updated = existing;
        apply_task_patch(&mut updated, req, now)?;
        guard.tasks.insert(id, updated.clone());
        Ok(updated)
    }

    async fn list_notes(&self, params: ListNotesParams) -> StoreResult<Vec<Note>> {
        let include_archived = params.include_archived.unwrap_or(false);
        let needle_lower = params
            .q
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_lowercase);

        let guard = self
            .state
            .read()
            .unwrap_or_else(|poisoned| poisoned.into_inner());

        let mut notes: Vec<Note> = guard
            .notes
            .values()
            .filter(|n| {
                if let Some(tid) = params.thread_id {
                    if n.thread_id != Some(tid) {
                        return false;
                    }
                }
                if params.unassigned == Some(true) && n.thread_id.is_some() {
                    return false;
                }
                if !include_archived && n.is_archived {
                    return false;
                }
                if params.pinned_only == Some(true) && !n.is_pinned {
                    return false;
                }
                if let Some(ref needle) = needle_lower {
                    if !n.content.to_lowercase().contains(needle) {
                        return false;
                    }
                }
                true
            })
            .cloned()
            .collect();

        notes.sort_by_key(|n| {
            (
                Reverse(n.is_pinned),
                Reverse(n.updated_at),
                Reverse(n.created_at),
                n.id,
            )
        });
        if let Some(limit) = params.limit {
            notes.truncate(limit);
        }
        Ok(notes)
    }

    async fn create_note(&self, req: CreateNoteRequest) -> StoreResult<Note> {
        let now = self.now();
        let mut guard = self
            .state
            .write()
            .unwrap_or_else(|poisoned| poisoned.into_inner());

        if let Some(tid) = req.thread_id {
            if !guard.threads.contains_key(&tid) {
                return Err(StoreError::NotFound(format!("Thread {tid} not found")));
            }
        }

        let note = build_new_note(req, now)?;
        guard.notes.insert(note.id, note.clone());
        Ok(note)
    }

    async fn update_note(&self, id: Uuid, req: UpdateNoteRequest) -> StoreResult<Note> {
        let now = self.now();
        let mut guard = self
            .state
            .write()
            .unwrap_or_else(|poisoned| poisoned.into_inner());

        if req.clear_thread_id != Some(true) {
            if let Some(tid) = req.thread_id {
                if !guard.threads.contains_key(&tid) {
                    return Err(StoreError::NotFound(format!("Thread {tid} not found")));
                }
            }
        }

        let existing = guard
            .notes
            .get(&id)
            .cloned()
            .ok_or_else(|| StoreError::NotFound(format!("Note {id} not found")))?;

        let mut updated = existing;
        apply_note_patch(&mut updated, req, now)?;
        guard.notes.insert(id, updated.clone());
        Ok(updated)
    }

    async fn convert_note_to_task(
        &self,
        note_id: Uuid,
        req: ConvertNoteToTaskRequest,
    ) -> StoreResult<ConvertNoteToTaskResponse> {
        let now = self.now();
        let mut guard = self
            .state
            .write()
            .unwrap_or_else(|poisoned| poisoned.into_inner());

        let existing_note = guard
            .notes
            .get(&note_id)
            .cloned()
            .ok_or_else(|| StoreError::NotFound(format!("Note {note_id} not found")))?;

        if !guard.threads.contains_key(&req.thread_id) {
            return Err(StoreError::NotFound(format!(
                "Thread {} not found",
                req.thread_id
            )));
        }

        let derived_title =
            derive_task_title_from_note(req.title.as_deref(), &existing_note.content)?;

        let task = build_new_task(
            CreateTaskRequest {
                thread_id: req.thread_id,
                title: derived_title,
                status: req.status,
                waiting_note: req.waiting_note,
                subtasks: None,
                sort_order: Some(0),
            },
            now,
        )?;

        let mut updated_note = existing_note;
        updated_note.thread_id = Some(req.thread_id);
        updated_note.is_archived = req.archive_note.unwrap_or(true);
        updated_note.updated_at = now;

        guard.tasks.insert(task.id, task.clone());
        guard.notes.insert(note_id, updated_note.clone());

        Ok(ConvertNoteToTaskResponse {
            note: updated_note,
            task,
        })
    }

    async fn append_note_to_thread_doc(
        &self,
        note_id: Uuid,
        req: AppendNoteToThreadDocRequest,
    ) -> StoreResult<AppendNoteToThreadDocResponse> {
        let now = self.now();
        let mut guard = self
            .state
            .write()
            .unwrap_or_else(|poisoned| poisoned.into_inner());

        let existing_note = guard
            .notes
            .get(&note_id)
            .cloned()
            .ok_or_else(|| StoreError::NotFound(format!("Note {note_id} not found")))?;

        let existing_thread = guard
            .threads
            .get(&req.thread_id)
            .cloned()
            .ok_or_else(|| StoreError::NotFound(format!("Thread {} not found", req.thread_id)))?;

        let mut updated_thread = existing_thread;
        updated_thread.pinned_doc = append_note_to_pinned_doc(
            &updated_thread.pinned_doc,
            &existing_note.content,
            req.heading.as_deref(),
        );
        updated_thread.updated_at = now;

        let mut updated_note = existing_note;
        updated_note.thread_id = Some(req.thread_id);
        updated_note.is_archived = req.archive_note.unwrap_or(true);
        updated_note.updated_at = now;

        guard.threads.insert(req.thread_id, updated_thread.clone());
        guard.notes.insert(note_id, updated_note.clone());

        Ok(AppendNoteToThreadDocResponse {
            note: updated_note,
            thread: updated_thread,
        })
    }
}
