import { useEffect, useMemo, useState } from "react";
import {
  AlertTriangleIcon,
  ArchiveIcon,
  ArchiveRestoreIcon,
  ArrowUpRightIcon,
  CalendarClockIcon,
  CheckCircle2Icon,
  ClockIcon,
  FilePlus2Icon,
  InboxIcon,
  ListChecksIcon,
  ListPlusIcon,
  NotebookPenIcon,
  PencilIcon,
  PinIcon,
  PlayIcon,
  PlusIcon,
  SearchIcon,
  SendHorizontalIcon,
  XIcon,
} from "lucide-react";
import type {
  AppendNoteToThreadDocRequest,
  ConvertNoteToTaskRequest,
  CreateNoteRequest,
  CreateTaskRequest,
  DeferPreset,
  ListNotesQuery,
  Note,
  TaskStatus,
  Thread,
  TodayOverviewResponse,
  UpdateNoteRequest,
  UpdateTaskRequest,
  WaitingTaskView,
} from "@keeldesk/workline-client";
import {
  AppendNoteToDocDialog,
  ConvertNoteToTaskDialog,
} from "@/components/NoteConvertDialogs";
import { TaskItemWell } from "@/components/TaskItemWell";
import {
  EmptyState,
  MetricPill,
  StatusBadge,
  formatDateTimeCompact,
} from "@/components/ds";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Kbd } from "@/components/ui/kbd";
import { ScrollArea } from "@/components/ui/scroll-area";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  filterActionableThreadTasks,
  sortThreadsForAssignment,
  threadModeLabel,
  threadScopeLabel,
  type ScopeFilter,
} from "@/lib/workline-helpers";
import { cn } from "@/lib/utils";

type QuickCaptureMode = "note" | "task";

const UNASSIGNED_THREAD_VALUE = "__inbox__";

export interface TodayAndNotesViewProps {
  overview: TodayOverviewResponse;
  threads: Thread[];
  scopeFilter: ScopeFilter;
  onJumpToThread: (threadId: string) => void;
  onRequestCreateThread: () => void;
  onCreateNote: (input: CreateNoteRequest) => Promise<void>;
  onUpdateNote: (noteId: string, patch: UpdateNoteRequest) => Promise<void>;
  onQueryNotes: (query: ListNotesQuery) => Promise<Note[]>;
  onConvertNoteToTask: (
    noteId: string,
    input: ConvertNoteToTaskRequest,
  ) => Promise<void>;
  onAppendNoteToThreadDoc: (
    noteId: string,
    input: AppendNoteToThreadDocRequest,
  ) => Promise<void>;
  onCreateTask: (input: CreateTaskRequest) => Promise<void>;
  onUpdateTask: (taskId: string, patch: UpdateTaskRequest) => Promise<void>;
  onResumeThread: (threadId: string) => Promise<void>;
  onDeferThreadReview: (
    threadId: string,
    preset: DeferPreset,
    todayIso: string,
  ) => Promise<void>;
}

interface WaitingItemRowProps {
  item: WaitingTaskView;
  onJumpToThread: (threadId: string) => void;
  onUpdateTask: (taskId: string, patch: UpdateTaskRequest) => Promise<void>;
}

function WaitingItemRow({
  item,
  onJumpToThread,
  onUpdateTask,
}: WaitingItemRowProps) {
  const [isEditingNote, setIsEditingNote] = useState(false);
  const [noteDraft, setNoteDraft] = useState(item.task.waiting_note);
  const [isBusy, setIsBusy] = useState(false);

  useEffect(() => {
    setNoteDraft(item.task.waiting_note);
  }, [item.task.waiting_note]);

  const isFromPaused = item.from_paused_thread || item.thread_mode === "paused";

  async function handleSaveWaitingNote(
    event: React.FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault();
    setIsBusy(true);
    try {
      await onUpdateTask(item.task.id, { waiting_note: noteDraft.trim() });
      setIsEditingNote(false);
    } finally {
      setIsBusy(false);
    }
  }

  async function handleTransition(status: TaskStatus) {
    setIsBusy(true);
    try {
      await onUpdateTask(item.task.id, { status });
    } finally {
      setIsBusy(false);
    }
  }

  return (
    <div
      className={cn(
        "flex flex-col gap-2 rounded-md border bg-surface-sunken p-2.5",
        isFromPaused ? "border-status-warn-border" : "border-border-subtle",
        isBusy && "opacity-75",
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <StatusBadge tone="warn" mono>
            已等 {item.days_waited} 天
          </StatusBadge>

          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={() => onJumpToThread(item.task.thread_id)}
                className="inline-flex max-w-40 cursor-pointer items-center gap-1 rounded-xs border border-border-subtle bg-surface-panel px-1.5 py-0.5 text-micro font-medium text-ink-secondary transition-colors duration-150 outline-none hover:border-border-strong hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring"
              >
                <span className="truncate">{item.thread_name}</span>
                <ArrowUpRightIcon
                  aria-hidden="true"
                  className="size-3 shrink-0 text-ink-muted"
                />
              </button>
            </TooltipTrigger>
            <TooltipContent side="top">
              跳转至工作线「{item.thread_name}」
            </TooltipContent>
          </Tooltip>
        </div>

        <div className="flex items-center gap-1">
          <Button
            type="button"
            variant="secondary"
            size="xs"
            disabled={isBusy}
            onClick={() => void handleTransition("doing")}
          >
            <PlayIcon data-icon="inline-start" />
            <span>恢复进行中</span>
          </Button>
          <Button
            type="button"
            variant="outline"
            size="xs"
            disabled={isBusy}
            onClick={() => void handleTransition("done")}
          >
            <CheckCircle2Icon
              data-icon="inline-start"
              className="text-status-ok"
            />
            <span>已完成</span>
          </Button>
        </div>
      </div>

      {isFromPaused && (
        <div className="flex items-center gap-1.5 rounded-xs border border-status-warn-border bg-status-warn-subtle px-2 py-1 text-micro font-medium text-status-warn">
          <AlertTriangleIcon aria-hidden="true" className="size-3 shrink-0" />
          <span>工作线已暂停 · 仍存在待跟进项</span>
        </div>
      )}

      <p className="break-words text-body font-medium text-foreground">
        {item.task.title}
      </p>

      {isEditingNote ? (
        <form
          onSubmit={(event) => void handleSaveWaitingNote(event)}
          className="flex items-center gap-1.5"
        >
          <Input
            inputSize="sm"
            autoFocus
            value={noteDraft}
            onChange={(event) => setNoteDraft(event.currentTarget.value)}
            placeholder="等谁反馈 / 卡点说明..."
            aria-label="编辑等反馈说明"
            className="flex-1 bg-surface-canvas"
          />
          <Button type="submit" size="xs" disabled={isBusy}>
            保存
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={() => {
              setNoteDraft(item.task.waiting_note);
              setIsEditingNote(false);
            }}
          >
            取消
          </Button>
        </form>
      ) : (
        <div className="flex items-center justify-between gap-2 text-caption text-ink-secondary">
          <span className="min-w-0 truncate text-muted-foreground">
            等待说明：{item.task.waiting_note || "未填写（点击补充）"}
          </span>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={() => setIsEditingNote(true)}
          >
            <PencilIcon data-icon="inline-start" />
            <span>编辑</span>
          </Button>
        </div>
      )}
    </div>
  );
}

interface NoteItemRowProps {
  note: Note;
  thread?: Thread;
  assignableThreads: Thread[];
  onJumpToThread: (threadId: string) => void;
  onUpdateNote: (noteId: string, patch: UpdateNoteRequest) => Promise<void>;
  onOpenConvertTask: (note: Note) => void;
  onOpenAppendDoc: (note: Note) => void;
}

function NoteItemRow({
  note,
  thread,
  assignableThreads,
  onJumpToThread,
  onUpdateNote,
  onOpenConvertTask,
  onOpenAppendDoc,
}: NoteItemRowProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [contentDraft, setContentDraft] = useState(note.content);
  const [threadValue, setThreadValue] = useState(
    note.thread_id ?? UNASSIGNED_THREAD_VALUE,
  );
  const [isBusy, setIsBusy] = useState(false);

  useEffect(() => {
    setContentDraft(note.content);
    setThreadValue(note.thread_id ?? UNASSIGNED_THREAD_VALUE);
  }, [note.content, note.thread_id]);

  async function handleSaveEdit() {
    const trimmed = contentDraft.trim();
    if (!trimmed) {
      return;
    }
    setIsBusy(true);
    try {
      const nextThreadId =
        threadValue === UNASSIGNED_THREAD_VALUE ? null : threadValue;
      await onUpdateNote(note.id, {
        content: trimmed,
        thread_id: nextThreadId,
        clear_thread_id: nextThreadId === null && note.thread_id !== null,
      });
      setIsEditing(false);
    } finally {
      setIsBusy(false);
    }
  }

  async function handleQuickToggle(patch: UpdateNoteRequest) {
    setIsBusy(true);
    try {
      await onUpdateNote(note.id, patch);
    } finally {
      setIsBusy(false);
    }
  }

  return (
    <div
      className={cn(
        "flex flex-col gap-2 rounded-md border border-border-subtle bg-surface-sunken p-2.5 transition-colors duration-150 hover:border-border",
        note.is_pinned && "border-primary-border/60",
        isBusy && "opacity-75",
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-mono text-micro tabular-nums text-muted-foreground">
            {formatDateTimeCompact(note.created_at)}
          </span>

          {note.is_pinned && <Badge variant="default">置顶</Badge>}
          {note.is_archived && <Badge variant="outline">已归档</Badge>}

          {thread ? (
            <button
              type="button"
              onClick={() => onJumpToThread(thread.id)}
              className="inline-flex max-w-40 cursor-pointer items-center gap-1 rounded-xs border border-border-subtle bg-surface-panel px-1.5 py-0.5 text-micro text-ink-secondary outline-none hover:border-border-strong hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring"
            >
              <span className="truncate">{thread.name}</span>
              <ArrowUpRightIcon aria-hidden="true" className="size-3 shrink-0" />
            </button>
          ) : (
            <Badge variant="secondary" className="text-muted-foreground">
              收件箱
            </Badge>
          )}
        </div>

        <div className="flex items-center gap-0.5">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                disabled={isBusy}
                aria-label={note.is_pinned ? "取消置顶随手记" : "置顶随手记"}
                onClick={() =>
                  void handleQuickToggle({ is_pinned: !note.is_pinned })
                }
                className={cn(note.is_pinned && "text-primary")}
              >
                <PinIcon />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="top">
              {note.is_pinned ? "取消置顶" : "置顶随手记"}
            </TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                disabled={isBusy}
                aria-label="编辑随手记"
                onClick={() => setIsEditing((prev) => !prev)}
              >
                <PencilIcon />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="top">编辑内容或归属线</TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                disabled={isBusy}
                aria-label={note.is_archived ? "取消归档随手记" : "归档随手记"}
                onClick={() =>
                  void handleQuickToggle({ is_archived: !note.is_archived })
                }
              >
                {note.is_archived ? <ArchiveRestoreIcon /> : <ArchiveIcon />}
              </Button>
            </TooltipTrigger>
            <TooltipContent side="top">
              {note.is_archived ? "恢复至收件箱" : "归档随手记"}
            </TooltipContent>
          </Tooltip>
        </div>
      </div>

      {isEditing ? (
        <div className="flex flex-col gap-2">
          <Textarea
            textareaSize="sm"
            rows={3}
            autoFocus
            value={contentDraft}
            onChange={(event) => setContentDraft(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (
                (event.ctrlKey || event.metaKey) &&
                event.key === "Enter" &&
                !event.nativeEvent.isComposing
              ) {
                event.preventDefault();
                void handleSaveEdit();
              } else if (event.key === "Escape") {
                event.preventDefault();
                setContentDraft(note.content);
                setIsEditing(false);
              }
            }}
            aria-label="编辑随手记正文"
            className="bg-surface-canvas"
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Select value={threadValue} onValueChange={setThreadValue}>
              <SelectTrigger size="sm" className="max-w-52">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={UNASSIGNED_THREAD_VALUE}>
                  未分类收件箱
                </SelectItem>
                {assignableThreads.map((item) => (
                  <SelectItem key={item.id} value={item.id}>
                    {threadScopeLabel(item.scope)} · {item.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={() => {
                  setContentDraft(note.content);
                  setThreadValue(note.thread_id ?? UNASSIGNED_THREAD_VALUE);
                  setIsEditing(false);
                }}
              >
                取消
              </Button>
              <Button
                type="button"
                size="xs"
                disabled={isBusy || !contentDraft.trim()}
                onClick={() => void handleSaveEdit()}
              >
                保存
              </Button>
            </div>
          </div>
        </div>
      ) : (
        <p className="break-words whitespace-pre-wrap text-body text-foreground">
          {note.content}
        </p>
      )}

      {!isEditing && (
        <div className="flex flex-wrap items-center gap-1.5 border-t border-border-subtle pt-2">
          <Button
            type="button"
            variant="secondary"
            size="xs"
            onClick={() => onOpenConvertTask(note)}
          >
            <ListPlusIcon data-icon="inline-start" />
            <span>转为任务</span>
          </Button>
          <Button
            type="button"
            variant="outline"
            size="xs"
            onClick={() => onOpenAppendDoc(note)}
          >
            <FilePlus2Icon data-icon="inline-start" />
            <span>追加至置顶说明</span>
          </Button>
        </div>
      )}
    </div>
  );
}

export function TodayAndNotesView({
  overview,
  threads,
  scopeFilter,
  onJumpToThread,
  onRequestCreateThread,
  onCreateNote,
  onUpdateNote,
  onQueryNotes,
  onConvertNoteToTask,
  onAppendNoteToThreadDoc,
  onCreateTask,
  onUpdateTask,
  onResumeThread,
  onDeferThreadReview,
}: TodayAndNotesViewProps) {
  const threadMap = useMemo(() => {
    const map = new Map<string, Thread>();
    for (const thread of overview.threads) {
      map.set(thread.id, thread);
    }
    for (const thread of threads) {
      map.set(thread.id, thread);
    }
    return map;
  }, [overview.threads, threads]);

  const scopedThreads = useMemo(() => {
    const all = Array.from(threadMap.values());
    if (scopeFilter === "all") {
      return all;
    }
    return all.filter((item) => item.scope === scopeFilter);
  }, [threadMap, scopeFilter]);

  const assignableThreads = useMemo(
    () => sortThreadsForAssignment(scopedThreads),
    [scopedThreads],
  );

  // Quick-capture state
  const [captureMode, setCaptureMode] = useState<QuickCaptureMode>("note");
  const [noteContentDraft, setNoteContentDraft] = useState("");
  const [noteThreadValue, setNoteThreadValue] = useState<string>(
    UNASSIGNED_THREAD_VALUE,
  );
  const [notePinnedDraft, setNotePinnedDraft] = useState(false);
  const [isSubmittingNote, setIsSubmittingNote] = useState(false);

  const [taskThreadId, setTaskThreadId] = useState<string>("");
  const [taskStatus, setTaskStatus] = useState<TaskStatus>("doing");
  const [taskTitleDraft, setTaskTitleDraft] = useState("");
  const [taskWaitingNoteDraft, setTaskWaitingNoteDraft] = useState("");
  const [isSubmittingTask, setIsSubmittingTask] = useState(false);

  // Keep quick-task thread selector defaulted to first active/maintain thread
  useEffect(() => {
    if (assignableThreads.length === 0) {
      setTaskThreadId("");
      return;
    }
    const stillValid = assignableThreads.some(
      (item) => item.id === taskThreadId,
    );
    if (!stillValid) {
      setTaskThreadId(assignableThreads[0].id);
    }
  }, [assignableThreads, taskThreadId]);

  // Notes search & filter state
  const [noteSearchInput, setNoteSearchInput] = useState("");
  const [debouncedNoteSearch, setDebouncedNoteSearch] = useState("");
  const [pinnedOnly, setPinnedOnly] = useState(false);
  const [includeArchived, setIncludeArchived] = useState(false);
  const [queriedNotes, setQueriedNotes] = useState<Note[] | null>(null);
  const [isQueryingNotes, setIsQueryingNotes] = useState(false);

  // Note conversion modals
  const [noteToConvert, setNoteToConvert] = useState<Note | null>(null);
  const [noteToAppend, setNoteToAppend] = useState<Note | null>(null);
  const [busyPausedThreadId, setBusyPausedThreadId] = useState<string | null>(
    null,
  );

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedNoteSearch(noteSearchInput.trim());
    }, 220);
    return () => window.clearTimeout(timer);
  }, [noteSearchInput]);

  const hasCustomNoteFilters =
    debouncedNoteSearch.length > 0 || pinnedOnly || includeArchived;

  useEffect(() => {
    if (!hasCustomNoteFilters) {
      setQueriedNotes(null);
      setIsQueryingNotes(false);
      return;
    }

    let cancelled = false;
    setIsQueryingNotes(true);
    void onQueryNotes({
      q: debouncedNoteSearch || undefined,
      pinned_only: pinnedOnly || undefined,
      include_archived: includeArchived || undefined,
      limit: 60,
    })
      .then((items) => {
        if (!cancelled) {
          setQueriedNotes(items);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setQueriedNotes([]);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsQueryingNotes(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [
    hasCustomNoteFilters,
    debouncedNoteSearch,
    pinnedOnly,
    includeArchived,
    overview,
    onQueryNotes,
  ]);

  // Client-side guard: strictly non-paused (`active` / `maintain`) threads for Today Action Zone
  const doingTasks = useMemo(
    () =>
      filterActionableThreadTasks(
        overview.doing_tasks,
        threadMap,
        scopeFilter,
      ),
    [overview.doing_tasks, threadMap, scopeFilter],
  );

  const todoTasks = useMemo(
    () =>
      filterActionableThreadTasks(overview.todo_tasks, threadMap, scopeFilter),
    [overview.todo_tasks, threadMap, scopeFilter],
  );

  const waitingTasks = useMemo(() => {
    if (scopeFilter === "all") {
      return overview.waiting_tasks;
    }
    return overview.waiting_tasks.filter((item) => {
      const thread = threadMap.get(item.task.thread_id);
      return !thread || thread.scope === scopeFilter;
    });
  }, [overview.waiting_tasks, threadMap, scopeFilter]);

  const duePausedThreads = useMemo(() => {
    if (scopeFilter === "all") {
      return overview.due_paused_threads;
    }
    return overview.due_paused_threads.filter(
      (item) => item.scope === scopeFilter,
    );
  }, [overview.due_paused_threads, scopeFilter]);

  const visibleNotes = useMemo(() => {
    const base = queriedNotes ?? overview.recent_notes;
    if (scopeFilter === "all") {
      return base;
    }
    return base.filter((note) => {
      if (!note.thread_id) {
        return true;
      }
      const thread = threadMap.get(note.thread_id);
      return thread ? thread.scope === scopeFilter : true;
    });
  }, [queriedNotes, overview.recent_notes, scopeFilter, threadMap]);

  async function submitQuickNote() {
    const trimmed = noteContentDraft.trim();
    if (!trimmed || isSubmittingNote) {
      return;
    }
    setIsSubmittingNote(true);
    try {
      await onCreateNote({
        content: trimmed,
        thread_id:
          noteThreadValue === UNASSIGNED_THREAD_VALUE ? null : noteThreadValue,
        is_pinned: notePinnedDraft,
      });
      setNoteContentDraft("");
      setNotePinnedDraft(false);
    } finally {
      setIsSubmittingNote(false);
    }
  }

  async function handleQuickTaskSubmit(
    event: React.FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault();
    const trimmed = taskTitleDraft.trim();
    if (!trimmed || !taskThreadId || isSubmittingTask) {
      return;
    }
    setIsSubmittingTask(true);
    try {
      await onCreateTask({
        thread_id: taskThreadId,
        title: trimmed,
        status: taskStatus,
        waiting_note:
          taskStatus === "waiting" && taskWaitingNoteDraft.trim()
            ? taskWaitingNoteDraft.trim()
            : undefined,
      });
      setTaskTitleDraft("");
      setTaskWaitingNoteDraft("");
    } finally {
      setIsSubmittingTask(false);
    }
  }

  async function handlePausedThreadAction(
    threadId: string,
    action: "resume" | DeferPreset,
  ) {
    setBusyPausedThreadId(threadId);
    try {
      if (action === "resume") {
        await onResumeThread(threadId);
      } else {
        await onDeferThreadReview(threadId, action, overview.today);
      }
    } finally {
      setBusyPausedThreadId(null);
    }
  }

  return (
    <>
      <ConvertNoteToTaskDialog
        note={noteToConvert}
        threads={Array.from(threadMap.values())}
        onClose={() => setNoteToConvert(null)}
        onConfirmConvert={onConvertNoteToTask}
      />

      <AppendNoteToDocDialog
        note={noteToAppend}
        threads={Array.from(threadMap.values())}
        onClose={() => setNoteToAppend(null)}
        onConfirmAppend={onAppendNoteToThreadDoc}
      />

      <div className="flex min-h-0 flex-1 flex-col gap-3 p-3 md:overflow-hidden">
        {/* 1. Top Quick-Capture Bar */}
        <Card size="sm" className="shrink-0">
          <CardContent className="flex flex-col gap-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div
                role="group"
                aria-label="速记与快速建任务模式切换"
                className="inline-flex h-7 items-center gap-0.5 rounded-sm border border-border-subtle bg-surface-sunken p-0.5"
              >
                <button
                  type="button"
                  aria-pressed={captureMode === "note"}
                  onClick={() => setCaptureMode("note")}
                  className={cn(
                    "inline-flex h-6 cursor-pointer items-center gap-1.5 rounded-xs px-2.5 text-caption font-medium transition-colors duration-150 outline-none focus-visible:ring-1 focus-visible:ring-ring",
                    captureMode === "note"
                      ? "bg-surface-overlay text-foreground"
                      : "text-ink-muted hover:text-foreground",
                  )}
                >
                  <NotebookPenIcon aria-hidden="true" className="size-3.5" />
                  <span>随手记</span>
                </button>
                <button
                  type="button"
                  aria-pressed={captureMode === "task"}
                  onClick={() => setCaptureMode("task")}
                  className={cn(
                    "inline-flex h-6 cursor-pointer items-center gap-1.5 rounded-xs px-2.5 text-caption font-medium transition-colors duration-150 outline-none focus-visible:ring-1 focus-visible:ring-ring",
                    captureMode === "task"
                      ? "bg-surface-overlay text-foreground"
                      : "text-ink-muted hover:text-foreground",
                  )}
                >
                  <ListChecksIcon aria-hidden="true" className="size-3.5" />
                  <span>直接建任务</span>
                </button>
              </div>

              {captureMode === "note" ? (
                <div className="flex flex-wrap items-center gap-1.5 text-micro text-muted-foreground">
                  <span className="hidden sm:inline">
                    按 <Kbd>Enter</Kbd> 立即保存 · <Kbd>Shift + Enter</Kbd> 换行
                  </span>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-1.5 text-micro text-muted-foreground">
                  <span>今日基准日期：</span>
                  <span className="font-mono tabular-nums text-ink-secondary">
                    {overview.today}
                  </span>
                </div>
              )}
            </div>

            {captureMode === "note" ? (
              <div className="flex flex-col gap-2">
                <Textarea
                  rows={2}
                  value={noteContentDraft}
                  onChange={(event) =>
                    setNoteContentDraft(event.currentTarget.value)
                  }
                  onKeyDown={(event) => {
                    if (event.nativeEvent.isComposing) {
                      return;
                    }
                    if (
                      event.key === "Enter" &&
                      (!event.shiftKey || event.ctrlKey || event.metaKey)
                    ) {
                      event.preventDefault();
                      void submitQuickNote();
                    }
                  }}
                  placeholder="随手记下一闪而过的想法、命令、会议碎片或待跟进事项..."
                  aria-label="随手记快速输入框"
                  className="min-h-13 resize-y"
                />

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Select
                      value={noteThreadValue}
                      onValueChange={setNoteThreadValue}
                    >
                      <SelectTrigger
                        size="sm"
                        aria-label="选择随手记关联工作线"
                        className="max-w-56"
                      >
                        <SelectValue placeholder="未分类收件箱" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={UNASSIGNED_THREAD_VALUE}>
                          未分类收件箱
                        </SelectItem>
                        {assignableThreads.map((thread) => (
                          <SelectItem key={thread.id} value={thread.id}>
                            {threadScopeLabel(thread.scope)} · {thread.name}（
                            {threadModeLabel(thread.mode)}）
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>

                    <Button
                      type="button"
                      variant={notePinnedDraft ? "secondary" : "outline"}
                      size="sm"
                      aria-pressed={notePinnedDraft}
                      onClick={() => setNotePinnedDraft((prev) => !prev)}
                      className={cn(
                        notePinnedDraft &&
                          "border-primary-border text-primary-ink",
                      )}
                    >
                      <PinIcon data-icon="inline-start" />
                      <span>置顶</span>
                    </Button>
                  </div>

                  <Button
                    type="button"
                    size="sm"
                    disabled={isSubmittingNote || !noteContentDraft.trim()}
                    onClick={() => void submitQuickNote()}
                  >
                    <SendHorizontalIcon data-icon="inline-start" />
                    <span>{isSubmittingNote ? "保存中..." : "记录随手记"}</span>
                  </Button>
                </div>
              </div>
            ) : assignableThreads.length === 0 ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-dashed border-border bg-surface-sunken px-3 py-2.5 text-caption text-muted-foreground">
                <span>尚未创建可用工作线，任务需归属于具体工作线。</span>
                <Button
                  type="button"
                  size="xs"
                  onClick={onRequestCreateThread}
                >
                  <PlusIcon data-icon="inline-start" />
                  <span>先新建工作线</span>
                </Button>
              </div>
            ) : (
              <form
                onSubmit={(event) => void handleQuickTaskSubmit(event)}
                className="flex flex-col gap-2"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <Select value={taskThreadId} onValueChange={setTaskThreadId}>
                    <SelectTrigger
                      size="default"
                      aria-label="选择任务所属工作线"
                      className="w-full sm:w-56"
                    >
                      <SelectValue placeholder="选择工作线" />
                    </SelectTrigger>
                    <SelectContent>
                      {assignableThreads.map((thread) => (
                        <SelectItem key={thread.id} value={thread.id}>
                          {threadScopeLabel(thread.scope)} · {thread.name}（
                          {threadModeLabel(thread.mode)}）
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>

                  <Select
                    value={taskStatus}
                    onValueChange={(val) => setTaskStatus(val as TaskStatus)}
                  >
                    <SelectTrigger
                      size="default"
                      aria-label="选择新任务初始状态"
                      className="w-32"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="doing">进行中</SelectItem>
                      <SelectItem value="todo">待办</SelectItem>
                      <SelectItem value="waiting">等反馈</SelectItem>
                    </SelectContent>
                  </Select>

                  <Input
                    value={taskTitleDraft}
                    onChange={(event) =>
                      setTaskTitleDraft(event.currentTarget.value)
                    }
                    placeholder="输入任务标题，按 Enter 立即加入工作线..."
                    aria-label="新任务标题"
                    className="min-w-48 flex-1"
                  />

                  <Button
                    type="submit"
                    disabled={
                      isSubmittingTask ||
                      !taskTitleDraft.trim() ||
                      !taskThreadId
                    }
                  >
                    <PlusIcon data-icon="inline-start" />
                    <span>{isSubmittingTask ? "创建中..." : "新建任务"}</span>
                  </Button>
                </div>

                {taskStatus === "waiting" && (
                  <Input
                    inputSize="sm"
                    value={taskWaitingNoteDraft}
                    onChange={(event) =>
                      setTaskWaitingNoteDraft(event.currentTarget.value)
                    }
                    placeholder="可选：填写等谁反馈或外部依赖卡点..."
                    aria-label="新任务等反馈说明"
                  />
                )}
              </form>
            )}
          </CardContent>
        </Card>

        {/* 2. Main 12-Column Split Grid */}
        <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 lg:grid-cols-12">
          {/* Left Column (7 cols): 今日动手区 */}
          <Card
            size="sm"
            className="flex min-h-0 min-w-0 flex-col lg:col-span-7"
          >
            <CardHeader className="shrink-0 border-b">
              <CardTitle>
                <h2 className="flex items-center gap-2">
                  <ListChecksIcon
                    aria-hidden="true"
                    className="size-4 text-primary"
                  />
                  <span>今日动手区</span>
                </h2>
              </CardTitle>
              <CardDescription>
                仅聚合「推进中」与「日常维护」工作线的可执行任务，暂停线任务自动隐身降噪
              </CardDescription>
              <CardAction>
                <div className="flex items-center gap-1.5">
                  <MetricPill tone={doingTasks.length > 0 ? "primary" : "subtle"}>
                    进行中 {doingTasks.length}
                  </MetricPill>
                  <MetricPill tone="subtle">
                    待办 {todoTasks.length}
                  </MetricPill>
                </div>
              </CardAction>
            </CardHeader>

            <CardContent className="flex min-h-0 flex-1 flex-col p-0">
              <ScrollArea className="md:min-h-0 md:flex-1">
                <div className="flex flex-col gap-4 p-3">
                  {doingTasks.length === 0 && todoTasks.length === 0 ? (
                    <EmptyState
                      icon={<ListChecksIcon />}
                      title="当前没有待动手的推进任务"
                      description="可通过上方「直接建任务」或把右侧随手记一键转换为具体工作线任务。"
                      action={
                        assignableThreads.length === 0 ? (
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            onClick={onRequestCreateThread}
                          >
                            <PlusIcon data-icon="inline-start" />
                            <span>新建首条工作线</span>
                          </Button>
                        ) : (
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            onClick={() => setCaptureMode("task")}
                          >
                            <PlusIcon data-icon="inline-start" />
                            <span>新建今日任务</span>
                          </Button>
                        )
                      }
                    />
                  ) : (
                    <>
                      {/* Section: 进行中 */}
                      <section
                        aria-label="进行中任务"
                        className="flex flex-col gap-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="text-caption font-semibold text-foreground">
                            进行中
                          </h3>
                          <span className="font-mono text-micro tabular-nums text-muted-foreground">
                            {doingTasks.length} 项
                          </span>
                        </div>
                        {doingTasks.length === 0 ? (
                          <div className="rounded-md border border-dashed border-border-subtle bg-surface-sunken/40 px-3 py-2 text-caption text-muted-foreground">
                            暂无进行中任务，可从下方待办队列点选「进行中」拉入焦点。
                          </div>
                        ) : (
                          <div className="flex flex-col gap-2">
                            {doingTasks.map((task) => (
                              <TaskItemWell
                                key={task.id}
                                task={task}
                                thread={threadMap.get(task.thread_id)}
                                showThreadChip
                                onJumpToThread={onJumpToThread}
                                onUpdateTask={onUpdateTask}
                              />
                            ))}
                          </div>
                        )}
                      </section>

                      {/* Section: 待办队列 */}
                      <section
                        aria-label="待办队列任务"
                        className="flex flex-col gap-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="text-caption font-semibold text-ink-secondary">
                            待办队列
                          </h3>
                          <span className="font-mono text-micro tabular-nums text-muted-foreground">
                            {todoTasks.length} 项
                          </span>
                        </div>
                        {todoTasks.length === 0 ? (
                          <div className="rounded-md border border-dashed border-border-subtle bg-surface-sunken/40 px-3 py-2 text-caption text-muted-foreground">
                            待办队列已清空。
                          </div>
                        ) : (
                          <div className="flex flex-col gap-2">
                            {todoTasks.map((task) => (
                              <TaskItemWell
                                key={task.id}
                                task={task}
                                thread={threadMap.get(task.thread_id)}
                                showThreadChip
                                onJumpToThread={onJumpToThread}
                                onUpdateTask={onUpdateTask}
                              />
                            ))}
                          </div>
                        )}
                      </section>
                    </>
                  )}
                </div>
              </ScrollArea>
            </CardContent>
          </Card>

          {/* Right Column (5 cols): 跟进雷达与随手记收件箱 */}
          <div className="flex min-h-0 min-w-0 flex-col gap-3 lg:col-span-5 md:overflow-y-auto">
            {/* Panel B: 到期暂停工作线提醒 (prominent when > 0) */}
            {duePausedThreads.length > 0 && (
              <Card
                size="sm"
                className="shrink-0 border-status-warn-border"
              >
                <CardHeader className="border-b">
                  <CardTitle>
                    <h2 className="flex items-center gap-2 text-status-warn">
                      <CalendarClockIcon
                        aria-hidden="true"
                        className="size-4 shrink-0"
                      />
                      <span>到期暂停工作线提醒</span>
                    </h2>
                  </CardTitle>
                  <CardDescription>
                    已到达预设复盘日期，请人工确认恢复推进或继续顺延（系统绝不自动改状态）
                  </CardDescription>
                  <CardAction>
                    <MetricPill tone="warn">
                      {duePausedThreads.length} 条到期
                    </MetricPill>
                  </CardAction>
                </CardHeader>

                <CardContent className="p-0">
                  <ScrollArea viewportClassName="md:max-h-48">
                    <div className="flex flex-col gap-2 p-3">
                      {duePausedThreads.map((thread) => {
                        const isBusy = busyPausedThreadId === thread.id;
                        return (
                          <div
                            key={thread.id}
                            className="flex flex-col gap-2 rounded-md border border-status-warn-border bg-surface-sunken p-2.5"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex min-w-0 items-center gap-1.5">
                                <Badge variant="outline">
                                  {threadScopeLabel(thread.scope)}
                                </Badge>
                                <span className="truncate text-body font-semibold text-foreground">
                                  {thread.name}
                                </span>
                              </div>
                              <span className="font-mono text-micro tabular-nums text-status-warn">
                                查看日: {thread.next_review_date ?? "--"}
                              </span>
                            </div>

                            <p className="break-words text-caption text-ink-secondary">
                              断点说明：{thread.pause_note || "未记录断点说明"}
                            </p>

                            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                              <Button
                                type="button"
                                size="xs"
                                disabled={isBusy}
                                onClick={() =>
                                  void handlePausedThreadAction(
                                    thread.id,
                                    "resume",
                                  )
                                }
                              >
                                恢复推进
                              </Button>
                              <Button
                                type="button"
                                variant="secondary"
                                size="xs"
                                disabled={isBusy}
                                onClick={() =>
                                  void handlePausedThreadAction(
                                    thread.id,
                                    "two_weeks",
                                  )
                                }
                              >
                                顺延 2 周
                              </Button>
                              <Button
                                type="button"
                                variant="secondary"
                                size="xs"
                                disabled={isBusy}
                                onClick={() =>
                                  void handlePausedThreadAction(
                                    thread.id,
                                    "one_month",
                                  )
                                }
                              >
                                顺延 1 个月
                              </Button>
                              <Button
                                type="button"
                                variant="ghost"
                                size="xs"
                                onClick={() => onJumpToThread(thread.id)}
                                className="ml-auto"
                              >
                                查看详情
                              </Button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </ScrollArea>
                </CardContent>
              </Card>
            )}

            {/* Panel A: 等反馈跟进区 */}
            <Card size="sm" className="shrink-0">
              <CardHeader className="border-b">
                <CardTitle>
                  <h2 className="flex items-center gap-2">
                    <ClockIcon
                      aria-hidden="true"
                      className="size-4 text-status-warn"
                    />
                    <span>等反馈跟进区</span>
                  </h2>
                </CardTitle>
                <CardDescription>
                  外部阻塞与待回复事项（即使所属工作线已暂停也保持可见防遗忘）
                </CardDescription>
                <CardAction>
                  <MetricPill
                    tone={waitingTasks.length > 0 ? "warn" : "subtle"}
                  >
                    {waitingTasks.length} 项
                  </MetricPill>
                </CardAction>
              </CardHeader>

              <CardContent className="p-0">
                {waitingTasks.length === 0 ? (
                  <div className="px-3 py-3 text-caption text-muted-foreground">
                    当前无等待外部反馈事项。
                  </div>
                ) : (
                  <ScrollArea viewportClassName="md:max-h-52">
                    <div className="flex flex-col gap-2 p-3">
                      {waitingTasks.map((item) => (
                        <WaitingItemRow
                          key={item.task.id}
                          item={item}
                          onJumpToThread={onJumpToThread}
                          onUpdateTask={onUpdateTask}
                        />
                      ))}
                    </div>
                  </ScrollArea>
                )}
              </CardContent>
            </Card>

            {/* Panel C: 近期随手记 */}
            <Card size="sm" className="flex min-h-56 flex-1 flex-col">
              <CardHeader className="shrink-0 border-b">
                <CardTitle>
                  <h2 className="flex items-center gap-2">
                    <InboxIcon
                      aria-hidden="true"
                      className="size-4 text-primary"
                    />
                    <span>近期随手记</span>
                  </h2>
                </CardTitle>
                <CardDescription>
                  零阻力收集箱 · 支持全文检索、一键转为任务或追加至工作线说明
                </CardDescription>
                <CardAction>
                  <MetricPill tone="subtle">
                    {isQueryingNotes ? "检索中" : `${visibleNotes.length} 条`}
                  </MetricPill>
                </CardAction>
              </CardHeader>

              <div className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-border-subtle px-3 py-2">
                <div className="relative min-w-36 flex-1">
                  <SearchIcon
                    aria-hidden="true"
                    className="pointer-events-none absolute top-1/2 left-2 size-3.5 -translate-y-1/2 text-ink-muted"
                  />
                  <Input
                    inputSize="sm"
                    value={noteSearchInput}
                    onChange={(event) =>
                      setNoteSearchInput(event.currentTarget.value)
                    }
                    placeholder="搜索随手记关键词..."
                    aria-label="搜索随手记"
                    className="pr-7 pl-7"
                  />
                  {noteSearchInput && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      aria-label="清空随手记搜索词"
                      onClick={() => setNoteSearchInput("")}
                      className="absolute top-1/2 right-1 -translate-y-1/2"
                    >
                      <XIcon />
                    </Button>
                  )}
                </div>

                <Button
                  type="button"
                  variant={pinnedOnly ? "secondary" : "outline"}
                  size="xs"
                  aria-pressed={pinnedOnly}
                  onClick={() => setPinnedOnly((prev) => !prev)}
                  className={cn(
                    pinnedOnly && "border-primary-border text-primary-ink",
                  )}
                >
                  仅看置顶
                </Button>

                <Button
                  type="button"
                  variant={includeArchived ? "secondary" : "outline"}
                  size="xs"
                  aria-pressed={includeArchived}
                  onClick={() => setIncludeArchived((prev) => !prev)}
                >
                  含已归档
                </Button>
              </div>

              <CardContent className="flex min-h-0 flex-1 flex-col p-0">
                {visibleNotes.length === 0 ? (
                  <div className="flex flex-1 p-3">
                    <EmptyState
                      icon={<NotebookPenIcon />}
                      title={
                        hasCustomNoteFilters
                          ? "未找到匹配的随手记"
                          : "随手记收件箱为空"
                      }
                      description={
                        hasCustomNoteFilters
                          ? "尝试清空搜索词或切换置顶/归档筛选条件。"
                          : "在顶部输入框敲入任何碎片想法并按 Enter，即可零摩擦留存。"
                      }
                    />
                  </div>
                ) : (
                  <ScrollArea className="md:min-h-0 md:flex-1">
                    <div className="flex flex-col gap-2 p-3">
                      {visibleNotes.map((note) => (
                        <NoteItemRow
                          key={note.id}
                          note={note}
                          thread={
                            note.thread_id
                              ? threadMap.get(note.thread_id)
                              : undefined
                          }
                          assignableThreads={assignableThreads}
                          onJumpToThread={onJumpToThread}
                          onUpdateNote={onUpdateNote}
                          onOpenConvertTask={setNoteToConvert}
                          onOpenAppendDoc={setNoteToAppend}
                        />
                      ))}
                    </div>
                  </ScrollArea>
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      </div>
    </>
  );
}
