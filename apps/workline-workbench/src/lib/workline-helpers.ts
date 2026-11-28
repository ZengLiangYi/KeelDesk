import {
  formatLocalDateIso,
  type Milestone,
  type Subtask,
  type Task,
  type TaskStatus,
  type Thread,
  type ThreadMode,
  type ThreadScope,
} from "@keeldesk/workline-client";

export type ScopeFilter = "all" | ThreadScope;

export type ReviewRangePreset =
  | "this_week"
  | "last_7_days"
  | "last_30_days"
  | "all"
  | "custom";

export interface CompletedDateRange {
  completedFrom: string;
  completedTo: string;
}

export function threadScopeLabel(scope: ThreadScope): string {
  return scope === "work" ? "工作" : "生活";
}

export function threadModeLabel(mode: ThreadMode): string {
  switch (mode) {
    case "active":
      return "推进中";
    case "maintain":
      return "日常维护";
    case "paused":
      return "暂停";
    case "archived":
      return "已归档";
  }
}

export function threadModeSectionTitle(mode: ThreadMode): string {
  switch (mode) {
    case "active":
      return "推进中";
    case "maintain":
      return "日常维护";
    case "paused":
      return "暂停搁置";
    case "archived":
      return "已归档";
  }
}

export function taskStatusLabel(status: TaskStatus): string {
  switch (status) {
    case "todo":
      return "待办";
    case "doing":
      return "进行中";
    case "waiting":
      return "等反馈";
    case "done":
      return "已完成";
  }
}

export function parseIsoDateLocal(isoDate: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!match) {
    return null;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const dt = new Date(year, month - 1, day, 12, 0, 0);
  if (Number.isNaN(dt.getTime())) {
    return null;
  }
  return dt;
}

export function shiftIsoDateDays(baseIso: string, deltaDays: number): string {
  const base = parseIsoDateLocal(baseIso) ?? new Date();
  const next = new Date(base.getTime());
  next.setDate(next.getDate() + deltaDays);
  return formatLocalDateIso(next);
}

/**
 * Computes Monday..Sunday or rolling N-day `YYYY-MM-DD` date ranges for weekly review.
 */
export function resolveCompletedRangePreset(
  preset: Exclude<ReviewRangePreset, "custom">,
  todayIso: string = formatLocalDateIso(),
): CompletedDateRange {
  if (preset === "all") {
    return { completedFrom: "", completedTo: "" };
  }

  const anchor = parseIsoDateLocal(todayIso) ?? new Date();
  const normalizedToday = formatLocalDateIso(anchor);

  if (preset === "this_week") {
    // Monday = 1 .. Sunday = 7
    const dayOfWeek = anchor.getDay();
    const daysSinceMonday = dayOfWeek === 0 ? 6 : dayOfWeek - 1;
    const monday = new Date(anchor.getTime());
    monday.setDate(monday.getDate() - daysSinceMonday);
    const sunday = new Date(monday.getTime());
    sunday.setDate(monday.getDate() + 6);
    return {
      completedFrom: formatLocalDateIso(monday),
      completedTo: formatLocalDateIso(sunday),
    };
  }

  if (preset === "last_7_days") {
    return {
      completedFrom: shiftIsoDateDays(normalizedToday, -6),
      completedTo: normalizedToday,
    };
  }

  // last_30_days
  return {
    completedFrom: shiftIsoDateDays(normalizedToday, -29),
    completedTo: normalizedToday,
  };
}

export function extractIsoCalendarDate(
  isoOrTimestamp: string | null | undefined,
): string {
  if (!isoOrTimestamp) {
    return "";
  }
  const directMatch = /^(\d{4}-\d{2}-\d{2})/.exec(isoOrTimestamp.trim());
  if (directMatch) {
    return directMatch[1];
  }
  const parsed = new Date(isoOrTimestamp);
  if (Number.isNaN(parsed.getTime())) {
    return "";
  }
  return formatLocalDateIso(parsed);
}

export function filterCompletedTasksByDateRange(
  tasks: Task[],
  range: CompletedDateRange,
): Task[] {
  const from = range.completedFrom.trim();
  const to = range.completedTo.trim();
  if (!from && !to) {
    return tasks;
  }

  return tasks.filter((task) => {
    const completedDate = extractIsoCalendarDate(task.completed_at);
    if (!completedDate) {
      return false;
    }
    if (from && completedDate < from) {
      return false;
    }
    if (to && completedDate > to) {
      return false;
    }
    return true;
  });
}

export function formatWeeklyReportMarkdown(
  threadName: string,
  tasks: Task[],
  range: CompletedDateRange,
): string {
  const rangeSuffix =
    range.completedFrom && range.completedTo
      ? `（${range.completedFrom} ~ ${range.completedTo}）`
      : range.completedFrom
        ? `（自 ${range.completedFrom} 起）`
        : range.completedTo
          ? `（截至 ${range.completedTo}）`
          : "";

  const header = `### ${threadName}${rangeSuffix}`;
  if (tasks.length === 0) {
    return `${header}\n- 暂无已完成任务`;
  }

  const lines = tasks.map((task) => {
    const completedDate = extractIsoCalendarDate(task.completed_at);
    const subtaskCount = task.subtasks.length;
    const subtaskDone = task.subtasks.filter((item) => item.done).length;
    const metaParts: string[] = [];
    if (completedDate) {
      metaParts.push(completedDate);
    }
    if (subtaskCount > 0) {
      metaParts.push(`子步骤 ${subtaskDone}/${subtaskCount}`);
    }
    const suffix = metaParts.length > 0 ? ` (${metaParts.join(" · ")})` : "";
    return `- [x] ${task.title}${suffix}`;
  });

  return `${header}\n${lines.join("\n")}`;
}

export function deriveTaskTitleFromNote(content: string): string {
  const lines = content
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0);

  if (lines.length === 0) {
    return "";
  }

  const first = lines[0]
    .replace(/^#{1,6}\s+/, "")
    .replace(/^[-*+]\s+\[[ xX]\]\s+/, "")
    .replace(/^[-*+]\s+/, "")
    .replace(/^\d+\.\s+/, "")
    .trim();

  if (first.length <= 120) {
    return first;
  }
  return `${first.slice(0, 117)}...`;
}

export function areAllSubtasksCompleted(subtasks: Subtask[]): boolean {
  return subtasks.length > 0 && subtasks.every((item) => item.done);
}

export function getSubtaskCounts(subtasks: Subtask[]): {
  done: number;
  total: number;
} {
  const total = subtasks.length;
  let done = 0;
  for (const item of subtasks) {
    if (item.done) {
      done += 1;
    }
  }
  return { done, total };
}

export function getMilestoneSummary(milestones: Milestone[]): {
  done: number;
  total: number;
  current: Milestone | null;
} {
  let done = 0;
  let current: Milestone | null = null;
  for (const milestone of milestones) {
    if (milestone.done) {
      done += 1;
    }
    if (milestone.is_current && !current) {
      current = milestone;
    }
  }
  return {
    done,
    total: milestones.length,
    current,
  };
}

export function isThreadReviewDue(
  thread: Pick<Thread, "mode" | "next_review_date">,
  todayIso: string,
): boolean {
  if (thread.mode !== "paused" || !thread.next_review_date) {
    return false;
  }
  return todayIso >= thread.next_review_date;
}

/**
 * Client-side guard ensuring `doing_tasks` and `todo_tasks` in Today Action Zone
 * strictly belong to non-paused, non-archived (`active` / `maintain`) threads.
 */
export function filterActionableThreadTasks(
  tasks: Task[],
  threadMap: ReadonlyMap<string, Thread>,
  scopeFilter: ScopeFilter = "all",
): Task[] {
  return tasks.filter((task) => {
    const thread = threadMap.get(task.thread_id);
    if (!thread) {
      return false;
    }
    if (thread.mode !== "active" && thread.mode !== "maintain") {
      return false;
    }
    if (scopeFilter !== "all" && thread.scope !== scopeFilter) {
      return false;
    }
    return true;
  });
}

/**
 * Sorts threads with `active` and `maintain` first for task/note assignment selectors.
 */
export function sortThreadsForAssignment(threads: Thread[]): Thread[] {
  const modeRank: Record<ThreadMode, number> = {
    active: 0,
    maintain: 1,
    paused: 2,
    archived: 3,
  };
  return [...threads]
    .filter((thread) => thread.mode !== "archived")
    .sort((a, b) => {
      const rankDiff = modeRank[a.mode] - modeRank[b.mode];
      if (rankDiff !== 0) {
        return rankDiff;
      }
      if (a.sort_order !== b.sort_order) {
        return a.sort_order - b.sort_order;
      }
      return a.name.localeCompare(b.name, "zh-CN");
    });
}
