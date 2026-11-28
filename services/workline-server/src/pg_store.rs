use std::cmp::Reverse;

use chrono::{DateTime, NaiveDate, Utc};
use sqlx::{
    postgres::{PgPoolOptions, PgRow},
    types::Json as SqlxJson,
    PgPool, Postgres, QueryBuilder, Row,
};
use uuid::Uuid;
use workline_types::{
    append_note_to_pinned_doc, compute_days_waited, is_paused_thread_due,
    is_today_actionable_thread, AppendNoteToThreadDocRequest, AppendNoteToThreadDocResponse,
    ConvertNoteToTaskRequest, ConvertNoteToTaskResponse, CreateNoteRequest, CreateTaskRequest,
    CreateThreadRequest, DeferThreadReviewRequest, Milestone, Note, Subtask, Task, TaskStatus,
    Thread, ThreadDetailResponse, ThreadMode, TodayOverviewResponse, UpdateNoteRequest,
    UpdateTaskRequest, UpdateThreadRequest, WaitingTaskView,
};

use crate::{
    error::{StoreError, StoreResult},
    store::{
        apply_note_patch, apply_task_patch, apply_thread_defer, apply_thread_patch,
        apply_thread_resume, build_new_note, build_new_task, build_new_thread,
        derive_task_title_from_note, effective_include_done, task_status_from_str,
        task_status_to_str, thread_mode_from_str, thread_mode_to_str, thread_scope_from_str,
        thread_scope_to_str, ListNotesParams, ListTasksParams, OverviewParams, ThreadDetailParams,
        WorklineStore, DEFAULT_COMPLETED_TASKS_LIMIT, DEFAULT_RECENT_NOTES_LIMIT,
    },
};

pub static MIGRATOR: sqlx::migrate::Migrator = sqlx::migrate!("./migrations");

#[derive(Clone)]
pub struct PgWorklineStore {
    pool: PgPool,
}

impl PgWorklineStore {
    pub async fn connect(database_url: &str, max_connections: u32) -> Result<Self, sqlx::Error> {
        let pool = PgPoolOptions::new()
            .max_connections(max_connections.max(1))
            .connect(database_url)
            .await?;
        MIGRATOR.run(&pool).await?;
        Ok(Self { pool })
    }

    pub async fn from_pool_and_migrate(pool: PgPool) -> Result<Self, sqlx::migrate::MigrateError> {
        MIGRATOR.run(&pool).await?;
        Ok(Self { pool })
    }

    pub fn from_pool_unmigrated(pool: PgPool) -> Self {
        Self { pool }
    }

    pub fn pool(&self) -> &PgPool {
        &self.pool
    }
}

fn map_sqlx_err(err: sqlx::Error) -> StoreError {
    if let sqlx::Error::Database(ref db_err) = err {
        match db_err.code().as_deref() {
            Some("23503") => {
                return StoreError::NotFound(format!(
                    "Referenced entity does not exist: {}",
                    db_err.message()
                ));
            }
            Some("23514") => {
                return StoreError::BadRequest(format!(
                    "Constraint violation: {}",
                    db_err.message()
                ));
            }
            _ => {}
        }
    }
    StoreError::Internal(format!("Database error: {err}"))
}

fn map_thread_row(row: &PgRow) -> StoreResult<Thread> {
    let scope_raw: String = row.try_get("scope").map_err(map_sqlx_err)?;
    let mode_raw: String = row.try_get("mode").map_err(map_sqlx_err)?;
    let milestones: SqlxJson<Vec<Milestone>> = row.try_get("milestones").map_err(map_sqlx_err)?;

    Ok(Thread {
        id: row.try_get("id").map_err(map_sqlx_err)?,
        name: row.try_get("name").map_err(map_sqlx_err)?,
        scope: thread_scope_from_str(&scope_raw)?,
        mode: thread_mode_from_str(&mode_raw)?,
        pinned_doc: row.try_get("pinned_doc").map_err(map_sqlx_err)?,
        milestones: milestones.0,
        pause_note: row.try_get("pause_note").map_err(map_sqlx_err)?,
        next_review_date: row.try_get("next_review_date").map_err(map_sqlx_err)?,
        sort_order: row.try_get("sort_order").map_err(map_sqlx_err)?,
        updated_at: row.try_get("updated_at").map_err(map_sqlx_err)?,
    })
}

fn map_task_row(row: &PgRow) -> StoreResult<Task> {
    let status_raw: String = row.try_get("status").map_err(map_sqlx_err)?;
    let subtasks: SqlxJson<Vec<Subtask>> = row.try_get("subtasks").map_err(map_sqlx_err)?;

    Ok(Task {
        id: row.try_get("id").map_err(map_sqlx_err)?,
        thread_id: row.try_get("thread_id").map_err(map_sqlx_err)?,
        title: row.try_get("title").map_err(map_sqlx_err)?,
        status: task_status_from_str(&status_raw)?,
        waiting_note: row.try_get("waiting_note").map_err(map_sqlx_err)?,
        waiting_since: row.try_get("waiting_since").map_err(map_sqlx_err)?,
        subtasks: subtasks.0,
        sort_order: row.try_get("sort_order").map_err(map_sqlx_err)?,
        created_at: row.try_get("created_at").map_err(map_sqlx_err)?,
        completed_at: row.try_get("completed_at").map_err(map_sqlx_err)?,
    })
}

fn map_note_row(row: &PgRow) -> StoreResult<Note> {
    Ok(Note {
        id: row.try_get("id").map_err(map_sqlx_err)?,
        thread_id: row.try_get("thread_id").map_err(map_sqlx_err)?,
        content: row.try_get("content").map_err(map_sqlx_err)?,
        is_pinned: row.try_get("is_pinned").map_err(map_sqlx_err)?,
        is_archived: row.try_get("is_archived").map_err(map_sqlx_err)?,
        created_at: row.try_get("created_at").map_err(map_sqlx_err)?,
        updated_at: row.try_get("updated_at").map_err(map_sqlx_err)?,
    })
}

async fn ensure_thread_exists_in_tx(
    tx: &mut sqlx::Transaction<'_, Postgres>,
    thread_id: Uuid,
) -> StoreResult<()> {
    let exists: bool = sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM threads WHERE id = $1)")
        .bind(thread_id)
        .fetch_one(&mut **tx)
        .await
        .map_err(map_sqlx_err)?;

    if !exists {
        return Err(StoreError::NotFound(format!(
            "Thread {thread_id} not found"
        )));
    }
    Ok(())
}

impl WorklineStore for PgWorklineStore {
    async fn get_overview(&self, params: OverviewParams) -> StoreResult<TodayOverviewResponse> {
        let now: DateTime<Utc> = Utc::now();
        let today: NaiveDate = params.today.unwrap_or_else(|| now.date_naive());
        let recent_notes_limit = params
            .recent_notes_limit
            .unwrap_or(DEFAULT_RECENT_NOTES_LIMIT)
            .min(1000) as i64;
        let q_filter = params
            .q
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(ToOwned::to_owned);

        let mut threads_qb: QueryBuilder<'_, Postgres> = QueryBuilder::new(
            "SELECT id, name, scope, mode, pinned_doc, milestones, pause_note, \
             next_review_date, sort_order, updated_at \
             FROM threads WHERE mode <> 'archived'",
        );
        if let Some(scope) = params.scope {
            threads_qb.push(" AND scope = ");
            threads_qb.push_bind(thread_scope_to_str(scope));
        }
        threads_qb.push(" ORDER BY sort_order ASC, updated_at DESC, id ASC");

        let thread_rows = threads_qb
            .build()
            .fetch_all(&self.pool)
            .await
            .map_err(map_sqlx_err)?;
        let threads: Vec<Thread> = thread_rows
            .iter()
            .map(map_thread_row)
            .collect::<StoreResult<Vec<_>>>()?;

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

        let mut tasks_qb: QueryBuilder<'_, Postgres> = QueryBuilder::new(
            "SELECT tk.id, tk.thread_id, tk.title, tk.status, tk.waiting_note, tk.waiting_since, \
             tk.subtasks, tk.sort_order, tk.created_at, tk.completed_at, \
             th.name AS thread_name, th.mode AS thread_mode \
             FROM tasks tk \
             INNER JOIN threads th ON th.id = tk.thread_id \
             WHERE th.mode <> 'archived' AND tk.status IN ('doing', 'todo', 'waiting')",
        );
        if let Some(scope) = params.scope {
            tasks_qb.push(" AND th.scope = ");
            tasks_qb.push_bind(thread_scope_to_str(scope));
        }
        tasks_qb.push(" ORDER BY tk.sort_order ASC, tk.created_at ASC, tk.id ASC");

        let task_rows = tasks_qb
            .build()
            .fetch_all(&self.pool)
            .await
            .map_err(map_sqlx_err)?;

        let mut doing_tasks = Vec::new();
        let mut todo_tasks = Vec::new();
        let mut waiting_tasks = Vec::new();

        for row in &task_rows {
            let task = map_task_row(row)?;
            let thread_name: String = row.try_get("thread_name").map_err(map_sqlx_err)?;
            let thread_mode_raw: String = row.try_get("thread_mode").map_err(map_sqlx_err)?;
            let thread_mode = thread_mode_from_str(&thread_mode_raw)?;

            match task.status {
                TaskStatus::Doing if is_today_actionable_thread(thread_mode) => {
                    doing_tasks.push(task);
                }
                TaskStatus::Todo if is_today_actionable_thread(thread_mode) => {
                    todo_tasks.push(task);
                }
                TaskStatus::Waiting => {
                    let days_waited = compute_days_waited(task.waiting_since, now);
                    waiting_tasks.push(WaitingTaskView {
                        task,
                        thread_name,
                        thread_mode,
                        from_paused_thread: thread_mode == ThreadMode::Paused,
                        days_waited,
                    });
                }
                _ => {}
            }
        }

        waiting_tasks.sort_by_key(|wv| {
            (
                wv.task.waiting_since.is_none(),
                wv.task.waiting_since,
                wv.task.sort_order,
                wv.task.created_at,
                wv.task.id,
            )
        });

        let mut notes_qb: QueryBuilder<'_, Postgres> = QueryBuilder::new(
            "SELECT n.id, n.thread_id, n.content, n.is_pinned, n.is_archived, \
             n.created_at, n.updated_at \
             FROM notes n \
             LEFT JOIN threads th ON th.id = n.thread_id \
             WHERE n.is_archived = FALSE",
        );
        if let Some(scope) = params.scope {
            notes_qb.push(" AND (n.thread_id IS NULL OR th.scope = ");
            notes_qb.push_bind(thread_scope_to_str(scope));
            notes_qb.push(")");
        }
        if let Some(q) = q_filter {
            notes_qb.push(" AND strpos(lower(n.content), lower(");
            notes_qb.push_bind(q);
            notes_qb.push(")) > 0");
        }
        notes_qb.push(" ORDER BY n.is_pinned DESC, n.updated_at DESC, n.created_at DESC, n.id ASC LIMIT ");
        notes_qb.push_bind(recent_notes_limit);

        let note_rows = notes_qb
            .build()
            .fetch_all(&self.pool)
            .await
            .map_err(map_sqlx_err)?;
        let recent_notes: Vec<Note> = note_rows
            .iter()
            .map(map_note_row)
            .collect::<StoreResult<Vec<_>>>()?;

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
        let mut qb: QueryBuilder<'_, Postgres> = QueryBuilder::new(
            "SELECT id, name, scope, mode, pinned_doc, milestones, pause_note, \
             next_review_date, sort_order, updated_at \
             FROM threads",
        );
        if let Some(m) = mode {
            qb.push(" WHERE mode = ");
            qb.push_bind(thread_mode_to_str(m));
        }
        qb.push(" ORDER BY sort_order ASC, updated_at DESC, id ASC");

        let rows = qb
            .build()
            .fetch_all(&self.pool)
            .await
            .map_err(map_sqlx_err)?;
        rows.iter().map(map_thread_row).collect()
    }

    async fn create_thread(&self, req: CreateThreadRequest) -> StoreResult<Thread> {
        let now = Utc::now();
        let thread = build_new_thread(req, now)?;

        let row = sqlx::query(
            "INSERT INTO threads \
             (id, name, scope, mode, pinned_doc, milestones, pause_note, next_review_date, sort_order, updated_at) \
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) \
             RETURNING id, name, scope, mode, pinned_doc, milestones, pause_note, next_review_date, sort_order, updated_at",
        )
        .bind(thread.id)
        .bind(&thread.name)
        .bind(thread_scope_to_str(thread.scope))
        .bind(thread_mode_to_str(thread.mode))
        .bind(&thread.pinned_doc)
        .bind(SqlxJson(&thread.milestones))
        .bind(&thread.pause_note)
        .bind(thread.next_review_date)
        .bind(thread.sort_order)
        .bind(thread.updated_at)
        .fetch_one(&self.pool)
        .await
        .map_err(map_sqlx_err)?;

        map_thread_row(&row)
    }

    async fn get_thread_detail(
        &self,
        id: Uuid,
        params: ThreadDetailParams,
    ) -> StoreResult<ThreadDetailResponse> {
        let include_archived_notes = params.include_archived_notes.unwrap_or(false);
        let completed_limit = params
            .completed_limit
            .unwrap_or(DEFAULT_COMPLETED_TASKS_LIMIT)
            .min(1000) as i64;

        let thread_row = sqlx::query(
            "SELECT id, name, scope, mode, pinned_doc, milestones, pause_note, \
             next_review_date, sort_order, updated_at \
             FROM threads WHERE id = $1",
        )
        .bind(id)
        .fetch_optional(&self.pool)
        .await
        .map_err(map_sqlx_err)?
        .ok_or_else(|| StoreError::NotFound(format!("Thread {id} not found")))?;
        let thread = map_thread_row(&thread_row)?;

        let open_rows = sqlx::query(
            "SELECT id, thread_id, title, status, waiting_note, waiting_since, \
             subtasks, sort_order, created_at, completed_at \
             FROM tasks \
             WHERE thread_id = $1 AND status <> 'done' \
             ORDER BY CASE status \
                 WHEN 'doing' THEN 0 \
                 WHEN 'waiting' THEN 1 \
                 WHEN 'todo' THEN 2 \
                 ELSE 3 \
             END ASC, sort_order ASC, created_at ASC, id ASC",
        )
        .bind(id)
        .fetch_all(&self.pool)
        .await
        .map_err(map_sqlx_err)?;
        let open_tasks: Vec<Task> = open_rows
            .iter()
            .map(map_task_row)
            .collect::<StoreResult<Vec<_>>>()?;

        let mut completed_qb: QueryBuilder<'_, Postgres> = QueryBuilder::new(
            "SELECT id, thread_id, title, status, waiting_note, waiting_since, \
             subtasks, sort_order, created_at, completed_at \
             FROM tasks WHERE thread_id = ",
        );
        completed_qb.push_bind(id);
        completed_qb.push(" AND status = 'done'");
        if let Some(from) = params.completed_from {
            completed_qb.push(" AND completed_at IS NOT NULL AND (completed_at AT TIME ZONE 'UTC')::date >= ");
            completed_qb.push_bind(from);
        }
        if let Some(to) = params.completed_to {
            completed_qb.push(" AND completed_at IS NOT NULL AND (completed_at AT TIME ZONE 'UTC')::date <= ");
            completed_qb.push_bind(to);
        }
        completed_qb
            .push(" ORDER BY completed_at DESC NULLS LAST, created_at DESC, id ASC LIMIT ");
        completed_qb.push_bind(completed_limit);

        let completed_rows = completed_qb
            .build()
            .fetch_all(&self.pool)
            .await
            .map_err(map_sqlx_err)?;
        let completed_tasks: Vec<Task> = completed_rows
            .iter()
            .map(map_task_row)
            .collect::<StoreResult<Vec<_>>>()?;

        let mut notes_qb: QueryBuilder<'_, Postgres> = QueryBuilder::new(
            "SELECT id, thread_id, content, is_pinned, is_archived, created_at, updated_at \
             FROM notes WHERE thread_id = ",
        );
        notes_qb.push_bind(id);
        if !include_archived_notes {
            notes_qb.push(" AND is_archived = FALSE");
        }
        notes_qb.push(" ORDER BY is_pinned DESC, updated_at DESC, created_at DESC, id ASC");

        let note_rows = notes_qb
            .build()
            .fetch_all(&self.pool)
            .await
            .map_err(map_sqlx_err)?;
        let notes: Vec<Note> = note_rows
            .iter()
            .map(map_note_row)
            .collect::<StoreResult<Vec<_>>>()?;

        Ok(ThreadDetailResponse {
            thread,
            open_tasks,
            completed_tasks,
            notes,
        })
    }

    async fn update_thread(&self, id: Uuid, req: UpdateThreadRequest) -> StoreResult<Thread> {
        let now = Utc::now();
        let mut tx = self.pool.begin().await.map_err(map_sqlx_err)?;

        let existing_row = sqlx::query(
            "SELECT id, name, scope, mode, pinned_doc, milestones, pause_note, \
             next_review_date, sort_order, updated_at \
             FROM threads WHERE id = $1 FOR UPDATE",
        )
        .bind(id)
        .fetch_optional(&mut *tx)
        .await
        .map_err(map_sqlx_err)?
        .ok_or_else(|| StoreError::NotFound(format!("Thread {id} not found")))?;

        let mut thread = map_thread_row(&existing_row)?;
        apply_thread_patch(&mut thread, req, now)?;

        let updated_row = sqlx::query(
            "UPDATE threads SET \
             name = $2, scope = $3, mode = $4, pinned_doc = $5, milestones = $6, \
             pause_note = $7, next_review_date = $8, sort_order = $9, updated_at = $10 \
             WHERE id = $1 \
             RETURNING id, name, scope, mode, pinned_doc, milestones, pause_note, next_review_date, sort_order, updated_at",
        )
        .bind(id)
        .bind(&thread.name)
        .bind(thread_scope_to_str(thread.scope))
        .bind(thread_mode_to_str(thread.mode))
        .bind(&thread.pinned_doc)
        .bind(SqlxJson(&thread.milestones))
        .bind(&thread.pause_note)
        .bind(thread.next_review_date)
        .bind(thread.sort_order)
        .bind(thread.updated_at)
        .fetch_one(&mut *tx)
        .await
        .map_err(map_sqlx_err)?;

        let result = map_thread_row(&updated_row)?;
        tx.commit().await.map_err(map_sqlx_err)?;
        Ok(result)
    }

    async fn resume_thread(&self, id: Uuid) -> StoreResult<Thread> {
        let now = Utc::now();
        let mut tx = self.pool.begin().await.map_err(map_sqlx_err)?;

        let existing_row = sqlx::query(
            "SELECT id, name, scope, mode, pinned_doc, milestones, pause_note, \
             next_review_date, sort_order, updated_at \
             FROM threads WHERE id = $1 FOR UPDATE",
        )
        .bind(id)
        .fetch_optional(&mut *tx)
        .await
        .map_err(map_sqlx_err)?
        .ok_or_else(|| StoreError::NotFound(format!("Thread {id} not found")))?;

        let mut thread = map_thread_row(&existing_row)?;
        apply_thread_resume(&mut thread, now);

        let updated_row = sqlx::query(
            "UPDATE threads SET mode = $2, next_review_date = $3, updated_at = $4 \
             WHERE id = $1 \
             RETURNING id, name, scope, mode, pinned_doc, milestones, pause_note, next_review_date, sort_order, updated_at",
        )
        .bind(id)
        .bind(thread_mode_to_str(thread.mode))
        .bind(thread.next_review_date)
        .bind(thread.updated_at)
        .fetch_one(&mut *tx)
        .await
        .map_err(map_sqlx_err)?;

        let result = map_thread_row(&updated_row)?;
        tx.commit().await.map_err(map_sqlx_err)?;
        Ok(result)
    }

    async fn defer_thread_review(
        &self,
        id: Uuid,
        req: DeferThreadReviewRequest,
    ) -> StoreResult<Thread> {
        let now = Utc::now();
        let mut tx = self.pool.begin().await.map_err(map_sqlx_err)?;

        let existing_row = sqlx::query(
            "SELECT id, name, scope, mode, pinned_doc, milestones, pause_note, \
             next_review_date, sort_order, updated_at \
             FROM threads WHERE id = $1 FOR UPDATE",
        )
        .bind(id)
        .fetch_optional(&mut *tx)
        .await
        .map_err(map_sqlx_err)?
        .ok_or_else(|| StoreError::NotFound(format!("Thread {id} not found")))?;

        let mut thread = map_thread_row(&existing_row)?;
        apply_thread_defer(&mut thread, req, now);

        let updated_row = sqlx::query(
            "UPDATE threads SET mode = $2, next_review_date = $3, updated_at = $4 \
             WHERE id = $1 \
             RETURNING id, name, scope, mode, pinned_doc, milestones, pause_note, next_review_date, sort_order, updated_at",
        )
        .bind(id)
        .bind(thread_mode_to_str(thread.mode))
        .bind(thread.next_review_date)
        .bind(thread.updated_at)
        .fetch_one(&mut *tx)
        .await
        .map_err(map_sqlx_err)?;

        let result = map_thread_row(&updated_row)?;
        tx.commit().await.map_err(map_sqlx_err)?;
        Ok(result)
    }

    async fn list_tasks(&self, params: ListTasksParams) -> StoreResult<Vec<Task>> {
        let include_done = effective_include_done(&params);

        let mut qb: QueryBuilder<'_, Postgres> = QueryBuilder::new(
            "SELECT id, thread_id, title, status, waiting_note, waiting_since, \
             subtasks, sort_order, created_at, completed_at \
             FROM tasks WHERE TRUE",
        );

        if let Some(tid) = params.thread_id {
            qb.push(" AND thread_id = ");
            qb.push_bind(tid);
        }
        if let Some(st) = params.status {
            qb.push(" AND status = ");
            qb.push_bind(task_status_to_str(st));
        } else if !include_done {
            qb.push(" AND status <> 'done'");
        }
        if let Some(from) = params.completed_from {
            qb.push(
                " AND completed_at IS NOT NULL AND (completed_at AT TIME ZONE 'UTC')::date >= ",
            );
            qb.push_bind(from);
        }
        if let Some(to) = params.completed_to {
            qb.push(
                " AND completed_at IS NOT NULL AND (completed_at AT TIME ZONE 'UTC')::date <= ",
            );
            qb.push_bind(to);
        }
        qb.push(" ORDER BY sort_order ASC, created_at ASC, id ASC");

        let rows = qb
            .build()
            .fetch_all(&self.pool)
            .await
            .map_err(map_sqlx_err)?;
        rows.iter().map(map_task_row).collect()
    }

    async fn create_task(&self, req: CreateTaskRequest) -> StoreResult<Task> {
        let now = Utc::now();
        let mut tx = self.pool.begin().await.map_err(map_sqlx_err)?;
        ensure_thread_exists_in_tx(&mut tx, req.thread_id).await?;

        let task = build_new_task(req, now)?;
        let row = sqlx::query(
            "INSERT INTO tasks \
             (id, thread_id, title, status, waiting_note, waiting_since, subtasks, sort_order, created_at, completed_at) \
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) \
             RETURNING id, thread_id, title, status, waiting_note, waiting_since, subtasks, sort_order, created_at, completed_at",
        )
        .bind(task.id)
        .bind(task.thread_id)
        .bind(&task.title)
        .bind(task_status_to_str(task.status))
        .bind(&task.waiting_note)
        .bind(task.waiting_since)
        .bind(SqlxJson(&task.subtasks))
        .bind(task.sort_order)
        .bind(task.created_at)
        .bind(task.completed_at)
        .fetch_one(&mut *tx)
        .await
        .map_err(map_sqlx_err)?;

        let result = map_task_row(&row)?;
        tx.commit().await.map_err(map_sqlx_err)?;
        Ok(result)
    }

    async fn update_task(&self, id: Uuid, req: UpdateTaskRequest) -> StoreResult<Task> {
        let now = Utc::now();
        let mut tx = self.pool.begin().await.map_err(map_sqlx_err)?;

        if let Some(target_thread_id) = req.thread_id {
            ensure_thread_exists_in_tx(&mut tx, target_thread_id).await?;
        }

        let existing_row = sqlx::query(
            "SELECT id, thread_id, title, status, waiting_note, waiting_since, \
             subtasks, sort_order, created_at, completed_at \
             FROM tasks WHERE id = $1 FOR UPDATE",
        )
        .bind(id)
        .fetch_optional(&mut *tx)
        .await
        .map_err(map_sqlx_err)?
        .ok_or_else(|| StoreError::NotFound(format!("Task {id} not found")))?;

        let mut task = map_task_row(&existing_row)?;
        apply_task_patch(&mut task, req, now)?;

        let updated_row = sqlx::query(
            "UPDATE tasks SET \
             thread_id = $2, title = $3, status = $4, waiting_note = $5, \
             waiting_since = $6, subtasks = $7, sort_order = $8, completed_at = $9 \
             WHERE id = $1 \
             RETURNING id, thread_id, title, status, waiting_note, waiting_since, subtasks, sort_order, created_at, completed_at",
        )
        .bind(id)
        .bind(task.thread_id)
        .bind(&task.title)
        .bind(task_status_to_str(task.status))
        .bind(&task.waiting_note)
        .bind(task.waiting_since)
        .bind(SqlxJson(&task.subtasks))
        .bind(task.sort_order)
        .bind(task.completed_at)
        .fetch_one(&mut *tx)
        .await
        .map_err(map_sqlx_err)?;

        let result = map_task_row(&updated_row)?;
        tx.commit().await.map_err(map_sqlx_err)?;
        Ok(result)
    }

    async fn list_notes(&self, params: ListNotesParams) -> StoreResult<Vec<Note>> {
        let include_archived = params.include_archived.unwrap_or(false);
        let q_filter = params
            .q
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(ToOwned::to_owned);

        let mut qb: QueryBuilder<'_, Postgres> = QueryBuilder::new(
            "SELECT id, thread_id, content, is_pinned, is_archived, created_at, updated_at \
             FROM notes WHERE TRUE",
        );

        if let Some(tid) = params.thread_id {
            qb.push(" AND thread_id = ");
            qb.push_bind(tid);
        }
        if params.unassigned == Some(true) {
            qb.push(" AND thread_id IS NULL");
        }
        if !include_archived {
            qb.push(" AND is_archived = FALSE");
        }
        if params.pinned_only == Some(true) {
            qb.push(" AND is_pinned = TRUE");
        }
        if let Some(q) = q_filter {
            qb.push(" AND strpos(lower(content), lower(");
            qb.push_bind(q);
            qb.push(")) > 0");
        }
        qb.push(" ORDER BY is_pinned DESC, updated_at DESC, created_at DESC, id ASC");
        if let Some(limit) = params.limit {
            qb.push(" LIMIT ");
            qb.push_bind(limit.min(1000) as i64);
        }

        let rows = qb
            .build()
            .fetch_all(&self.pool)
            .await
            .map_err(map_sqlx_err)?;
        rows.iter().map(map_note_row).collect()
    }

    async fn create_note(&self, req: CreateNoteRequest) -> StoreResult<Note> {
        let now = Utc::now();
        let mut tx = self.pool.begin().await.map_err(map_sqlx_err)?;
        if let Some(tid) = req.thread_id {
            ensure_thread_exists_in_tx(&mut tx, tid).await?;
        }

        let note = build_new_note(req, now)?;
        let row = sqlx::query(
            "INSERT INTO notes \
             (id, thread_id, content, is_pinned, is_archived, created_at, updated_at) \
             VALUES ($1, $2, $3, $4, $5, $6, $7) \
             RETURNING id, thread_id, content, is_pinned, is_archived, created_at, updated_at",
        )
        .bind(note.id)
        .bind(note.thread_id)
        .bind(&note.content)
        .bind(note.is_pinned)
        .bind(note.is_archived)
        .bind(note.created_at)
        .bind(note.updated_at)
        .fetch_one(&mut *tx)
        .await
        .map_err(map_sqlx_err)?;

        let result = map_note_row(&row)?;
        tx.commit().await.map_err(map_sqlx_err)?;
        Ok(result)
    }

    async fn update_note(&self, id: Uuid, req: UpdateNoteRequest) -> StoreResult<Note> {
        let now = Utc::now();
        let mut tx = self.pool.begin().await.map_err(map_sqlx_err)?;

        if req.clear_thread_id != Some(true) {
            if let Some(tid) = req.thread_id {
                ensure_thread_exists_in_tx(&mut tx, tid).await?;
            }
        }

        let existing_row = sqlx::query(
            "SELECT id, thread_id, content, is_pinned, is_archived, created_at, updated_at \
             FROM notes WHERE id = $1 FOR UPDATE",
        )
        .bind(id)
        .fetch_optional(&mut *tx)
        .await
        .map_err(map_sqlx_err)?
        .ok_or_else(|| StoreError::NotFound(format!("Note {id} not found")))?;

        let mut note = map_note_row(&existing_row)?;
        apply_note_patch(&mut note, req, now)?;

        let updated_row = sqlx::query(
            "UPDATE notes SET \
             thread_id = $2, content = $3, is_pinned = $4, is_archived = $5, updated_at = $6 \
             WHERE id = $1 \
             RETURNING id, thread_id, content, is_pinned, is_archived, created_at, updated_at",
        )
        .bind(id)
        .bind(note.thread_id)
        .bind(&note.content)
        .bind(note.is_pinned)
        .bind(note.is_archived)
        .bind(note.updated_at)
        .fetch_one(&mut *tx)
        .await
        .map_err(map_sqlx_err)?;

        let result = map_note_row(&updated_row)?;
        tx.commit().await.map_err(map_sqlx_err)?;
        Ok(result)
    }

    async fn convert_note_to_task(
        &self,
        note_id: Uuid,
        req: ConvertNoteToTaskRequest,
    ) -> StoreResult<ConvertNoteToTaskResponse> {
        let now = Utc::now();
        let mut tx = self.pool.begin().await.map_err(map_sqlx_err)?;

        let note_row = sqlx::query(
            "SELECT id, thread_id, content, is_pinned, is_archived, created_at, updated_at \
             FROM notes WHERE id = $1 FOR UPDATE",
        )
        .bind(note_id)
        .fetch_optional(&mut *tx)
        .await
        .map_err(map_sqlx_err)?
        .ok_or_else(|| StoreError::NotFound(format!("Note {note_id} not found")))?;
        let existing_note = map_note_row(&note_row)?;

        ensure_thread_exists_in_tx(&mut tx, req.thread_id).await?;

        let derived_title =
            derive_task_title_from_note(req.title.as_deref(), &existing_note.content)?;

        let task_to_insert = build_new_task(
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

        let task_row = sqlx::query(
            "INSERT INTO tasks \
             (id, thread_id, title, status, waiting_note, waiting_since, subtasks, sort_order, created_at, completed_at) \
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) \
             RETURNING id, thread_id, title, status, waiting_note, waiting_since, subtasks, sort_order, created_at, completed_at",
        )
        .bind(task_to_insert.id)
        .bind(task_to_insert.thread_id)
        .bind(&task_to_insert.title)
        .bind(task_status_to_str(task_to_insert.status))
        .bind(&task_to_insert.waiting_note)
        .bind(task_to_insert.waiting_since)
        .bind(SqlxJson(&task_to_insert.subtasks))
        .bind(task_to_insert.sort_order)
        .bind(task_to_insert.created_at)
        .bind(task_to_insert.completed_at)
        .fetch_one(&mut *tx)
        .await
        .map_err(map_sqlx_err)?;
        let created_task = map_task_row(&task_row)?;

        let archive_note = req.archive_note.unwrap_or(true);
        let updated_note_row = sqlx::query(
            "UPDATE notes SET thread_id = $2, is_archived = $3, updated_at = $4 \
             WHERE id = $1 \
             RETURNING id, thread_id, content, is_pinned, is_archived, created_at, updated_at",
        )
        .bind(note_id)
        .bind(Some(req.thread_id))
        .bind(archive_note)
        .bind(now)
        .fetch_one(&mut *tx)
        .await
        .map_err(map_sqlx_err)?;
        let updated_note = map_note_row(&updated_note_row)?;

        tx.commit().await.map_err(map_sqlx_err)?;
        Ok(ConvertNoteToTaskResponse {
            note: updated_note,
            task: created_task,
        })
    }

    async fn append_note_to_thread_doc(
        &self,
        note_id: Uuid,
        req: AppendNoteToThreadDocRequest,
    ) -> StoreResult<AppendNoteToThreadDocResponse> {
        let now = Utc::now();
        let mut tx = self.pool.begin().await.map_err(map_sqlx_err)?;

        let note_row = sqlx::query(
            "SELECT id, thread_id, content, is_pinned, is_archived, created_at, updated_at \
             FROM notes WHERE id = $1 FOR UPDATE",
        )
        .bind(note_id)
        .fetch_optional(&mut *tx)
        .await
        .map_err(map_sqlx_err)?
        .ok_or_else(|| StoreError::NotFound(format!("Note {note_id} not found")))?;
        let existing_note = map_note_row(&note_row)?;

        let thread_row = sqlx::query(
            "SELECT id, name, scope, mode, pinned_doc, milestones, pause_note, \
             next_review_date, sort_order, updated_at \
             FROM threads WHERE id = $1 FOR UPDATE",
        )
        .bind(req.thread_id)
        .fetch_optional(&mut *tx)
        .await
        .map_err(map_sqlx_err)?
        .ok_or_else(|| StoreError::NotFound(format!("Thread {} not found", req.thread_id)))?;
        let existing_thread = map_thread_row(&thread_row)?;

        let next_pinned_doc = append_note_to_pinned_doc(
            &existing_thread.pinned_doc,
            &existing_note.content,
            req.heading.as_deref(),
        );

        let updated_thread_row = sqlx::query(
            "UPDATE threads SET pinned_doc = $2, updated_at = $3 \
             WHERE id = $1 \
             RETURNING id, name, scope, mode, pinned_doc, milestones, pause_note, next_review_date, sort_order, updated_at",
        )
        .bind(req.thread_id)
        .bind(&next_pinned_doc)
        .bind(now)
        .fetch_one(&mut *tx)
        .await
        .map_err(map_sqlx_err)?;
        let updated_thread = map_thread_row(&updated_thread_row)?;

        let archive_note = req.archive_note.unwrap_or(true);
        let updated_note_row = sqlx::query(
            "UPDATE notes SET thread_id = $2, is_archived = $3, updated_at = $4 \
             WHERE id = $1 \
             RETURNING id, thread_id, content, is_pinned, is_archived, created_at, updated_at",
        )
        .bind(note_id)
        .bind(Some(req.thread_id))
        .bind(archive_note)
        .bind(now)
        .fetch_one(&mut *tx)
        .await
        .map_err(map_sqlx_err)?;
        let updated_note = map_note_row(&updated_note_row)?;

        tx.commit().await.map_err(map_sqlx_err)?;
        Ok(AppendNoteToThreadDocResponse {
            note: updated_note,
            thread: updated_thread,
        })
    }
}
