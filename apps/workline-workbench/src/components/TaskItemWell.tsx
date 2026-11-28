import { useEffect, useState } from "react";
import {
  ArrowUpRightIcon,
  CheckCircle2Icon,
  ClockIcon,
  PencilIcon,
  PlusIcon,
  XIcon,
} from "lucide-react";
import {
  createSubtaskId,
  type Subtask,
  type Task,
  type TaskStatus,
  type Thread,
  type UpdateTaskRequest,
} from "@keeldesk/workline-client";
import { MetricPill, StatusDot } from "@/components/ds";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  areAllSubtasksCompleted,
  getSubtaskCounts,
  taskStatusLabel,
  threadScopeLabel,
} from "@/lib/workline-helpers";
import { cn } from "@/lib/utils";

export interface TaskItemWellProps {
  task: Task;
  thread?: Thread;
  showThreadChip?: boolean;
  onJumpToThread?: (threadId: string) => void;
  onUpdateTask: (taskId: string, patch: UpdateTaskRequest) => Promise<void>;
}

const STATUS_ACTIONS: { status: TaskStatus; label: string }[] = [
  { status: "todo", label: "待办" },
  { status: "doing", label: "进行中" },
  { status: "waiting", label: "等反馈" },
  { status: "done", label: "已完成" },
];

export function TaskItemWell({
  task,
  thread,
  showThreadChip = false,
  onJumpToThread,
  onUpdateTask,
}: TaskItemWellProps) {
  const [isEditingTitle, setIsEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState(task.title);
  const [isPromptingWaiting, setIsPromptingWaiting] = useState(false);
  const [waitingNoteDraft, setWaitingNoteDraft] = useState(task.waiting_note);
  const [isEditingWaitingNote, setIsEditingWaitingNote] = useState(false);
  const [isAddingSubtask, setIsAddingSubtask] = useState(false);
  const [subtaskDraft, setSubtaskDraft] = useState("");
  const [isBusy, setIsBusy] = useState(false);

  useEffect(() => {
    setTitleDraft(task.title);
  }, [task.title]);

  useEffect(() => {
    setWaitingNoteDraft(task.waiting_note);
  }, [task.waiting_note]);

  const subtaskCounts = getSubtaskCounts(task.subtasks);
  const allSubtasksDone = areAllSubtasksCompleted(task.subtasks);

  async function runPatch(patch: UpdateTaskRequest) {
    setIsBusy(true);
    try {
      await onUpdateTask(task.id, patch);
    } finally {
      setIsBusy(false);
    }
  }

  async function handleSaveTitle() {
    const trimmed = titleDraft.trim();
    if (!trimmed || trimmed === task.title) {
      setTitleDraft(task.title);
      setIsEditingTitle(false);
      return;
    }
    await runPatch({ title: trimmed });
    setIsEditingTitle(false);
  }

  function handleStatusClick(targetStatus: TaskStatus) {
    if (targetStatus === task.status) {
      return;
    }
    if (targetStatus === "waiting") {
      setWaitingNoteDraft(task.waiting_note);
      setIsPromptingWaiting(true);
      return;
    }
    setIsPromptingWaiting(false);
    void runPatch({ status: targetStatus });
  }

  async function handleConfirmWaiting(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await runPatch({
      status: "waiting",
      waiting_note: waitingNoteDraft.trim(),
    });
    setIsPromptingWaiting(false);
  }

  async function handleSaveWaitingNote(
    event: React.FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault();
    await runPatch({ waiting_note: waitingNoteDraft.trim() });
    setIsEditingWaitingNote(false);
  }

  function handleToggleSubtask(subtaskId: string, nextChecked: boolean) {
    const nextSubtasks: Subtask[] = task.subtasks.map((item) =>
      item.id === subtaskId ? { ...item, done: nextChecked } : item,
    );
    void runPatch({ subtasks: nextSubtasks });
  }

  function handleRemoveSubtask(subtaskId: string) {
    const nextSubtasks = task.subtasks.filter((item) => item.id !== subtaskId);
    void runPatch({ subtasks: nextSubtasks });
  }

  async function handleAddSubtask(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = subtaskDraft.trim();
    if (!trimmed) {
      return;
    }
    const nextSubtasks: Subtask[] = [
      ...task.subtasks,
      {
        id: createSubtaskId(),
        text: trimmed,
        done: false,
      },
    ];
    setSubtaskDraft("");
    await runPatch({ subtasks: nextSubtasks });
  }

  const statusTone =
    task.status === "doing"
      ? "info"
      : task.status === "waiting"
        ? "warn"
        : task.status === "done"
          ? "ok"
          : "neutral";

  return (
    <div
      data-slot="task-well"
      className={cn(
        "flex flex-col gap-2 rounded-md border border-border-subtle bg-surface-sunken p-2.5 transition-colors duration-150 ease-(--ease-out-quart) hover:border-border",
        isBusy && "opacity-75",
      )}
    >
      {/* Top Row: Thread Chip + Title + Status Quick Actions */}
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <StatusDot tone={statusTone} />

            {showThreadChip && thread && onJumpToThread && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    onClick={() => onJumpToThread(thread.id)}
                    className="inline-flex max-w-48 cursor-pointer items-center gap-1 rounded-xs border border-border-subtle bg-surface-panel px-1.5 py-0.5 text-micro font-medium text-ink-secondary transition-colors duration-150 outline-none hover:border-border-strong hover:bg-surface-hover hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring"
                  >
                    <span className="text-muted-foreground">
                      {threadScopeLabel(thread.scope)}
                    </span>
                    <span aria-hidden="true" className="text-border-strong">
                      /
                    </span>
                    <span className="truncate">{thread.name}</span>
                    <ArrowUpRightIcon
                      aria-hidden="true"
                      className="size-3 shrink-0 text-ink-muted"
                    />
                  </button>
                </TooltipTrigger>
                <TooltipContent side="top">
                  跳转至工作线「{thread.name}」详情
                </TooltipContent>
              </Tooltip>
            )}

            {subtaskCounts.total > 0 && (
              <MetricPill
                tone={allSubtasksDone ? "ok" : "subtle"}
                className="px-1.5 py-0"
              >
                {subtaskCounts.done}/{subtaskCounts.total}
              </MetricPill>
            )}
          </div>

          {isEditingTitle ? (
            <div className="flex items-center gap-1.5">
              <Input
                inputSize="sm"
                autoFocus
                value={titleDraft}
                aria-label="编辑任务标题"
                onChange={(event) => setTitleDraft(event.currentTarget.value)}
                onKeyDown={(event) => {
                  if (
                    event.key === "Enter" &&
                    !event.nativeEvent.isComposing
                  ) {
                    event.preventDefault();
                    void handleSaveTitle();
                  } else if (event.key === "Escape") {
                    event.preventDefault();
                    setTitleDraft(task.title);
                    setIsEditingTitle(false);
                  }
                }}
                onBlur={() => void handleSaveTitle()}
                className="flex-1 bg-surface-canvas"
              />
            </div>
          ) : (
            <div className="group/title flex min-w-0 items-center gap-1">
              <span
                onDoubleClick={() => setIsEditingTitle(true)}
                className={cn(
                  "min-w-0 break-words text-body font-medium text-foreground",
                  task.status === "done" && "text-muted-foreground line-through",
                )}
              >
                {task.title}
              </span>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    aria-label="编辑任务标题"
                    onClick={() => setIsEditingTitle(true)}
                    className="opacity-65 hover:opacity-100"
                  >
                    <PencilIcon />
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="top">
                  编辑标题（也可双击标题）
                </TooltipContent>
              </Tooltip>
            </div>
          )}
        </div>

        {/* 1-Click Status Transition Bar */}
        <div
          role="group"
          aria-label="切换任务状态"
          className="inline-flex shrink-0 flex-wrap items-center gap-0.5 rounded-xs border border-border-subtle bg-surface-panel p-0.5"
        >
          {STATUS_ACTIONS.map((item) => {
            const isCurrent = task.status === item.status;
            return (
              <button
                key={item.status}
                type="button"
                disabled={isBusy}
                aria-pressed={isCurrent}
                onClick={() => handleStatusClick(item.status)}
                className={cn(
                  "inline-flex h-5 cursor-pointer items-center rounded-xs px-1.5 text-micro font-medium transition-colors duration-150 outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:opacity-50",
                  isCurrent
                    ? item.status === "waiting"
                      ? "bg-status-warn-subtle text-status-warn"
                      : item.status === "doing"
                        ? "bg-primary-subtle text-primary-ink"
                        : item.status === "done"
                          ? "bg-status-ok-subtle text-status-ok"
                          : "bg-surface-active text-foreground"
                    : "text-ink-muted hover:bg-surface-hover hover:text-foreground",
                )}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Inline Prompt when transitioning to `waiting` */}
      {isPromptingWaiting && (
        <form
          onSubmit={(event) => void handleConfirmWaiting(event)}
          className="flex flex-wrap items-center gap-1.5 rounded-sm border border-status-warn-border bg-status-warn-subtle/60 p-2"
        >
          <ClockIcon
            aria-hidden="true"
            className="size-3.5 shrink-0 text-status-warn"
          />
          <Input
            inputSize="sm"
            autoFocus
            value={waitingNoteDraft}
            onChange={(event) => setWaitingNoteDraft(event.currentTarget.value)}
            placeholder="等谁反馈 / 卡在哪个外部环节（可留空直接回车）..."
            aria-label="等待反馈说明"
            className="min-w-44 flex-1 bg-surface-canvas"
          />
          <Button type="submit" size="xs" disabled={isBusy}>
            确认转等反馈
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={() => setIsPromptingWaiting(false)}
          >
            取消
          </Button>
        </form>
      )}

      {/* Existing Waiting Note display/edit when task is currently `waiting` */}
      {task.status === "waiting" && !isPromptingWaiting && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-sm border border-status-warn-border bg-status-warn-subtle/45 px-2.5 py-1.5">
          {isEditingWaitingNote ? (
            <form
              onSubmit={(event) => void handleSaveWaitingNote(event)}
              className="flex w-full items-center gap-1.5"
            >
              <Input
                inputSize="sm"
                autoFocus
                value={waitingNoteDraft}
                onChange={(event) =>
                  setWaitingNoteDraft(event.currentTarget.value)
                }
                placeholder="补充等谁反馈说明..."
                aria-label="修改等待反馈说明"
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
                  setWaitingNoteDraft(task.waiting_note);
                  setIsEditingWaitingNote(false);
                }}
              >
                取消
              </Button>
            </form>
          ) : (
            <>
              <div className="flex min-w-0 items-center gap-1.5 text-caption text-status-warn">
                <ClockIcon aria-hidden="true" className="size-3.5 shrink-0" />
                <span className="truncate">
                  {task.waiting_note || "未填写等待对象（点击右侧补充）"}
                </span>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                onClick={() => setIsEditingWaitingNote(true)}
              >
                修改说明
              </Button>
            </>
          )}
        </div>
      )}

      {/* 1-Level Subtasks Checklist */}
      {task.subtasks.length > 0 && (
        <div className="flex flex-col gap-1 border-t border-border-subtle pt-2">
          {task.subtasks.map((subtask) => (
            <div
              key={subtask.id}
              className="group/subtask flex items-center justify-between gap-2 rounded-xs px-1 py-0.5 hover:bg-surface-panel/70"
            >
              <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-caption">
                <Checkbox
                  checked={subtask.done}
                  disabled={isBusy}
                  onCheckedChange={(checked) =>
                    handleToggleSubtask(subtask.id, checked === true)
                  }
                />
                <span
                  className={cn(
                    "min-w-0 break-words text-ink-secondary",
                    subtask.done && "text-muted-foreground line-through",
                  )}
                >
                  {subtask.text}
                </span>
              </label>

              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    disabled={isBusy}
                    aria-label={`删除子步骤 ${subtask.text}`}
                    onClick={() => handleRemoveSubtask(subtask.id)}
                    className="text-ink-muted hover:text-status-danger"
                  >
                    <XIcon />
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="left">删除该子步骤</TooltipContent>
              </Tooltip>
            </div>
          ))}
        </div>
      )}

      {/* Subtle Non-Intrusive Completion Action when ALL Subtasks are Checked */}
      {allSubtasksDone && task.status === "doing" && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-sm border border-status-ok-border bg-status-ok-subtle px-2.5 py-1.5">
          <div className="flex items-center gap-1.5 text-caption text-status-ok">
            <CheckCircle2Icon aria-hidden="true" className="size-3.5 shrink-0" />
            <span>
              子步骤已全部勾选（
              <span className="font-mono tabular-nums">
                {subtaskCounts.done}/{subtaskCounts.total}
              </span>
              ）
            </span>
          </div>
          <Button
            type="button"
            variant="secondary"
            size="xs"
            disabled={isBusy}
            onClick={() => void runPatch({ status: "done" })}
            className="border-status-ok-border text-status-ok hover:bg-status-ok/20"
          >
            标记任务完成
          </Button>
        </div>
      )}

      {/* Inline Add Subtask Row */}
      {task.status !== "done" && (
        <div className="flex items-center justify-between gap-2 pt-0.5">
          {isAddingSubtask ? (
            <form
              onSubmit={(event) => void handleAddSubtask(event)}
              className="flex w-full items-center gap-1.5"
            >
              <Input
                inputSize="sm"
                autoFocus
                value={subtaskDraft}
                onChange={(event) => setSubtaskDraft(event.currentTarget.value)}
                onKeyDown={(event) => {
                  if (event.key === "Escape") {
                    event.preventDefault();
                    setSubtaskDraft("");
                    setIsAddingSubtask(false);
                  }
                }}
                placeholder="输入子步骤内容，按 Enter 添加..."
                aria-label="新增子步骤内容"
                className="flex-1 bg-surface-canvas"
              />
              <Button
                type="submit"
                size="xs"
                variant="secondary"
                disabled={isBusy || !subtaskDraft.trim()}
              >
                添加
              </Button>
              <Button
                type="button"
                size="xs"
                variant="ghost"
                onClick={() => {
                  setSubtaskDraft("");
                  setIsAddingSubtask(false);
                }}
              >
                收起
              </Button>
            </form>
          ) : (
            <button
              type="button"
              onClick={() => setIsAddingSubtask(true)}
              className="inline-flex cursor-pointer items-center gap-1 rounded-xs px-1 py-0.5 text-micro text-ink-muted transition-colors duration-150 outline-none hover:bg-surface-panel hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring"
            >
              <PlusIcon aria-hidden="true" className="size-3" />
              <span>添加子步骤</span>
            </button>
          )}

          <Badge variant="outline" className="ml-auto text-ink-muted">
            {taskStatusLabel(task.status)}
          </Badge>
        </div>
      )}
    </div>
  );
}
