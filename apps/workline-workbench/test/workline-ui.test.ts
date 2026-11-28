import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Task, Thread } from "@keeldesk/workline-client";
import {
  parseSafeMarkdownBlocks,
  sanitizeMarkdownUrl,
  tokenizeInlineMarkdown,
} from "../src/lib/markdown.ts";
import {
  WORKLINE_STORAGE_KEYS,
  createBrowserHostAdapter,
  type BrowserStorageLike,
} from "../src/lib/runtime-bridge.ts";
import {
  areAllSubtasksCompleted,
  deriveTaskTitleFromNote,
  filterActionableThreadTasks,
  filterCompletedTasksByDateRange,
  formatWeeklyReportMarkdown,
  getMilestoneSummary,
  isThreadReviewDue,
  resolveCompletedRangePreset,
  sortThreadsForAssignment,
} from "../src/lib/workline-helpers.ts";

function makeMemoryStorage(): BrowserStorageLike & {
  store: Map<string, string>;
} {
  const store = new Map<string, string>();
  return {
    store,
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      store.set(key, value);
    },
  };
}

function makeThread(overrides: Partial<Thread> = {}): Thread {
  return {
    id: overrides.id ?? "thr_1",
    name: overrides.name ?? "默认工作线",
    scope: overrides.scope ?? "work",
    mode: overrides.mode ?? "active",
    pinned_doc: overrides.pinned_doc ?? "",
    milestones: overrides.milestones ?? [],
    pause_note: overrides.pause_note ?? "",
    next_review_date:
      overrides.next_review_date !== undefined
        ? overrides.next_review_date
        : null,
    sort_order: overrides.sort_order ?? 0,
    updated_at: overrides.updated_at ?? "2026-11-28T08:00:00.000Z",
  };
}

function makeTask(overrides: Partial<Task> = {}): Task {
  return {
    id: overrides.id ?? "tsk_1",
    thread_id: overrides.thread_id ?? "thr_1",
    title: overrides.title ?? "示例任务",
    status: overrides.status ?? "doing",
    waiting_note: overrides.waiting_note ?? "",
    waiting_since: overrides.waiting_since ?? null,
    subtasks: overrides.subtasks ?? [],
    sort_order: overrides.sort_order ?? 0,
    created_at: overrides.created_at ?? "2026-11-27T08:00:00.000Z",
    completed_at:
      overrides.completed_at !== undefined ? overrides.completed_at : null,
  };
}

describe("runtime-bridge createBrowserHostAdapter", () => {
  it("normalizes base_url and trims token across save and load", async () => {
    const storage = makeMemoryStorage();
    const adapter = createBrowserHostAdapter(storage);

    assert.equal(adapter.isDesktopTauri, false);

    const saved = await adapter.saveConnection({
      base_url: " https://line.zengliangyi.online/api/v1/ ",
      token: "  wk_secret_token_01  ",
    });

    assert.deepEqual(saved, {
      base_url: "https://line.zengliangyi.online",
      token: "wk_secret_token_01",
    });
    assert.equal(
      storage.getItem(WORKLINE_STORAGE_KEYS.baseUrl),
      "https://line.zengliangyi.online",
    );
    assert.equal(
      storage.getItem(WORKLINE_STORAGE_KEYS.token),
      "wk_secret_token_01",
    );

    const loaded = await adapter.loadConnection();
    assert.deepEqual(loaded, saved);
  });

  it("falls back to in-memory config when storage throws", async () => {
    const throwingStorage: BrowserStorageLike = {
      getItem() {
        throw new Error("SecurityError");
      },
      setItem() {
        throw new Error("QuotaExceededError");
      },
    };
    const adapter = createBrowserHostAdapter(throwingStorage);

    await adapter.saveConnection({
      base_url: "http://127.0.0.1:43110/",
      token: "local-token",
    });
    const loaded = await adapter.loadConnection();
    assert.deepEqual(loaded, {
      base_url: "http://127.0.0.1:43110",
      token: "local-token",
    });
  });
});

describe("safe markdown parser and URL sanitizer", () => {
  it("permits only http, https, and mailto protocols", () => {
    assert.equal(
      sanitizeMarkdownUrl("https://keeldesk.dev/docs"),
      "https://keeldesk.dev/docs",
    );
    assert.equal(
      sanitizeMarkdownUrl("http://127.0.0.1:19528/mcp"),
      "http://127.0.0.1:19528/mcp",
    );
    assert.equal(
      sanitizeMarkdownUrl("mailto:ops@example.com"),
      "mailto:ops@example.com",
    );
    assert.equal(sanitizeMarkdownUrl("javascript:alert(1)"), null);
    assert.equal(
      sanitizeMarkdownUrl("data:text/html,<script>alert(1)</script>"),
      null,
    );
    assert.equal(sanitizeMarkdownUrl("/relative/path"), null);
  });

  it("downgrades unsafe links to plain text while preserving safe links and inline code", () => {
    const tokens = tokenizeInlineMarkdown(
      "查看 [仓库](https://example.com/repo) 与 `pnpm build`，忽略 [恶意](javascript:alert(1))",
    );
    const linkTokens = tokens.filter((item) => item.type === "link");
    assert.equal(linkTokens.length, 1);
    assert.equal(linkTokens[0].href, "https://example.com/repo");

    const codeTokens = tokens.filter((item) => item.type === "code");
    assert.equal(codeTokens.length, 1);
    assert.equal(codeTokens[0].code, "pnpm build");

    const serializedText = tokens
      .filter((item) => item.type === "text")
      .map((item) => item.text)
      .join("");
    assert.ok(serializedText.includes("[恶意](javascript:alert(1))"));
  });

  it("parses headings, task lists, blockquotes, and fenced code blocks cleanly", () => {
    const md = [
      "# 核心架构",
      "> 仅面向 Windows 11 22000+",
      "- [x] 完成客户端类型",
      "- [ ] 接入工作台",
      "```bash",
      "pnpm build",
      "```",
    ].join("\n");

    const blocks = parseSafeMarkdownBlocks(md);
    assert.equal(blocks.length, 4);
    assert.deepEqual(blocks[0], {
      type: "heading",
      level: 1,
      text: "核心架构",
    });
    assert.deepEqual(blocks[1], {
      type: "blockquote",
      lines: ["仅面向 Windows 11 22000+"],
    });
    assert.deepEqual(blocks[2], {
      type: "unordered_list",
      items: [
        { text: "完成客户端类型", checked: true },
        { text: "接入工作台", checked: false },
      ],
    });
    assert.deepEqual(blocks[3], {
      type: "code_block",
      language: "bash",
      code: "pnpm build",
    });
  });
});

describe("workline-helpers domain invariants", () => {
  it("filters Today Action Zone strictly to active and maintain threads", () => {
    const activeWork = makeThread({
      id: "t_active",
      mode: "active",
      scope: "work",
    });
    const maintainLife = makeThread({
      id: "t_maintain",
      mode: "maintain",
      scope: "life",
    });
    const pausedWork = makeThread({
      id: "t_paused",
      mode: "paused",
      scope: "work",
    });
    const archivedWork = makeThread({
      id: "t_archived",
      mode: "archived",
      scope: "work",
    });

    const threadMap = new Map<string, Thread>([
      [activeWork.id, activeWork],
      [maintainLife.id, maintainLife],
      [pausedWork.id, pausedWork],
      [archivedWork.id, archivedWork],
    ]);

    const tasks = [
      makeTask({ id: "k1", thread_id: "t_active" }),
      makeTask({ id: "k2", thread_id: "t_maintain" }),
      makeTask({ id: "k3", thread_id: "t_paused" }),
      makeTask({ id: "k4", thread_id: "t_archived" }),
    ];

    assert.deepEqual(
      filterActionableThreadTasks(tasks, threadMap, "all").map((t) => t.id),
      ["k1", "k2"],
    );
    assert.deepEqual(
      filterActionableThreadTasks(tasks, threadMap, "work").map((t) => t.id),
      ["k1"],
    );
    assert.deepEqual(
      filterActionableThreadTasks(tasks, threadMap, "life").map((t) => t.id),
      ["k2"],
    );
  });

  it("computes weekly date ranges and formats Markdown weekly reports", () => {
    // 2026-11-28 is a Saturday -> Monday 2026-11-23 .. Sunday 2026-11-29
    const thisWeek = resolveCompletedRangePreset("this_week", "2026-11-28");
    assert.deepEqual(thisWeek, {
      completedFrom: "2026-11-23",
      completedTo: "2026-11-29",
    });

    const completedTasks: Task[] = [
      makeTask({
        id: "c1",
        title: "上线鉴权中间件",
        status: "done",
        completed_at: "2026-11-25T10:30:00.000Z",
        subtasks: [
          { id: "s1", text: "单测", done: true },
          { id: "s2", text: "灰度", done: true },
        ],
      }),
      makeTask({
        id: "c2",
        title: "十月旧任务",
        status: "done",
        completed_at: "2026-10-12T09:00:00.000Z",
      }),
    ];

    const filtered = filterCompletedTasksByDateRange(completedTasks, thisWeek);
    assert.equal(filtered.length, 1);
    assert.equal(filtered[0].id, "c1");

    const report = formatWeeklyReportMarkdown(
      "网关重构专项",
      filtered,
      thisWeek,
    );
    assert.equal(
      report,
      [
        "### 网关重构专项（2026-11-23 ~ 2026-11-29）",
        "- [x] 上线鉴权中间件 (2026-11-25 · 子步骤 2/2)",
      ].join("\n"),
    );
  });

  it("checks subtasks completion, milestone summary, due paused threads, and note title extraction", () => {
    assert.equal(areAllSubtasksCompleted([]), false);
    assert.equal(
      areAllSubtasksCompleted([
        { id: "1", text: "A", done: true },
        { id: "2", text: "B", done: false },
      ]),
      false,
    );
    assert.equal(
      areAllSubtasksCompleted([
        { id: "1", text: "A", done: true },
        { id: "2", text: "B", done: true },
      ]),
      true,
    );

    const summary = getMilestoneSummary([
      { id: "m1", title: "阶段一", done: true, is_current: false },
      { id: "m2", title: "阶段二", done: false, is_current: true },
    ]);
    assert.equal(summary.done, 1);
    assert.equal(summary.total, 2);
    assert.equal(summary.current?.id, "m2");

    assert.equal(
      isThreadReviewDue(
        { mode: "paused", next_review_date: "2026-11-28" },
        "2026-11-28",
      ),
      true,
    );
    assert.equal(
      isThreadReviewDue(
        { mode: "paused", next_review_date: "2026-12-05" },
        "2026-11-28",
      ),
      false,
    );
    assert.equal(
      isThreadReviewDue(
        { mode: "active", next_review_date: "2026-11-01" },
        "2026-11-28",
      ),
      false,
    );

    assert.equal(
      deriveTaskTitleFromNote("\n- [ ] 跟进合同盖章进度\n补充法务联系人"),
      "跟进合同盖章进度",
    );

    const sorted = sortThreadsForAssignment([
      makeThread({ id: "archived", mode: "archived" }),
      makeThread({ id: "paused", mode: "paused" }),
      makeThread({ id: "maintain", mode: "maintain" }),
      makeThread({ id: "active", mode: "active" }),
    ]);
    assert.deepEqual(
      sorted.map((item) => item.id),
      ["active", "maintain", "paused"],
    );
  });
});
