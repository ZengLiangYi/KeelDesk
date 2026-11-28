import { useEffect, useMemo, useState } from "react";
import {
  CalendarClockIcon,
  CheckCircle2Icon,
  FlagIcon,
  FolderKanbanIcon,
  HistoryIcon,
  LayersIcon,
  ListChecksIcon,
  NotebookTextIcon,
  PauseCircleIcon,
  PencilIcon,
  PlayIcon,
  PlusIcon,
  RotateCcwIcon,
  TargetIcon,
  XIcon,
} from "lucide-react";
import {
  createMilestoneId,
  type AppendNoteToThreadDocRequest,
  type ConvertNoteToTaskRequest,
  type CreateTaskRequest,
  type CreateThreadRequest,
  type DeferPreset,
  type Milestone,
  type Note,
  type TaskStatus,
  type Thread,
  type ThreadDetailQuery,
  type ThreadDetailResponse,
  type ThreadMode,
  type ThreadScope,
  type UpdateTaskRequest,
  type UpdateThreadRequest,
} from "@keeldesk/workline-client";
import { MarkdownDocPanel } from "@/components/MarkdownDocPanel";
import {
  AppendNoteToDocDialog,
  ConvertNoteToTaskDialog,
} from "@/components/NoteConvertDialogs";
import { TaskItemWell } from "@/components/TaskItemWell";
import {
  CopyButton,
  EmptyState,
  MetricPill,
  StatusBadge,
  StatusDot,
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
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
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
  extractIsoCalendarDate,
  filterCompletedTasksByDateRange,
  formatWeeklyReportMarkdown,
  getMilestoneSummary,
  getSubtaskCounts,
  isThreadReviewDue,
  resolveCompletedRangePreset,
  shiftIsoDateDays,
  threadModeLabel,
  threadModeSectionTitle,
  threadScopeLabel,
  type CompletedDateRange,
  type ReviewRangePreset,
  type ScopeFilter,
} from "@/lib/workline-helpers";
import { cn } from "@/lib/utils";

type ModeRailFilter = "all" | ThreadMode;

const MODE_FILTER_TABS: { value: ModeRailFilter; label: string }[] = [
  { value: "all", label: "全部" },
  { value: "active", label: "推进中" },
  { value: "maintain", label: "维护" },
  { value: "paused", label: "暂停" },
  { value: "archived", label: "已归档" },
];

const ORDERED_MODES: ThreadMode[] = ["active", "maintain", "paused", "archived"];

const REVIEW_PRESET_BUTTONS: { value: ReviewRangePreset; label: string }[] = [
  { value: "this_week", label: "本周" },
  { value: "last_7_days", label: "近 7 天" },
  { value: "last_30_days", label: "近 30 天" },
  { value: "all", label: "全部" },
  { value: "custom", label: "自定义" },
];

export interface ThreadsViewProps {
  threads: Thread[];
  todayIso: string;
  scopeFilter: ScopeFilter;
  selectedThreadId: string | null;
  onSelectThread: (threadId: string) => void;
  threadDetail: ThreadDetailResponse | null;
  isLoadingDetail: boolean;
  onReloadDetail: (
    threadId: string,
    query?: ThreadDetailQuery,
  ) => Promise<void>;
  createDialogOpen: boolean;
  onCreateDialogOpenChange: (open: boolean) => void;
  onCreateThread: (input: CreateThreadRequest) => Promise<Thread>;
  onUpdateThread: (
    threadId: string,
    patch: UpdateThreadRequest,
  ) => Promise<void>;
  onResumeThread: (threadId: string) => Promise<void>;
  onDeferThreadReview: (
    threadId: string,
    preset: DeferPreset,
    todayIso: string,
  ) => Promise<void>;
  onCreateTask: (input: CreateTaskRequest) => Promise<void>;
  onUpdateTask: (taskId: string, patch: UpdateTaskRequest) => Promise<void>;
  onConvertNoteToTask: (
    noteId: string,
    input: ConvertNoteToTaskRequest,
  ) => Promise<void>;
  onAppendNoteToThreadDoc: (
    noteId: string,
    input: AppendNoteToThreadDocRequest,
  ) => Promise<void>;
}

interface CreateThreadDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  defaultScope: ThreadScope;
  todayIso: string;
  onCreateThread: (input: CreateThreadRequest) => Promise<Thread>;
}

function CreateThreadDialog({
  open,
  onOpenChange,
  defaultScope,
  todayIso,
  onCreateThread,
}: CreateThreadDialogProps) {
  const [name, setName] = useState("");
  const [scope, setScope] = useState<ThreadScope>(defaultScope);
  const [mode, setMode] = useState<ThreadMode>("active");
  const [pinnedDoc, setPinnedDoc] = useState("");
  const [pauseNote, setPauseNote] = useState("");
  const [nextReviewDate, setNextReviewDate] = useState(() =>
    shiftIsoDateDays(todayIso, 14),
  );
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      setName("");
      setScope(defaultScope);
      setMode("active");
      setPinnedDoc("");
      setPauseNote("");
      setNextReviewDate(shiftIsoDateDays(todayIso, 14));
    }
  }, [open, defaultScope, todayIso]);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = name.trim();
    if (!trimmed || isSubmitting) {
      return;
    }
    setIsSubmitting(true);
    try {
      await onCreateThread({
        name: trimmed,
        scope,
        mode,
        pinned_doc: pinnedDoc.trim() ? pinnedDoc : undefined,
        pause_note:
          mode === "paused" && pauseNote.trim() ? pauseNote.trim() : undefined,
        next_review_date:
          mode === "paused" && nextReviewDate ? nextReviewDate : undefined,
      });
      onOpenChange(false);
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <LayersIcon aria-hidden="true" className="size-4 text-primary" />
            <span>新建工作线</span>
          </DialogTitle>
          <DialogDescription>
            将专项课题、长期维护事项或生活事务收敛进独立工作线，自由切换推进、维护与暂停节奏。
          </DialogDescription>
        </DialogHeader>

        <form
          onSubmit={(event) => void handleSubmit(event)}
          className="flex flex-col gap-3"
        >
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="new-thread-name">工作线名称</Label>
            <Input
              id="new-thread-name"
              autoFocus
              required
              value={name}
              onChange={(event) => setName(event.currentTarget.value)}
              placeholder="例如：Q4 核心网关改造 / 家庭装修与采购..."
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="new-thread-scope">归属范围</Label>
              <Select
                value={scope}
                onValueChange={(val) => setScope(val as ThreadScope)}
              >
                <SelectTrigger id="new-thread-scope" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="work">工作 (work)</SelectItem>
                  <SelectItem value="life">生活 (life)</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="new-thread-mode">初始运行模式</Label>
              <Select
                value={mode}
                onValueChange={(val) => setMode(val as ThreadMode)}
              >
                <SelectTrigger id="new-thread-mode" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="active">推进中 (active)</SelectItem>
                  <SelectItem value="maintain">日常维护 (maintain)</SelectItem>
                  <SelectItem value="paused">暂停搁置 (paused)</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          {mode === "paused" && (
            <div className="grid grid-cols-1 gap-2.5 rounded-md border border-status-warn-border bg-surface-sunken p-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5 sm:col-span-2">
                <Label htmlFor="new-thread-pause-note">暂停断点说明</Label>
                <Input
                  id="new-thread-pause-note"
                  value={pauseNote}
                  onChange={(event) => setPauseNote(event.currentTarget.value)}
                  placeholder="记录停在哪里、等待什么前置条件..."
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="new-thread-review-date">下次查看日期</Label>
                <Input
                  id="new-thread-review-date"
                  type="date"
                  value={nextReviewDate}
                  onChange={(event) =>
                    setNextReviewDate(event.currentTarget.value)
                  }
                  className="font-mono tabular-nums"
                />
              </div>
            </div>
          )}

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="new-thread-doc">
              置顶说明 (可选 · 支持 Markdown)
            </Label>
            <Textarea
              id="new-thread-doc"
              rows={4}
              value={pinnedDoc}
              onChange={(event) => setPinnedDoc(event.currentTarget.value)}
              placeholder="# 目标与上下文&#10;- 关键仓库或文档链接..."
              className="font-mono text-code"
            />
          </div>

          <DialogFooter className="pt-1">
            <Button
              type="button"
              variant="outline"
              disabled={isSubmitting}
              onClick={() => onOpenChange(false)}
            >
              取消
            </Button>
            <Button type="submit" disabled={isSubmitting || !name.trim()}>
              {isSubmitting ? "创建中..." : "创建工作线"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function modeTone(mode: ThreadMode): "ok" | "info" | "warn" | "neutral" {
  switch (mode) {
    case "active":
      return "info";
    case "maintain":
      return "ok";
    case "paused":
      return "warn";
    case "archived":
      return "neutral";
  }
}

export function ThreadsView({
  threads,
  todayIso,
  scopeFilter,
  selectedThreadId,
  onSelectThread,
  threadDetail,
  isLoadingDetail,
  onReloadDetail,
  createDialogOpen,
  onCreateDialogOpenChange,
  onCreateThread,
  onUpdateThread,
  onResumeThread,
  onDeferThreadReview,
  onCreateTask,
  onUpdateTask,
  onConvertNoteToTask,
  onAppendNoteToThreadDoc,
}: ThreadsViewProps) {
  const [modeFilter, setModeFilter] = useState<ModeRailFilter>("all");

  // Header inline rename state
  const [isEditingName, setIsEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState("");
  const [isMutatingHeader, setIsMutatingHeader] = useState(false);
  const [isSavingDoc, setIsSavingDoc] = useState(false);

  // Pause checkpoint drafts
  const [pauseNoteDraft, setPauseNoteDraft] = useState("");
  const [reviewDateDraft, setReviewDateDraft] = useState("");
  const [isSavingCheckpoint, setIsSavingCheckpoint] = useState(false);

  // Milestones inline state
  const [newMilestoneTitle, setNewMilestoneTitle] = useState("");
  const [editingMilestoneId, setEditingMilestoneId] = useState<string | null>(
    null,
  );
  const [editingMilestoneText, setEditingMilestoneText] = useState("");
  const [isMutatingMilestones, setIsMutatingMilestones] = useState(false);

  // Open task quick-add state
  const [quickTaskTitle, setQuickTaskTitle] = useState("");
  const [quickTaskStatus, setQuickTaskStatus] = useState<TaskStatus>("doing");
  const [quickTaskWaitingNote, setQuickTaskWaitingNote] = useState("");
  const [isAddingTask, setIsAddingTask] = useState(false);

  // Completed history & weekly review state
  const [reviewPreset, setReviewPreset] =
    useState<ReviewRangePreset>("this_week");
  const [customFrom, setCustomFrom] = useState(() =>
    shiftIsoDateDays(todayIso, -6),
  );
  const [customTo, setCustomTo] = useState(todayIso);
  const [reopeningTaskId, setReopeningTaskId] = useState<string | null>(null);

  // Thread note conversion modals
  const [noteToConvert, setNoteToConvert] = useState<Note | null>(null);
  const [noteToAppend, setNoteToAppend] = useState<Note | null>(null);

  const activeThread = threadDetail?.thread ?? null;

  useEffect(() => {
    if (!activeThread) {
      return;
    }
    setIsEditingName(false);
    setNameDraft(activeThread.name);
    setPauseNoteDraft(activeThread.pause_note);
    setReviewDateDraft(activeThread.next_review_date ?? "");
    setEditingMilestoneId(null);
  }, [
    activeThread?.id,
    activeThread?.name,
    activeThread?.pause_note,
    activeThread?.next_review_date,
  ]);

  // Filter threads for left rail
  const scopedThreads = useMemo(() => {
    if (scopeFilter === "all") {
      return threads;
    }
    return threads.filter((thread) => thread.scope === scopeFilter);
  }, [threads, scopeFilter]);

  const railThreads = useMemo(() => {
    if (modeFilter === "all") {
      // Hide archived unless explicitly viewing `archived` or `all`? Show archived in its own bottom section when `all` is selected!
      return scopedThreads;
    }
    return scopedThreads.filter((thread) => thread.mode === modeFilter);
  }, [scopedThreads, modeFilter]);

  const groupedSections = useMemo(() => {
    const targetModes =
      modeFilter === "all" ? ORDERED_MODES : [modeFilter];
    return targetModes
      .map((mode) => ({
        mode,
        title: threadModeSectionTitle(mode),
        items: railThreads.filter((item) => item.mode === mode),
      }))
      .filter((section) => section.items.length > 0);
  }, [railThreads, modeFilter]);

  // Active completed range calculation
  const activeRange: CompletedDateRange = useMemo(() => {
    if (reviewPreset === "custom") {
      return {
        completedFrom: customFrom,
        completedTo: customTo,
      };
    }
    return resolveCompletedRangePreset(reviewPreset, todayIso);
  }, [reviewPreset, customFrom, customTo, todayIso]);

  // Re-query detail with completed_from / completed_to when user switches date preset on an active thread
  useEffect(() => {
    if (!selectedThreadId) {
      return;
    }
    void onReloadDetail(selectedThreadId, {
      completed_from: activeRange.completedFrom || undefined,
      completed_to: activeRange.completedTo || undefined,
      completed_limit: 150,
    });
  }, [
    selectedThreadId,
    activeRange.completedFrom,
    activeRange.completedTo,
    onReloadDetail,
  ]);

  const filteredCompletedTasks = useMemo(() => {
    const raw = threadDetail?.completed_tasks ?? [];
    return filterCompletedTasksByDateRange(raw, activeRange);
  }, [threadDetail?.completed_tasks, activeRange]);

  const weeklyReportMarkdown = useMemo(() => {
    if (!activeThread) {
      return "";
    }
    return formatWeeklyReportMarkdown(
      activeThread.name,
      filteredCompletedTasks,
      activeRange,
    );
  }, [activeThread, filteredCompletedTasks, activeRange]);

  const sortedOpenTasks = useMemo(() => {
    const items = threadDetail?.open_tasks ?? [];
    const statusOrder: Record<TaskStatus, number> = {
      doing: 0,
      waiting: 1,
      todo: 2,
      done: 3,
    };
    return [...items].sort((a, b) => {
      const diff = statusOrder[a.status] - statusOrder[b.status];
      if (diff !== 0) {
        return diff;
      }
      return a.sort_order - b.sort_order;
    });
  }, [threadDetail?.open_tasks]);

  async function handleSaveThreadName() {
    if (!activeThread) {
      return;
    }
    const trimmed = nameDraft.trim();
    if (!trimmed || trimmed === activeThread.name) {
      setNameDraft(activeThread.name);
      setIsEditingName(false);
      return;
    }
    setIsMutatingHeader(true);
    try {
      await onUpdateThread(activeThread.id, { name: trimmed });
      setIsEditingName(false);
    } finally {
      setIsMutatingHeader(false);
    }
  }

  async function handleChangeScope(nextScope: ThreadScope) {
    if (!activeThread || nextScope === activeThread.scope) {
      return;
    }
    setIsMutatingHeader(true);
    try {
      await onUpdateThread(activeThread.id, { scope: nextScope });
    } finally {
      setIsMutatingHeader(false);
    }
  }

  async function handleChangeMode(nextMode: ThreadMode) {
    if (!activeThread || nextMode === activeThread.mode) {
      return;
    }
    setIsMutatingHeader(true);
    try {
      if (nextMode === "paused" && !activeThread.next_review_date) {
        const defaultReview = shiftIsoDateDays(todayIso, 14);
        setReviewDateDraft(defaultReview);
        await onUpdateThread(activeThread.id, {
          mode: "paused",
          next_review_date: defaultReview,
        });
      } else {
        await onUpdateThread(activeThread.id, { mode: nextMode });
      }
    } finally {
      setIsMutatingHeader(false);
    }
  }

  async function handleSavePauseCheckpoint(
    event: React.FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault();
    if (!activeThread) {
      return;
    }
    setIsSavingCheckpoint(true);
    try {
      const trimmedDate = reviewDateDraft.trim();
      await onUpdateThread(activeThread.id, {
        pause_note: pauseNoteDraft.trim(),
        next_review_date: trimmedDate || null,
        clear_next_review_date:
          !trimmedDate && activeThread.next_review_date !== null,
      });
    } finally {
      setIsSavingCheckpoint(false);
    }
  }

  async function handleCheckpointQuickAction(action: "resume" | DeferPreset) {
    if (!activeThread) {
      return;
    }
    setIsSavingCheckpoint(true);
    try {
      if (action === "resume") {
        await onResumeThread(activeThread.id);
      } else {
        await onDeferThreadReview(activeThread.id, action, todayIso);
      }
    } finally {
      setIsSavingCheckpoint(false);
    }
  }

  async function handleSavePinnedDoc(nextDoc: string) {
    if (!activeThread) {
      return;
    }
    setIsSavingDoc(true);
    try {
      await onUpdateThread(activeThread.id, { pinned_doc: nextDoc });
    } finally {
      setIsSavingDoc(false);
    }
  }

  async function persistMilestones(nextMilestones: Milestone[]) {
    if (!activeThread) {
      return;
    }
    setIsMutatingMilestones(true);
    try {
      await onUpdateThread(activeThread.id, { milestones: nextMilestones });
    } finally {
      setIsMutatingMilestones(false);
    }
  }

  async function handleAddMilestone(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activeThread) {
      return;
    }
    const trimmed = newMilestoneTitle.trim();
    if (!trimmed) {
      return;
    }
    const hasCurrent = activeThread.milestones.some((item) => item.is_current);
    const nextMilestones: Milestone[] = [
      ...activeThread.milestones,
      {
        id: createMilestoneId(),
        title: trimmed,
        done: false,
        is_current: !hasCurrent,
      },
    ];
    setNewMilestoneTitle("");
    await persistMilestones(nextMilestones);
  }

  function handleToggleMilestoneDone(milestoneId: string, done: boolean) {
    if (!activeThread) {
      return;
    }
    const nextMilestones = activeThread.milestones.map((item) =>
      item.id === milestoneId
        ? {
            ...item,
            done,
            is_current: done ? false : item.is_current,
          }
        : item,
    );
    void persistMilestones(nextMilestones);
  }

  function handleToggleMilestoneCurrent(milestoneId: string) {
    if (!activeThread) {
      return;
    }
    const target = activeThread.milestones.find(
      (item) => item.id === milestoneId,
    );
    if (!target) {
      return;
    }
    const nextCurrentState = !target.is_current;
    const nextMilestones = activeThread.milestones.map((item) => ({
      ...item,
      is_current: item.id === milestoneId ? nextCurrentState : false,
    }));
    void persistMilestones(nextMilestones);
  }

  function handleSaveMilestoneTitle(milestoneId: string) {
    if (!activeThread) {
      return;
    }
    const trimmed = editingMilestoneText.trim();
    if (!trimmed) {
      setEditingMilestoneId(null);
      return;
    }
    const nextMilestones = activeThread.milestones.map((item) =>
      item.id === milestoneId ? { ...item, title: trimmed } : item,
    );
    setEditingMilestoneId(null);
    void persistMilestones(nextMilestones);
  }

  function handleDeleteMilestone(milestoneId: string) {
    if (!activeThread) {
      return;
    }
    const nextMilestones = activeThread.milestones.filter(
      (item) => item.id !== milestoneId,
    );
    void persistMilestones(nextMilestones);
  }

  async function handleQuickAddOpenTask(
    event: React.FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault();
    if (!activeThread) {
      return;
    }
    const trimmed = quickTaskTitle.trim();
    if (!trimmed || isAddingTask) {
      return;
    }
    setIsAddingTask(true);
    try {
      await onCreateTask({
        thread_id: activeThread.id,
        title: trimmed,
        status: quickTaskStatus,
        waiting_note:
          quickTaskStatus === "waiting" && quickTaskWaitingNote.trim()
            ? quickTaskWaitingNote.trim()
            : undefined,
      });
      setQuickTaskTitle("");
      setQuickTaskWaitingNote("");
    } finally {
      setIsAddingTask(false);
    }
  }

  async function handleReopenCompletedTask(taskId: string) {
    setReopeningTaskId(taskId);
    try {
      await onUpdateTask(taskId, { status: "doing" });
    } finally {
      setReopeningTaskId(null);
    }
  }

  const milestoneSummary = activeThread
    ? getMilestoneSummary(activeThread.milestones)
    : { done: 0, total: 0, current: null };

  const isSelectedPausedDue = activeThread
    ? isThreadReviewDue(activeThread, todayIso)
    : false;

  return (
    <>
      <CreateThreadDialog
        open={createDialogOpen}
        onOpenChange={onCreateDialogOpenChange}
        defaultScope={scopeFilter === "life" ? "life" : "work"}
        todayIso={todayIso}
        onCreateThread={onCreateThread}
      />

      <ConvertNoteToTaskDialog
        note={noteToConvert}
        threads={threads}
        onClose={() => setNoteToConvert(null)}
        onConfirmConvert={onConvertNoteToTask}
      />

      <AppendNoteToDocDialog
        note={noteToAppend}
        threads={threads}
        onClose={() => setNoteToAppend(null)}
        onConfirmAppend={onAppendNoteToThreadDoc}
      />

      <div className="grid min-h-0 flex-1 grid-cols-1 gap-3 p-3 lg:grid-cols-12 md:overflow-hidden">
        {/* Left Rail (4 cols): 工作线导航列表 */}
        <Card
          size="sm"
          className="flex min-h-0 min-w-0 flex-col lg:col-span-4"
        >
          <CardHeader className="shrink-0 border-b">
            <CardTitle>
              <h2 className="flex items-center gap-2">
                <FolderKanbanIcon
                  aria-hidden="true"
                  className="size-4 text-primary"
                />
                <span>工作线目录</span>
              </h2>
            </CardTitle>
            <CardDescription>
              按运行状态分组展示全部工作线与阶段进度
            </CardDescription>
            <CardAction>
              <Button
                type="button"
                size="xs"
                onClick={() => onCreateDialogOpenChange(true)}
              >
                <PlusIcon data-icon="inline-start" />
                <span>新建工作线</span>
              </Button>
            </CardAction>
          </CardHeader>

          {/* Mode Filter Strip */}
          <div
            role="group"
            aria-label="按运行状态筛选工作线"
            className="flex shrink-0 flex-wrap items-center gap-1 border-b border-border-subtle px-3 py-2"
          >
            {MODE_FILTER_TABS.map((tab) => {
              const active = modeFilter === tab.value;
              return (
                <button
                  key={tab.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setModeFilter(tab.value)}
                  className={cn(
                    "inline-flex h-6 cursor-pointer items-center rounded-xs border px-2 text-micro font-medium transition-colors duration-150 outline-none focus-visible:ring-1 focus-visible:ring-ring",
                    active
                      ? "border-border bg-surface-overlay text-foreground"
                      : "border-transparent text-ink-muted hover:bg-surface-hover hover:text-foreground",
                  )}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <CardContent className="flex min-h-0 flex-1 flex-col p-0">
            <ScrollArea className="md:min-h-0 md:flex-1">
              <div className="flex flex-col gap-3.5 p-3">
                {groupedSections.length === 0 ? (
                  <EmptyState
                    icon={<LayersIcon />}
                    title="暂无匹配的工作线"
                    description="新建一条工作线以沉淀置顶说明、阶段节点与任务执行链路。"
                    action={
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => onCreateDialogOpenChange(true)}
                      >
                        <PlusIcon data-icon="inline-start" />
                        <span>新建工作线</span>
                      </Button>
                    }
                  />
                ) : (
                  groupedSections.map((section) => (
                    <section
                      key={section.mode}
                      aria-label={`${section.title}工作线分组`}
                      className="flex flex-col gap-1.5"
                    >
                      <div className="flex items-center justify-between gap-2 px-0.5">
                        <div className="flex items-center gap-1.5">
                          <StatusDot tone={modeTone(section.mode)} />
                          <h3 className="text-micro font-semibold text-ink-secondary">
                            {section.title}
                          </h3>
                        </div>
                        <span className="font-mono text-micro tabular-nums text-muted-foreground">
                          {section.items.length}
                        </span>
                      </div>

                      <div className="flex flex-col gap-1.5">
                        {section.items.map((thread) => {
                          const isSelected = thread.id === selectedThreadId;
                          const ms = getMilestoneSummary(thread.milestones);
                          const reviewDue = isThreadReviewDue(thread, todayIso);

                          return (
                            <button
                              key={thread.id}
                              type="button"
                              onClick={() => onSelectThread(thread.id)}
                              className={cn(
                                "flex w-full cursor-pointer flex-col gap-1.5 rounded-md border p-2.5 text-left transition-colors duration-150 ease-(--ease-out-quart) outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
                                isSelected
                                  ? "border-primary-border bg-primary-subtle/50"
                                  : reviewDue
                                    ? "border-status-warn-border bg-surface-sunken hover:bg-surface-hover"
                                    : "border-border-subtle bg-surface-sunken hover:border-border hover:bg-surface-hover/70",
                              )}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex min-w-0 items-center gap-1.5">
                                  <Badge
                                    variant="outline"
                                    className="shrink-0 px-1.5 py-0"
                                  >
                                    {threadScopeLabel(thread.scope)}
                                  </Badge>
                                  <span className="truncate text-body font-medium text-foreground">
                                    {thread.name}
                                  </span>
                                </div>

                                {ms.total > 0 && (
                                  <span className="shrink-0 font-mono text-micro tabular-nums text-ink-secondary">
                                    {ms.done}/{ms.total}
                                  </span>
                                )}
                              </div>

                              {ms.current && (
                                <div className="flex items-center gap-1 text-micro text-primary-ink">
                                  <TargetIcon
                                    aria-hidden="true"
                                    className="size-3 shrink-0"
                                  />
                                  <span className="truncate">
                                    当前：{ms.current.title}
                                  </span>
                                </div>
                              )}

                              {thread.mode === "paused" && (
                                <div className="flex flex-wrap items-center justify-between gap-1.5 text-micro">
                                  <span className="min-w-0 flex-1 truncate text-muted-foreground">
                                    {thread.pause_note || "已暂停搁置"}
                                  </span>
                                  {thread.next_review_date && (
                                    <span
                                      className={cn(
                                        "shrink-0 font-mono tabular-nums",
                                        reviewDue
                                          ? "font-medium text-status-warn"
                                          : "text-muted-foreground",
                                      )}
                                    >
                                      {reviewDue ? "到期 " : "查看 "}
                                      {thread.next_review_date}
                                    </span>
                                  )}
                                </div>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    </section>
                  ))
                )}
              </div>
            </ScrollArea>
          </CardContent>
        </Card>

        {/* Right Detail Workspace (8 cols) */}
        <Card
          size="sm"
          className="flex min-h-0 min-w-0 flex-col lg:col-span-8"
        >
          {!activeThread ? (
            <CardContent className="flex min-h-80 flex-1 items-center justify-center p-4">
              {isLoadingDetail ? (
                <div className="flex items-center gap-2 text-caption text-muted-foreground">
                  <StatusDot tone="info" />
                  <span>正在加载工作线详情...</span>
                </div>
              ) : (
                <EmptyState
                  icon={<FolderKanbanIcon />}
                  title="选择左侧工作线或新建一条工作线"
                  description="每条工作线独立承载置顶 Markdown 说明、阶段节点、可执行任务以及支持周报复制的历史记录。"
                  action={
                    <Button
                      type="button"
                      size="sm"
                      onClick={() => onCreateDialogOpenChange(true)}
                    >
                      <PlusIcon data-icon="inline-start" />
                      <span>新建工作线</span>
                    </Button>
                  }
                />
              )}
            </CardContent>
          ) : (
            <>
              {/* Thread Detail Header */}
              <CardHeader className="shrink-0 border-b">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <StatusBadge tone={modeTone(activeThread.mode)}>
                        {threadModeLabel(activeThread.mode)}
                      </StatusBadge>
                      <Badge variant="outline">
                        {threadScopeLabel(activeThread.scope)}
                      </Badge>
                      <span className="font-mono text-micro tabular-nums text-muted-foreground">
                        更新于 {formatDateTimeCompact(activeThread.updated_at)}
                      </span>
                    </div>

                    {isEditingName ? (
                      <div className="flex items-center gap-1.5">
                        <Input
                          inputSize="sm"
                          autoFocus
                          value={nameDraft}
                          aria-label="编辑工作线名称"
                          onChange={(event) =>
                            setNameDraft(event.currentTarget.value)
                          }
                          onKeyDown={(event) => {
                            if (
                              event.key === "Enter" &&
                              !event.nativeEvent.isComposing
                            ) {
                              event.preventDefault();
                              void handleSaveThreadName();
                            } else if (event.key === "Escape") {
                              event.preventDefault();
                              setNameDraft(activeThread.name);
                              setIsEditingName(false);
                            }
                          }}
                          className="max-w-md bg-surface-sunken"
                        />
                        <Button
                          type="button"
                          size="xs"
                          disabled={isMutatingHeader}
                          onClick={() => void handleSaveThreadName()}
                        >
                          保存
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="xs"
                          onClick={() => {
                            setNameDraft(activeThread.name);
                            setIsEditingName(false);
                          }}
                        >
                          取消
                        </Button>
                      </div>
                    ) : (
                      <div className="flex min-w-0 items-center gap-1.5">
                        <h2
                          onDoubleClick={() => setIsEditingName(true)}
                          className="truncate text-title-lg font-semibold text-foreground"
                        >
                          {activeThread.name}
                        </h2>
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-xs"
                              aria-label="重命名工作线"
                              onClick={() => setIsEditingName(true)}
                            >
                              <PencilIcon />
                            </Button>
                          </TooltipTrigger>
                          <TooltipContent side="top">
                            重命名工作线（也可双击标题）
                          </TooltipContent>
                        </Tooltip>
                      </div>
                    )}
                  </div>

                  {/* Scope & Mode Switchers */}
                  <div className="flex flex-wrap items-center gap-2">
                    <Select
                      value={activeThread.scope}
                      disabled={isMutatingHeader}
                      onValueChange={(val) =>
                        void handleChangeScope(val as ThreadScope)
                      }
                    >
                      <SelectTrigger
                        size="sm"
                        aria-label="切换工作线归属范围"
                        className="w-24"
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="work">工作</SelectItem>
                        <SelectItem value="life">生活</SelectItem>
                      </SelectContent>
                    </Select>

                    <Select
                      value={activeThread.mode}
                      disabled={isMutatingHeader}
                      onValueChange={(val) =>
                        void handleChangeMode(val as ThreadMode)
                      }
                    >
                      <SelectTrigger
                        size="sm"
                        aria-label="切换工作线运行模式"
                        className="w-32"
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="active">推进中</SelectItem>
                        <SelectItem value="maintain">日常维护</SelectItem>
                        <SelectItem value="paused">暂停搁置</SelectItem>
                        <SelectItem value="archived">已归档</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              </CardHeader>

              {/* Scrollable Detail Workspace Body */}
              <CardContent className="flex min-h-0 flex-1 flex-col p-0">
                <ScrollArea className="md:min-h-0 md:flex-1">
                  <div className="flex flex-col gap-4 p-3">
                    {/* 1. Pause Checkpoint Panel (Sunken Surface when `paused`) */}
                    {activeThread.mode === "paused" && (
                      <section
                        aria-label="暂停工作线断点管理"
                        className={cn(
                          "flex flex-col gap-3 rounded-md border bg-surface-sunken p-3",
                          isSelectedPausedDue
                            ? "border-status-warn-border"
                            : "border-border-subtle",
                        )}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            {isSelectedPausedDue ? (
                              <CalendarClockIcon
                                aria-hidden="true"
                                className="size-4 text-status-warn"
                              />
                            ) : (
                              <PauseCircleIcon
                                aria-hidden="true"
                                className="size-4 text-status-warn"
                              />
                            )}
                            <h3 className="text-body font-semibold text-foreground">
                              暂停断点与复盘提醒
                            </h3>
                            {isSelectedPausedDue && (
                              <StatusBadge tone="warn">
                                已到预设查看日期
                              </StatusBadge>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-1.5">
                            <Button
                              type="button"
                              size="xs"
                              disabled={isSavingCheckpoint}
                              onClick={() =>
                                void handleCheckpointQuickAction("resume")
                              }
                            >
                              <PlayIcon data-icon="inline-start" />
                              <span>恢复推进</span>
                            </Button>
                            <Button
                              type="button"
                              variant="secondary"
                              size="xs"
                              disabled={isSavingCheckpoint}
                              onClick={() =>
                                void handleCheckpointQuickAction("two_weeks")
                              }
                            >
                              顺延 2 周
                            </Button>
                            <Button
                              type="button"
                              variant="secondary"
                              size="xs"
                              disabled={isSavingCheckpoint}
                              onClick={() =>
                                void handleCheckpointQuickAction("one_month")
                              }
                            >
                              顺延 1 个月
                            </Button>
                          </div>
                        </div>

                        <form
                          onSubmit={(event) =>
                            void handleSavePauseCheckpoint(event)
                          }
                          className="grid grid-cols-1 gap-2.5 md:grid-cols-12"
                        >
                          <div className="flex flex-col gap-1 md:col-span-7">
                            <Label htmlFor="thread-pause-note">
                              断点说明（停在何处、恢复条件）
                            </Label>
                            <Textarea
                              id="thread-pause-note"
                              textareaSize="sm"
                              rows={2}
                              value={pauseNoteDraft}
                              onChange={(event) =>
                                setPauseNoteDraft(event.currentTarget.value)
                              }
                              placeholder="例如：等上游 SDK v2 正式发版后再接入..."
                              className="bg-surface-canvas"
                            />
                          </div>

                          <div className="flex flex-col justify-between gap-2 md:col-span-5">
                            <div className="flex flex-col gap-1">
                              <Label htmlFor="thread-review-date">
                                下次查看日期 (YYYY-MM-DD)
                              </Label>
                              <Input
                                id="thread-review-date"
                                inputSize="sm"
                                type="date"
                                value={reviewDateDraft}
                                onChange={(event) =>
                                  setReviewDateDraft(event.currentTarget.value)
                                }
                                className="bg-surface-canvas font-mono tabular-nums"
                              />
                            </div>

                            <div className="flex items-center justify-end gap-1.5">
                              <Button
                                type="submit"
                                variant="outline"
                                size="xs"
                                disabled={isSavingCheckpoint}
                              >
                                {isSavingCheckpoint
                                  ? "保存中..."
                                  : "保存断点设置"}
                              </Button>
                            </div>
                          </div>
                        </form>
                      </section>
                    )}

                    {/* 2. Pinned Markdown Context (`pinned_doc`) */}
                    <MarkdownDocPanel
                      threadId={activeThread.id}
                      pinnedDoc={activeThread.pinned_doc}
                      isSaving={isSavingDoc}
                      onSavePinnedDoc={handleSavePinnedDoc}
                    />

                    {/* 3. Milestones Checklist (`milestones`, 3-5 阶段节点) */}
                    <section
                      aria-label="阶段节点进度"
                      className="flex flex-col gap-2.5 rounded-md border border-border-subtle bg-surface-sunken p-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <FlagIcon
                            aria-hidden="true"
                            className="size-3.5 text-primary"
                          />
                          <h3 className="text-body font-semibold text-foreground">
                            阶段节点 (3–5 关键里程碑)
                          </h3>
                        </div>

                        <MetricPill
                          tone={
                            milestoneSummary.total > 0 &&
                            milestoneSummary.done === milestoneSummary.total
                              ? "ok"
                              : "subtle"
                          }
                        >
                          {milestoneSummary.done}/{milestoneSummary.total}
                        </MetricPill>
                      </div>

                      {activeThread.milestones.length === 0 ? (
                        <p className="text-caption text-muted-foreground">
                          尚未拆解阶段节点。建议提炼 3–5 个宏观里程碑锚定推进水位。
                        </p>
                      ) : (
                        <div className="flex flex-col gap-1.5">
                          {activeThread.milestones.map((milestone) => (
                            <div
                              key={milestone.id}
                              className={cn(
                                "flex flex-wrap items-center justify-between gap-2 rounded-sm border px-2.5 py-1.5",
                                milestone.is_current
                                  ? "border-primary-border bg-primary-subtle/40"
                                  : "border-border-subtle bg-surface-panel",
                              )}
                            >
                              <div className="flex min-w-0 flex-1 items-center gap-2">
                                <Checkbox
                                  checked={milestone.done}
                                  disabled={isMutatingMilestones}
                                  onCheckedChange={(checked) =>
                                    handleToggleMilestoneDone(
                                      milestone.id,
                                      checked === true,
                                    )
                                  }
                                />

                                {editingMilestoneId === milestone.id ? (
                                  <div className="flex flex-1 items-center gap-1.5">
                                    <Input
                                      inputSize="sm"
                                      autoFocus
                                      value={editingMilestoneText}
                                      aria-label="编辑阶段节点名称"
                                      onChange={(event) =>
                                        setEditingMilestoneText(
                                          event.currentTarget.value,
                                        )
                                      }
                                      onKeyDown={(event) => {
                                        if (
                                          event.key === "Enter" &&
                                          !event.nativeEvent.isComposing
                                        ) {
                                          event.preventDefault();
                                          handleSaveMilestoneTitle(milestone.id);
                                        } else if (event.key === "Escape") {
                                          event.preventDefault();
                                          setEditingMilestoneId(null);
                                        }
                                      }}
                                      onBlur={() =>
                                        handleSaveMilestoneTitle(milestone.id)
                                      }
                                      className="flex-1 bg-surface-canvas"
                                    />
                                  </div>
                                ) : (
                                  <span
                                    onDoubleClick={() => {
                                      setEditingMilestoneId(milestone.id);
                                      setEditingMilestoneText(milestone.title);
                                    }}
                                    className={cn(
                                      "min-w-0 break-words text-body text-foreground",
                                      milestone.done &&
                                        "text-muted-foreground line-through",
                                    )}
                                  >
                                    {milestone.title}
                                  </span>
                                )}

                                {milestone.is_current && (
                                  <Badge variant="default">当前阶段</Badge>
                                )}
                              </div>

                              <div className="flex items-center gap-1">
                                {!milestone.done && (
                                  <Button
                                    type="button"
                                    variant={
                                      milestone.is_current
                                        ? "secondary"
                                        : "ghost"
                                    }
                                    size="xs"
                                    disabled={isMutatingMilestones}
                                    onClick={() =>
                                      handleToggleMilestoneCurrent(milestone.id)
                                    }
                                  >
                                    <TargetIcon data-icon="inline-start" />
                                    <span>
                                      {milestone.is_current
                                        ? "取消当前"
                                        : "设为当前"}
                                    </span>
                                  </Button>
                                )}

                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      size="icon-xs"
                                      disabled={isMutatingMilestones}
                                      aria-label="重命名阶段节点"
                                      onClick={() => {
                                        setEditingMilestoneId(milestone.id);
                                        setEditingMilestoneText(
                                          milestone.title,
                                        );
                                      }}
                                    >
                                      <PencilIcon />
                                    </Button>
                                  </TooltipTrigger>
                                  <TooltipContent side="top">
                                    重命名阶段节点
                                  </TooltipContent>
                                </Tooltip>

                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      size="icon-xs"
                                      disabled={isMutatingMilestones}
                                      aria-label={`移除阶段节点 ${milestone.title}`}
                                      onClick={() =>
                                        handleDeleteMilestone(milestone.id)
                                      }
                                      className="text-ink-muted hover:text-status-danger"
                                    >
                                      <XIcon />
                                    </Button>
                                  </TooltipTrigger>
                                  <TooltipContent side="top">
                                    移除该阶段节点
                                  </TooltipContent>
                                </Tooltip>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}

                      <form
                        onSubmit={(event) => void handleAddMilestone(event)}
                        className="flex items-center gap-2 pt-0.5"
                      >
                        <Input
                          inputSize="sm"
                          value={newMilestoneTitle}
                          onChange={(event) =>
                            setNewMilestoneTitle(event.currentTarget.value)
                          }
                          placeholder="新增阶段节点，例如：完成灰度验证并全量上线..."
                          aria-label="新增阶段节点标题"
                          className="flex-1 bg-surface-canvas"
                        />
                        <Button
                          type="submit"
                          variant="secondary"
                          size="sm"
                          disabled={
                            isMutatingMilestones || !newMilestoneTitle.trim()
                          }
                        >
                          <PlusIcon data-icon="inline-start" />
                          <span>添加节点</span>
                        </Button>
                      </form>
                    </section>

                    {/* 4. Open Tasks (`open_tasks`) */}
                    <section
                      aria-label="未完成任务列表"
                      className="flex flex-col gap-2.5 rounded-md border border-border-subtle bg-surface-sunken p-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <ListChecksIcon
                            aria-hidden="true"
                            className="size-3.5 text-primary"
                          />
                          <h3 className="text-body font-semibold text-foreground">
                            当前未完成任务
                          </h3>
                        </div>

                        <MetricPill tone="subtle">
                          {sortedOpenTasks.length} 项未完
                        </MetricPill>
                      </div>

                      {/* Inline Quick-Add Open Task */}
                      <form
                        onSubmit={(event) => void handleQuickAddOpenTask(event)}
                        className="flex flex-col gap-2 rounded-sm border border-border-subtle bg-surface-panel p-2"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <Select
                            value={quickTaskStatus}
                            onValueChange={(val) =>
                              setQuickTaskStatus(val as TaskStatus)
                            }
                          >
                            <SelectTrigger
                              size="sm"
                              aria-label="新任务状态"
                              className="w-28"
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
                            inputSize="sm"
                            value={quickTaskTitle}
                            onChange={(event) =>
                              setQuickTaskTitle(event.currentTarget.value)
                            }
                            placeholder="在本工作线下新增任务，按 Enter 提交..."
                            aria-label="在本工作线下新增任务标题"
                            className="min-w-44 flex-1 bg-surface-canvas"
                          />

                          <Button
                            type="submit"
                            size="sm"
                            disabled={isAddingTask || !quickTaskTitle.trim()}
                          >
                            <PlusIcon data-icon="inline-start" />
                            <span>{isAddingTask ? "添加中..." : "添加任务"}</span>
                          </Button>
                        </div>

                        {quickTaskStatus === "waiting" && (
                          <Input
                            inputSize="sm"
                            value={quickTaskWaitingNote}
                            onChange={(event) =>
                              setQuickTaskWaitingNote(event.currentTarget.value)
                            }
                            placeholder="填写等谁反馈或外部卡点..."
                            aria-label="新任务等待反馈说明"
                            className="bg-surface-canvas"
                          />
                        )}
                      </form>

                      {sortedOpenTasks.length === 0 ? (
                        <p className="py-2 text-caption text-muted-foreground">
                          本工作线暂无未完成任务。
                        </p>
                      ) : (
                        <div className="flex flex-col gap-2">
                          {sortedOpenTasks.map((task) => (
                            <TaskItemWell
                              key={task.id}
                              task={task}
                              thread={activeThread}
                              onUpdateTask={onUpdateTask}
                            />
                          ))}
                        </div>
                      )}
                    </section>

                    {/* 5. Completed History & Weekly Review (`completed_tasks`) */}
                    <section
                      aria-label="已完成历史与周报复盘"
                      className="flex flex-col gap-2.5 rounded-md border border-border-subtle bg-surface-sunken p-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <HistoryIcon
                            aria-hidden="true"
                            className="size-3.5 text-status-ok"
                          />
                          <h3 className="text-body font-semibold text-foreground">
                            已完成历史与周报复盘
                          </h3>
                          <MetricPill tone="ok">
                            {filteredCompletedTasks.length} 项完成
                          </MetricPill>
                        </div>

                        <CopyButton
                          value={weeklyReportMarkdown}
                          label="复制周报摘要"
                          copiedLabel="已复制周报"
                          variant="secondary"
                          size="xs"
                          showText
                        />
                      </div>

                      {/* Date Range Presets + Custom Picker */}
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-sm border border-border-subtle bg-surface-panel px-2.5 py-2">
                        <div
                          role="group"
                          aria-label="已完成任务时间范围预设"
                          className="flex flex-wrap items-center gap-1"
                        >
                          {REVIEW_PRESET_BUTTONS.map((preset) => {
                            const active = reviewPreset === preset.value;
                            return (
                              <button
                                key={preset.value}
                                type="button"
                                aria-pressed={active}
                                onClick={() => setReviewPreset(preset.value)}
                                className={cn(
                                  "inline-flex h-6 cursor-pointer items-center rounded-xs px-2 text-micro font-medium transition-colors duration-150 outline-none focus-visible:ring-1 focus-visible:ring-ring",
                                  active
                                    ? "bg-surface-active text-foreground"
                                    : "text-ink-muted hover:text-foreground",
                                )}
                              >
                                {preset.label}
                              </button>
                            );
                          })}
                        </div>

                        {reviewPreset === "custom" ? (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <Input
                              inputSize="sm"
                              type="date"
                              value={customFrom}
                              aria-label="已完成起始日期"
                              onChange={(event) =>
                                setCustomFrom(event.currentTarget.value)
                              }
                              className="w-36 bg-surface-canvas font-mono tabular-nums"
                            />
                            <span className="text-micro text-muted-foreground">
                              至
                            </span>
                            <Input
                              inputSize="sm"
                              type="date"
                              value={customTo}
                              aria-label="已完成结束日期"
                              onChange={(event) =>
                                setCustomTo(event.currentTarget.value)
                              }
                              className="w-36 bg-surface-canvas font-mono tabular-nums"
                            />
                          </div>
                        ) : (
                          activeRange.completedFrom && (
                            <span className="font-mono text-micro tabular-nums text-muted-foreground">
                              {activeRange.completedFrom} ~{" "}
                              {activeRange.completedTo}
                            </span>
                          )
                        )}
                      </div>

                      {filteredCompletedTasks.length === 0 ? (
                        <p className="py-2 text-caption text-muted-foreground">
                          所选时间范围内暂无已完成任务记录。
                        </p>
                      ) : (
                        <div className="flex flex-col gap-1.5">
                          {filteredCompletedTasks.map((task) => {
                            const completedDate = extractIsoCalendarDate(
                              task.completed_at,
                            );
                            const subtasks = getSubtaskCounts(task.subtasks);
                            const isReopening = reopeningTaskId === task.id;

                            return (
                              <div
                                key={task.id}
                                className="flex flex-wrap items-center justify-between gap-2 rounded-sm border border-border-subtle bg-surface-panel px-2.5 py-2"
                              >
                                <div className="flex min-w-0 flex-1 items-center gap-2">
                                  <CheckCircle2Icon
                                    aria-hidden="true"
                                    className="size-3.5 shrink-0 text-status-ok"
                                  />
                                  <span className="min-w-0 break-words text-body text-ink-secondary">
                                    {task.title}
                                  </span>
                                  {subtasks.total > 0 && (
                                    <MetricPill
                                      tone="subtle"
                                      className="px-1.5 py-0"
                                    >
                                      {subtasks.done}/{subtasks.total}
                                    </MetricPill>
                                  )}
                                </div>

                                <div className="flex items-center gap-2">
                                  {completedDate && (
                                    <span className="font-mono text-micro tabular-nums text-muted-foreground">
                                      {completedDate}
                                    </span>
                                  )}
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="xs"
                                    disabled={isReopening}
                                    onClick={() =>
                                      void handleReopenCompletedTask(task.id)
                                    }
                                  >
                                    <RotateCcwIcon data-icon="inline-start" />
                                    <span>撤回至进行中</span>
                                  </Button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </section>

                    {/* 6. Linked Thread Notes (`detail.notes`) */}
                    {threadDetail && threadDetail.notes.length > 0 && (
                      <section
                        aria-label="关联随手记"
                        className="flex flex-col gap-2 rounded-md border border-border-subtle bg-surface-sunken p-3"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <NotebookTextIcon
                              aria-hidden="true"
                              className="size-3.5 text-ink-secondary"
                            />
                            <h3 className="text-body font-semibold text-foreground">
                              关联随手记
                            </h3>
                          </div>
                          <MetricPill tone="subtle">
                            {threadDetail.notes.length} 条
                          </MetricPill>
                        </div>

                        <div className="flex flex-col gap-1.5">
                          {threadDetail.notes.map((note) => (
                            <div
                              key={note.id}
                              className="flex flex-col gap-1.5 rounded-sm border border-border-subtle bg-surface-panel p-2.5"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-mono text-micro tabular-nums text-muted-foreground">
                                  {formatDateTimeCompact(note.created_at)}
                                </span>
                                <div className="flex items-center gap-1">
                                  <Button
                                    type="button"
                                    variant="secondary"
                                    size="xs"
                                    onClick={() => setNoteToConvert(note)}
                                  >
                                    转为任务
                                  </Button>
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="xs"
                                    onClick={() => setNoteToAppend(note)}
                                  >
                                    追加至说明
                                  </Button>
                                </div>
                              </div>
                              <p className="break-words whitespace-pre-wrap text-caption text-ink-secondary">
                                {note.content}
                              </p>
                            </div>
                          ))}
                        </div>
                      </section>
                    )}
                  </div>
                </ScrollArea>
              </CardContent>
            </>
          )}
        </Card>
      </div>
    </>
  );
}
