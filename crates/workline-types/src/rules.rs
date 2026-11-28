use chrono::{DateTime, Days, Months, NaiveDate, Utc};

use crate::{DeferPreset, Subtask, Task, TaskStatus, Thread, ThreadMode};

/// Apply a status transition to a `Task`, maintaining `waiting_since` and `completed_at` invariants.
///
/// - Entering `Waiting` sets `waiting_since = Some(now)` (or fills it if `None` while staying in `Waiting`);
///   leaving `Waiting` clears `waiting_since = None`.
/// - Entering `Done` sets `completed_at = Some(now)` (or fills it if `None` while staying in `Done`);
///   leaving `Done` clears `completed_at = None`.
/// - If `waiting_note` is `Some`, updates `task.waiting_note`.
pub fn apply_task_status_transition(
    task: &mut Task,
    next_status: TaskStatus,
    waiting_note: Option<String>,
    now: DateTime<Utc>,
) {
    let prev_status = task.status;
    task.status = next_status;

    if let Some(note) = waiting_note {
        task.waiting_note = note;
    }

    match next_status {
        TaskStatus::Waiting => {
            if prev_status != TaskStatus::Waiting || task.waiting_since.is_none() {
                task.waiting_since = Some(now);
            }
        }
        _ => {
            task.waiting_since = None;
        }
    }

    match next_status {
        TaskStatus::Done => {
            if prev_status != TaskStatus::Done || task.completed_at.is_none() {
                task.completed_at = Some(now);
            }
        }
        _ => {
            task.completed_at = None;
        }
    }
}

/// Replace `task.subtasks` and apply Workline's subtask-to-status promotion rule.
///
/// - If `task.status` is `TaskStatus::Todo` and at least one subtask is marked `done`,
///   promotes `task.status` to `TaskStatus::Doing`.
/// - Checking all subtasks MUST NOT silently auto-complete `task.status` to `TaskStatus::Done`.
pub fn apply_task_subtasks_update(task: &mut Task, subtasks: Vec<Subtask>) {
    task.subtasks = subtasks;
    if task.status == TaskStatus::Todo && task.subtasks.iter().any(|s| s.done) {
        task.status = TaskStatus::Doing;
    }
}

/// Returns `true` if tasks belonging to a thread in `mode` are actionable in Today view.
pub fn is_today_actionable_thread(mode: ThreadMode) -> bool {
    matches!(mode, ThreadMode::Active | ThreadMode::Maintain)
}

/// Returns `true` if `thread` is paused and its `next_review_date` is on or before `today`.
pub fn is_paused_thread_due(thread: &Thread, today: NaiveDate) -> bool {
    thread.mode == ThreadMode::Paused && thread.next_review_date.is_some_and(|d| today >= d)
}

/// Computes whole non-negative days elapsed since `waiting_since` relative to `now`.
pub fn compute_days_waited(waiting_since: Option<DateTime<Utc>>, now: DateTime<Utc>) -> i64 {
    waiting_since.map_or(0, |since| (now - since).num_days().max(0))
}

/// Computes the next review date for a deferred paused thread from `today`.
///
/// - `DeferPreset::TwoWeeks`: +14 days
/// - `DeferPreset::OneMonth`: +1 calendar month (clamped to valid end-of-month by `chrono::Months`)
pub fn compute_deferred_review_date(today: NaiveDate, preset: DeferPreset) -> NaiveDate {
    match preset {
        DeferPreset::TwoWeeks => today.checked_add_days(Days::new(14)).unwrap_or(today),
        DeferPreset::OneMonth => today
            .checked_add_months(Months::new(1))
            .unwrap_or_else(|| today.checked_add_days(Days::new(30)).unwrap_or(today)),
    }
}

/// Appends `note_content` (optionally prefixed with `heading`) onto a thread's `pinned_doc`.
pub fn append_note_to_pinned_doc(
    existing_doc: &str,
    note_content: &str,
    heading: Option<&str>,
) -> String {
    let trimmed_existing = existing_doc.trim_end();
    let trimmed_note = note_content.trim();
    let formatted_heading = heading
        .map(str::trim)
        .filter(|h| !h.is_empty())
        .map(|h| {
            if h.starts_with('#') {
                h.to_string()
            } else {
                format!("## {h}")
            }
        });

    let section = match (formatted_heading, trimmed_note.is_empty()) {
        (Some(h), false) => format!("{h}\n\n{trimmed_note}"),
        (Some(h), true) => h,
        (None, false) => trimmed_note.to_string(),
        (None, true) => return existing_doc.to_string(),
    };

    if trimmed_existing.is_empty() {
        section
    } else {
        format!("{trimmed_existing}\n\n{section}")
    }
}

#[cfg(test)]
mod tests {
    use chrono::TimeZone;
    use uuid::Uuid;

    use super::*;
    use crate::ThreadScope;

    fn sample_task(status: TaskStatus) -> Task {
        let created = Utc.with_ymd_and_hms(2026, 11, 1, 9, 0, 0).unwrap();
        Task {
            id: Uuid::new_v4(),
            thread_id: Uuid::new_v4(),
            title: "Verify release checklist".to_string(),
            status,
            waiting_note: String::new(),
            waiting_since: None,
            subtasks: Vec::new(),
            sort_order: 0,
            created_at: created,
            completed_at: None,
        }
    }

    fn sample_thread(mode: ThreadMode, next_review_date: Option<NaiveDate>) -> Thread {
        Thread {
            id: Uuid::new_v4(),
            name: "Q4 Platform".to_string(),
            scope: ThreadScope::Work,
            mode,
            pinned_doc: String::new(),
            milestones: Vec::new(),
            pause_note: String::new(),
            next_review_date,
            sort_order: 0,
            updated_at: Utc.with_ymd_and_hms(2026, 11, 1, 9, 0, 0).unwrap(),
        }
    }

    #[test]
    fn status_transition_entering_and_leaving_waiting() {
        let t1 = Utc.with_ymd_and_hms(2026, 11, 10, 10, 0, 0).unwrap();
        let t2 = Utc.with_ymd_and_hms(2026, 11, 12, 10, 0, 0).unwrap();
        let t3 = Utc.with_ymd_and_hms(2026, 11, 13, 10, 0, 0).unwrap();

        let mut task = sample_task(TaskStatus::Doing);
        apply_task_status_transition(
            &mut task,
            TaskStatus::Waiting,
            Some("Waiting on legal review".to_string()),
            t1,
        );
        assert_eq!(task.status, TaskStatus::Waiting);
        assert_eq!(task.waiting_since, Some(t1));
        assert_eq!(task.waiting_note, "Waiting on legal review");
        assert_eq!(task.completed_at, None);

        // Staying in Waiting preserves the original waiting_since timestamp while allowing note updates.
        apply_task_status_transition(
            &mut task,
            TaskStatus::Waiting,
            Some("Still waiting on legal sign-off".to_string()),
            t2,
        );
        assert_eq!(task.waiting_since, Some(t1));
        assert_eq!(task.waiting_note, "Still waiting on legal sign-off");

        // Staying in Waiting with missing waiting_since backfills it.
        task.waiting_since = None;
        apply_task_status_transition(&mut task, TaskStatus::Waiting, None, t2);
        assert_eq!(task.waiting_since, Some(t2));

        // Leaving Waiting clears waiting_since.
        apply_task_status_transition(&mut task, TaskStatus::Doing, None, t3);
        assert_eq!(task.status, TaskStatus::Doing);
        assert_eq!(task.waiting_since, None);
    }

    #[test]
    fn status_transition_entering_and_leaving_done() {
        let t1 = Utc.with_ymd_and_hms(2026, 11, 10, 10, 0, 0).unwrap();
        let t2 = Utc.with_ymd_and_hms(2026, 11, 12, 10, 0, 0).unwrap();
        let t3 = Utc.with_ymd_and_hms(2026, 11, 14, 10, 0, 0).unwrap();

        let mut task = sample_task(TaskStatus::Waiting);
        task.waiting_since = Some(t1);

        // Moving Waiting -> Done clears waiting_since and sets completed_at.
        apply_task_status_transition(&mut task, TaskStatus::Done, None, t2);
        assert_eq!(task.status, TaskStatus::Done);
        assert_eq!(task.waiting_since, None);
        assert_eq!(task.completed_at, Some(t2));

        // Staying in Done preserves original completed_at.
        apply_task_status_transition(&mut task, TaskStatus::Done, None, t3);
        assert_eq!(task.completed_at, Some(t2));

        // Staying in Done with missing completed_at backfills it.
        task.completed_at = None;
        apply_task_status_transition(&mut task, TaskStatus::Done, None, t3);
        assert_eq!(task.completed_at, Some(t3));

        // Reopening Done -> Todo clears completed_at.
        apply_task_status_transition(&mut task, TaskStatus::Todo, None, t3);
        assert_eq!(task.status, TaskStatus::Todo);
        assert_eq!(task.completed_at, None);
    }

    #[test]
    fn subtasks_update_promotes_todo_to_doing_but_never_auto_completes() {
        let mut task = sample_task(TaskStatus::Todo);

        // Unchecked subtasks keep Todo status.
        apply_task_subtasks_update(
            &mut task,
            vec![
                Subtask {
                    id: "s1".to_string(),
                    text: "Draft spec".to_string(),
                    done: false,
                },
                Subtask {
                    id: "s2".to_string(),
                    text: "Review spec".to_string(),
                    done: false,
                },
            ],
        );
        assert_eq!(task.status, TaskStatus::Todo);

        // Checking one subtask promotes Todo -> Doing.
        apply_task_subtasks_update(
            &mut task,
            vec![
                Subtask {
                    id: "s1".to_string(),
                    text: "Draft spec".to_string(),
                    done: true,
                },
                Subtask {
                    id: "s2".to_string(),
                    text: "Review spec".to_string(),
                    done: false,
                },
            ],
        );
        assert_eq!(task.status, TaskStatus::Doing);

        // Checking ALL subtasks MUST NOT auto-complete to Done.
        apply_task_subtasks_update(
            &mut task,
            vec![
                Subtask {
                    id: "s1".to_string(),
                    text: "Draft spec".to_string(),
                    done: true,
                },
                Subtask {
                    id: "s2".to_string(),
                    text: "Review spec".to_string(),
                    done: true,
                },
            ],
        );
        assert_eq!(task.status, TaskStatus::Doing);
        assert_eq!(task.completed_at, None);

        // Starting from Todo with ALL subtasks checked promotes only to Doing, never Done.
        let mut fresh_todo = sample_task(TaskStatus::Todo);
        apply_task_subtasks_update(
            &mut fresh_todo,
            vec![Subtask {
                id: "s1".to_string(),
                text: "Single step".to_string(),
                done: true,
            }],
        );
        assert_eq!(fresh_todo.status, TaskStatus::Doing);
        assert_eq!(fresh_todo.completed_at, None);

        // Waiting status is not overwritten by subtask updates.
        let mut waiting_task = sample_task(TaskStatus::Waiting);
        apply_task_subtasks_update(
            &mut waiting_task,
            vec![Subtask {
                id: "s1".to_string(),
                text: "Prep".to_string(),
                done: true,
            }],
        );
        assert_eq!(waiting_task.status, TaskStatus::Waiting);
    }

    #[test]
    fn today_actionable_thread_modes() {
        assert!(is_today_actionable_thread(ThreadMode::Active));
        assert!(is_today_actionable_thread(ThreadMode::Maintain));
        assert!(!is_today_actionable_thread(ThreadMode::Paused));
        assert!(!is_today_actionable_thread(ThreadMode::Archived));
    }

    #[test]
    fn paused_thread_due_checks_mode_and_date() {
        let today = NaiveDate::from_ymd_opt(2026, 11, 28).unwrap();
        let past = NaiveDate::from_ymd_opt(2026, 11, 20).unwrap();
        let future = NaiveDate::from_ymd_opt(2026, 12, 5).unwrap();

        assert!(is_paused_thread_due(
            &sample_thread(ThreadMode::Paused, Some(past)),
            today
        ));
        assert!(is_paused_thread_due(
            &sample_thread(ThreadMode::Paused, Some(today)),
            today
        ));
        assert!(!is_paused_thread_due(
            &sample_thread(ThreadMode::Paused, Some(future)),
            today
        ));
        assert!(!is_paused_thread_due(
            &sample_thread(ThreadMode::Paused, None),
            today
        ));
        assert!(!is_paused_thread_due(
            &sample_thread(ThreadMode::Active, Some(past)),
            today
        ));
        assert!(!is_paused_thread_due(
            &sample_thread(ThreadMode::Archived, Some(past)),
            today
        ));
    }

    #[test]
    fn compute_days_waited_handles_none_past_and_future() {
        let now = Utc.with_ymd_and_hms(2026, 11, 28, 12, 0, 0).unwrap();
        let three_days_ago = Utc.with_ymd_and_hms(2026, 11, 25, 11, 0, 0).unwrap();
        let future = Utc.with_ymd_and_hms(2026, 11, 30, 12, 0, 0).unwrap();

        assert_eq!(compute_days_waited(None, now), 0);
        assert_eq!(compute_days_waited(Some(three_days_ago), now), 3);
        assert_eq!(compute_days_waited(Some(future), now), 0);
    }

    #[test]
    fn compute_deferred_review_date_for_presets() {
        let base = NaiveDate::from_ymd_opt(2026, 11, 28).unwrap();
        assert_eq!(
            compute_deferred_review_date(base, DeferPreset::TwoWeeks),
            NaiveDate::from_ymd_opt(2026, 12, 12).unwrap()
        );
        assert_eq!(
            compute_deferred_review_date(base, DeferPreset::OneMonth),
            NaiveDate::from_ymd_opt(2026, 12, 28).unwrap()
        );

        // End-of-month clamping: Jan 31 + 1 month -> Feb 28 (non-leap year).
        let jan_31 = NaiveDate::from_ymd_opt(2026, 1, 31).unwrap();
        assert_eq!(
            compute_deferred_review_date(jan_31, DeferPreset::OneMonth),
            NaiveDate::from_ymd_opt(2026, 2, 28).unwrap()
        );
    }

    #[test]
    fn append_note_to_pinned_doc_formats_cleanly() {
        assert_eq!(
            append_note_to_pinned_doc("", "First note", None),
            "First note"
        );
        assert_eq!(
            append_note_to_pinned_doc("", "First note", Some("Decision")),
            "## Decision\n\nFirst note"
        );
        assert_eq!(
            append_note_to_pinned_doc("# Overview\n\nExisting text\n", "  New insight  ", None),
            "# Overview\n\nExisting text\n\nNew insight"
        );
        assert_eq!(
            append_note_to_pinned_doc(
                "# Overview",
                "Follow up with team",
                Some("### 2026-11-28")
            ),
            "# Overview\n\n### 2026-11-28\n\nFollow up with team"
        );
        assert_eq!(
            append_note_to_pinned_doc("# Overview", "   ", None),
            "# Overview"
        );
    }
}
