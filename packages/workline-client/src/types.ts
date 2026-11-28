export type ThreadScope = "work" | "life";

export type ThreadMode = "active" | "maintain" | "paused" | "archived";

export type TaskStatus = "todo" | "doing" | "waiting" | "done";

export type DeferPreset = "two_weeks" | "one_month";

export interface Milestone {
  id: string;
  title: string;
  done: boolean;
  is_current: boolean;
}

export interface Subtask {
  id: string;
  text: string;
  done: boolean;
}

export interface Thread {
  id: string;
  name: string;
  scope: ThreadScope;
  mode: ThreadMode;
  pinned_doc: string;
  milestones: Milestone[];
  pause_note: string;
  next_review_date: string | null;
  sort_order: number;
  updated_at: string;
}

export interface Task {
  id: string;
  thread_id: string;
  title: string;
  status: TaskStatus;
  waiting_note: string;
  waiting_since: string | null;
  subtasks: Subtask[];
  sort_order: number;
  created_at: string;
  completed_at: string | null;
}

export interface Note {
  id: string;
  thread_id: string | null;
  content: string;
  is_pinned: boolean;
  is_archived: boolean;
  created_at: string;
  updated_at: string;
}

export interface HealthResponse {
  ok: boolean;
  service: string;
  version: string;
}

export interface WaitingTaskView {
  task: Task;
  thread_name: string;
  thread_mode: ThreadMode;
  from_paused_thread: boolean;
  days_waited: number;
}

export interface TodayOverviewResponse {
  today: string;
  doing_tasks: Task[];
  todo_tasks: Task[];
  waiting_tasks: WaitingTaskView[];
  due_paused_threads: Thread[];
  recent_notes: Note[];
  threads: Thread[];
}

export interface ThreadDetailResponse {
  thread: Thread;
  open_tasks: Task[];
  completed_tasks: Task[];
  notes: Note[];
}

export interface CreateThreadRequest {
  name: string;
  scope?: ThreadScope;
  mode?: ThreadMode;
  pinned_doc?: string;
  milestones?: Milestone[];
  pause_note?: string;
  next_review_date?: string | null;
  sort_order?: number;
}

export interface UpdateThreadRequest {
  name?: string;
  scope?: ThreadScope;
  mode?: ThreadMode;
  pinned_doc?: string;
  milestones?: Milestone[];
  pause_note?: string;
  next_review_date?: string | null;
  clear_next_review_date?: boolean;
  sort_order?: number;
}

export interface DeferThreadReviewRequest {
  preset?: DeferPreset;
  next_review_date?: string;
  today?: string;
}

export interface CreateTaskRequest {
  thread_id: string;
  title: string;
  status?: TaskStatus;
  waiting_note?: string;
  subtasks?: Subtask[];
  sort_order?: number;
}

export interface UpdateTaskRequest {
  thread_id?: string;
  title?: string;
  status?: TaskStatus;
  waiting_note?: string;
  subtasks?: Subtask[];
  sort_order?: number;
}

export interface CreateNoteRequest {
  content: string;
  thread_id?: string | null;
  is_pinned?: boolean;
}

export interface UpdateNoteRequest {
  content?: string;
  thread_id?: string | null;
  clear_thread_id?: boolean;
  is_pinned?: boolean;
  is_archived?: boolean;
}

export interface ConvertNoteToTaskRequest {
  thread_id: string;
  title?: string;
  status?: TaskStatus;
  waiting_note?: string;
  archive_note?: boolean;
}

export interface ConvertNoteToTaskResponse {
  note: Note;
  task: Task;
}

export interface AppendNoteToThreadDocRequest {
  thread_id: string;
  heading?: string;
  archive_note?: boolean;
}

export interface AppendNoteToThreadDocResponse {
  note: Note;
  thread: Thread;
}

export interface OverviewQuery {
  today?: string;
  scope?: ThreadScope;
  q?: string;
  recent_notes_limit?: number;
}

export interface ThreadDetailQuery {
  include_archived_notes?: boolean;
  completed_from?: string;
  completed_to?: string;
  completed_limit?: number;
}

export interface ListTasksQuery {
  thread_id?: string;
  status?: TaskStatus;
  include_done?: boolean;
  completed_from?: string;
  completed_to?: string;
}

export interface ListNotesQuery {
  q?: string;
  thread_id?: string;
  unassigned?: boolean;
  include_archived?: boolean;
  pinned_only?: boolean;
  limit?: number;
}
