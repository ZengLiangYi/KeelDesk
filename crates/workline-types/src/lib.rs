use chrono::{DateTime, NaiveDate, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

pub mod rules;

pub use rules::{
    append_note_to_pinned_doc, apply_task_status_transition, apply_task_subtasks_update,
    compute_days_waited, compute_deferred_review_date, is_paused_thread_due,
    is_today_actionable_thread,
};

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[cfg_attr(feature = "schemars", derive(schemars::JsonSchema))]
#[serde(rename_all = "snake_case")]
pub enum ThreadScope {
    #[default]
    Work,
    Life,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[cfg_attr(feature = "schemars", derive(schemars::JsonSchema))]
#[serde(rename_all = "snake_case")]
pub enum ThreadMode {
    #[default]
    Active,
    Maintain,
    Paused,
    Archived,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[cfg_attr(feature = "schemars", derive(schemars::JsonSchema))]
#[serde(rename_all = "snake_case")]
pub enum TaskStatus {
    #[default]
    Todo,
    Doing,
    Waiting,
    Done,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[cfg_attr(feature = "schemars", derive(schemars::JsonSchema))]
#[serde(rename_all = "snake_case")]
pub enum DeferPreset {
    TwoWeeks,
    OneMonth,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[cfg_attr(feature = "schemars", derive(schemars::JsonSchema))]
pub struct Milestone {
    pub id: String,
    pub title: String,
    pub done: bool,
    #[serde(default)]
    pub is_current: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[cfg_attr(feature = "schemars", derive(schemars::JsonSchema))]
pub struct Subtask {
    pub id: String,
    pub text: String,
    pub done: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[cfg_attr(feature = "schemars", derive(schemars::JsonSchema))]
pub struct Thread {
    #[cfg_attr(feature = "specta", specta(type = String))]
    #[cfg_attr(feature = "schemars", schemars(with = "String"))]
    pub id: Uuid,
    pub name: String,
    pub scope: ThreadScope,
    pub mode: ThreadMode,
    pub pinned_doc: String,
    pub milestones: Vec<Milestone>,
    pub pause_note: String,
    #[cfg_attr(feature = "specta", specta(type = Option<String>))]
    #[cfg_attr(feature = "schemars", schemars(with = "Option<String>"))]
    pub next_review_date: Option<NaiveDate>,
    pub sort_order: i32,
    #[cfg_attr(feature = "specta", specta(type = String))]
    #[cfg_attr(feature = "schemars", schemars(with = "String"))]
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[cfg_attr(feature = "schemars", derive(schemars::JsonSchema))]
pub struct Task {
    #[cfg_attr(feature = "specta", specta(type = String))]
    #[cfg_attr(feature = "schemars", schemars(with = "String"))]
    pub id: Uuid,
    #[cfg_attr(feature = "specta", specta(type = String))]
    #[cfg_attr(feature = "schemars", schemars(with = "String"))]
    pub thread_id: Uuid,
    pub title: String,
    pub status: TaskStatus,
    pub waiting_note: String,
    #[cfg_attr(feature = "specta", specta(type = Option<String>))]
    #[cfg_attr(feature = "schemars", schemars(with = "Option<String>"))]
    pub waiting_since: Option<DateTime<Utc>>,
    pub subtasks: Vec<Subtask>,
    pub sort_order: i32,
    #[cfg_attr(feature = "specta", specta(type = String))]
    #[cfg_attr(feature = "schemars", schemars(with = "String"))]
    pub created_at: DateTime<Utc>,
    #[cfg_attr(feature = "specta", specta(type = Option<String>))]
    #[cfg_attr(feature = "schemars", schemars(with = "Option<String>"))]
    pub completed_at: Option<DateTime<Utc>>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[cfg_attr(feature = "schemars", derive(schemars::JsonSchema))]
pub struct Note {
    #[cfg_attr(feature = "specta", specta(type = String))]
    #[cfg_attr(feature = "schemars", schemars(with = "String"))]
    pub id: Uuid,
    #[cfg_attr(feature = "specta", specta(type = Option<String>))]
    #[cfg_attr(feature = "schemars", schemars(with = "Option<String>"))]
    pub thread_id: Option<Uuid>,
    pub content: String,
    pub is_pinned: bool,
    pub is_archived: bool,
    #[cfg_attr(feature = "specta", specta(type = String))]
    #[cfg_attr(feature = "schemars", schemars(with = "String"))]
    pub created_at: DateTime<Utc>,
    #[cfg_attr(feature = "specta", specta(type = String))]
    #[cfg_attr(feature = "schemars", schemars(with = "String"))]
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[cfg_attr(feature = "schemars", derive(schemars::JsonSchema))]
pub struct HealthResponse {
    pub ok: bool,
    pub service: String,
    pub version: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[cfg_attr(feature = "schemars", derive(schemars::JsonSchema))]
pub struct WaitingTaskView {
    pub task: Task,
    pub thread_name: String,
    pub thread_mode: ThreadMode,
    pub from_paused_thread: bool,
    #[cfg_attr(feature = "specta", specta(type = i32))]
    pub days_waited: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[cfg_attr(feature = "schemars", derive(schemars::JsonSchema))]
pub struct TodayOverviewResponse {
    #[cfg_attr(feature = "specta", specta(type = String))]
    #[cfg_attr(feature = "schemars", schemars(with = "String"))]
    pub today: NaiveDate,
    pub doing_tasks: Vec<Task>,
    pub todo_tasks: Vec<Task>,
    pub waiting_tasks: Vec<WaitingTaskView>,
    pub due_paused_threads: Vec<Thread>,
    pub recent_notes: Vec<Note>,
    pub threads: Vec<Thread>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[cfg_attr(feature = "schemars", derive(schemars::JsonSchema))]
pub struct ThreadDetailResponse {
    pub thread: Thread,
    pub open_tasks: Vec<Task>,
    pub completed_tasks: Vec<Task>,
    pub notes: Vec<Note>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[cfg_attr(feature = "schemars", derive(schemars::JsonSchema))]
pub struct CreateThreadRequest {
    pub name: String,
    #[serde(default)]
    pub scope: Option<ThreadScope>,
    #[serde(default)]
    pub mode: Option<ThreadMode>,
    #[serde(default)]
    pub pinned_doc: Option<String>,
    #[serde(default)]
    pub milestones: Option<Vec<Milestone>>,
    #[serde(default)]
    pub pause_note: Option<String>,
    #[serde(default)]
    #[cfg_attr(feature = "specta", specta(type = Option<String>))]
    #[cfg_attr(feature = "schemars", schemars(with = "Option<String>"))]
    pub next_review_date: Option<NaiveDate>,
    #[serde(default)]
    pub sort_order: Option<i32>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[cfg_attr(feature = "schemars", derive(schemars::JsonSchema))]
pub struct UpdateThreadRequest {
    #[serde(default)]
    pub name: Option<String>,
    #[serde(default)]
    pub scope: Option<ThreadScope>,
    #[serde(default)]
    pub mode: Option<ThreadMode>,
    #[serde(default)]
    pub pinned_doc: Option<String>,
    #[serde(default)]
    pub milestones: Option<Vec<Milestone>>,
    #[serde(default)]
    pub pause_note: Option<String>,
    #[serde(default)]
    #[cfg_attr(feature = "specta", specta(type = Option<String>))]
    #[cfg_attr(feature = "schemars", schemars(with = "Option<String>"))]
    pub next_review_date: Option<NaiveDate>,
    #[serde(default)]
    pub clear_next_review_date: Option<bool>,
    #[serde(default)]
    pub sort_order: Option<i32>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[cfg_attr(feature = "schemars", derive(schemars::JsonSchema))]
pub struct DeferThreadReviewRequest {
    #[serde(default)]
    pub preset: Option<DeferPreset>,
    #[serde(default)]
    #[cfg_attr(feature = "specta", specta(type = Option<String>))]
    #[cfg_attr(feature = "schemars", schemars(with = "Option<String>"))]
    pub next_review_date: Option<NaiveDate>,
    #[serde(default)]
    #[cfg_attr(feature = "specta", specta(type = Option<String>))]
    #[cfg_attr(feature = "schemars", schemars(with = "Option<String>"))]
    pub today: Option<NaiveDate>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[cfg_attr(feature = "schemars", derive(schemars::JsonSchema))]
pub struct CreateTaskRequest {
    #[cfg_attr(feature = "specta", specta(type = String))]
    #[cfg_attr(feature = "schemars", schemars(with = "String"))]
    pub thread_id: Uuid,
    pub title: String,
    #[serde(default)]
    pub status: Option<TaskStatus>,
    #[serde(default)]
    pub waiting_note: Option<String>,
    #[serde(default)]
    pub subtasks: Option<Vec<Subtask>>,
    #[serde(default)]
    pub sort_order: Option<i32>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[cfg_attr(feature = "schemars", derive(schemars::JsonSchema))]
pub struct UpdateTaskRequest {
    #[serde(default)]
    #[cfg_attr(feature = "specta", specta(type = Option<String>))]
    #[cfg_attr(feature = "schemars", schemars(with = "Option<String>"))]
    pub thread_id: Option<Uuid>,
    #[serde(default)]
    pub title: Option<String>,
    #[serde(default)]
    pub status: Option<TaskStatus>,
    #[serde(default)]
    pub waiting_note: Option<String>,
    #[serde(default)]
    pub subtasks: Option<Vec<Subtask>>,
    #[serde(default)]
    pub sort_order: Option<i32>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[cfg_attr(feature = "schemars", derive(schemars::JsonSchema))]
pub struct CreateNoteRequest {
    pub content: String,
    #[serde(default)]
    #[cfg_attr(feature = "specta", specta(type = Option<String>))]
    #[cfg_attr(feature = "schemars", schemars(with = "Option<String>"))]
    pub thread_id: Option<Uuid>,
    #[serde(default)]
    pub is_pinned: Option<bool>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[cfg_attr(feature = "schemars", derive(schemars::JsonSchema))]
pub struct UpdateNoteRequest {
    #[serde(default)]
    pub content: Option<String>,
    #[serde(default)]
    #[cfg_attr(feature = "specta", specta(type = Option<String>))]
    #[cfg_attr(feature = "schemars", schemars(with = "Option<String>"))]
    pub thread_id: Option<Uuid>,
    #[serde(default)]
    pub clear_thread_id: Option<bool>,
    #[serde(default)]
    pub is_pinned: Option<bool>,
    #[serde(default)]
    pub is_archived: Option<bool>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[cfg_attr(feature = "schemars", derive(schemars::JsonSchema))]
pub struct ConvertNoteToTaskRequest {
    #[cfg_attr(feature = "specta", specta(type = String))]
    #[cfg_attr(feature = "schemars", schemars(with = "String"))]
    pub thread_id: Uuid,
    #[serde(default)]
    pub title: Option<String>,
    #[serde(default)]
    pub status: Option<TaskStatus>,
    #[serde(default)]
    pub waiting_note: Option<String>,
    #[serde(default)]
    pub archive_note: Option<bool>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[cfg_attr(feature = "schemars", derive(schemars::JsonSchema))]
pub struct ConvertNoteToTaskResponse {
    pub note: Note,
    pub task: Task,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[cfg_attr(feature = "schemars", derive(schemars::JsonSchema))]
pub struct AppendNoteToThreadDocRequest {
    #[cfg_attr(feature = "specta", specta(type = String))]
    #[cfg_attr(feature = "schemars", schemars(with = "String"))]
    pub thread_id: Uuid,
    #[serde(default)]
    pub heading: Option<String>,
    #[serde(default)]
    pub archive_note: Option<bool>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[cfg_attr(feature = "specta", derive(specta::Type))]
#[cfg_attr(feature = "schemars", derive(schemars::JsonSchema))]
pub struct AppendNoteToThreadDocResponse {
    pub note: Note,
    pub thread: Thread,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn enums_serialize_in_snake_case() {
        assert_eq!(serde_json::to_string(&ThreadScope::Work).unwrap(), "\"work\"");
        assert_eq!(serde_json::to_string(&ThreadScope::Life).unwrap(), "\"life\"");
        assert_eq!(
            serde_json::to_string(&ThreadMode::Maintain).unwrap(),
            "\"maintain\""
        );
        assert_eq!(
            serde_json::to_string(&TaskStatus::Waiting).unwrap(),
            "\"waiting\""
        );
        assert_eq!(
            serde_json::to_string(&DeferPreset::TwoWeeks).unwrap(),
            "\"two_weeks\""
        );
        assert_eq!(
            serde_json::to_string(&DeferPreset::OneMonth).unwrap(),
            "\"one_month\""
        );
    }

    #[test]
    fn milestone_is_current_defaults_to_false() {
        let parsed: Milestone =
            serde_json::from_str(r#"{"id":"m1","title":"Ship v1","done":false}"#).unwrap();
        assert!(!parsed.is_current);
    }

    #[cfg(feature = "schemars")]
    #[test]
    fn schemars_generates_schemas_for_domain_and_request_types() {
        let thread_schema = schemars::schema_for!(Thread);
        let task_schema = schemars::schema_for!(Task);
        let overview_schema = schemars::schema_for!(TodayOverviewResponse);
        let update_thread_schema = schemars::schema_for!(UpdateThreadRequest);

        assert!(serde_json::to_value(&thread_schema).unwrap().is_object());
        assert!(serde_json::to_value(&task_schema).unwrap().is_object());
        assert!(serde_json::to_value(&overview_schema).unwrap().is_object());
        assert!(serde_json::to_value(&update_thread_schema).unwrap().is_object());
    }

    #[cfg(feature = "specta")]
    #[test]
    fn specta_type_definitions_compile_and_register() {
        let mut types = specta::Types::default();
        let _ = <Thread as specta::Type>::definition(&mut types);
        let _ = <Task as specta::Type>::definition(&mut types);
        let _ = <Note as specta::Type>::definition(&mut types);
        let _ = <HealthResponse as specta::Type>::definition(&mut types);
        let _ = <WaitingTaskView as specta::Type>::definition(&mut types);
        let _ = <TodayOverviewResponse as specta::Type>::definition(&mut types);
        let _ = <ThreadDetailResponse as specta::Type>::definition(&mut types);
        let _ = <CreateThreadRequest as specta::Type>::definition(&mut types);
        let _ = <UpdateThreadRequest as specta::Type>::definition(&mut types);
        let _ = <DeferThreadReviewRequest as specta::Type>::definition(&mut types);
        let _ = <CreateTaskRequest as specta::Type>::definition(&mut types);
        let _ = <UpdateTaskRequest as specta::Type>::definition(&mut types);
        let _ = <CreateNoteRequest as specta::Type>::definition(&mut types);
        let _ = <UpdateNoteRequest as specta::Type>::definition(&mut types);
        let _ = <ConvertNoteToTaskRequest as specta::Type>::definition(&mut types);
        let _ = <ConvertNoteToTaskResponse as specta::Type>::definition(&mut types);
        let _ = <AppendNoteToThreadDocRequest as specta::Type>::definition(&mut types);
        let _ = <AppendNoteToThreadDocResponse as specta::Type>::definition(&mut types);
    }
}
