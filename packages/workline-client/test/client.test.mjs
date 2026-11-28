import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  WorklineApiError,
  WorklineClient,
  createMilestoneId,
  createSubtaskId,
  createWorklineClient,
  formatLocalDateIso,
  normalizeBaseUrl,
} from "../dist/index.js";

function createMockFetch(handler) {
  const calls = [];
  const fetchMock = async (input, init) => {
    calls.push({ url: String(input), init });
    return handler(String(input), init);
  };
  return { fetchMock, calls };
}

function jsonResponse(payload, status = 200, statusText = "OK") {
  return new Response(JSON.stringify(payload), {
    status,
    statusText,
    headers: { "Content-Type": "application/json" },
  });
}

describe("normalizeBaseUrl", () => {
  it("strips trailing slashes and trims whitespace", () => {
    assert.equal(normalizeBaseUrl(""), "");
    assert.equal(normalizeBaseUrl("   "), "");
    assert.equal(normalizeBaseUrl("/"), "");
    assert.equal(normalizeBaseUrl("///"), "");
    assert.equal(
      normalizeBaseUrl("http://127.0.0.1:43110/"),
      "http://127.0.0.1:43110",
    );
    assert.equal(
      normalizeBaseUrl("  https://workline.local/app///  "),
      "https://workline.local/app",
    );
  });
});

describe("helpers", () => {
  it("generates unique prefixed subtask and milestone IDs", () => {
    const subtasks = new Set(Array.from({ length: 50 }, () => createSubtaskId()));
    const milestones = new Set(
      Array.from({ length: 50 }, () => createMilestoneId()),
    );
    assert.equal(subtasks.size, 50);
    assert.equal(milestones.size, 50);
    for (const id of subtasks) {
      assert.match(id, /^st_[a-z0-9]+$/i);
    }
    for (const id of milestones) {
      assert.match(id, /^ms_[a-z0-9]+$/i);
    }
  });

  it("formats local calendar dates as YYYY-MM-DD", () => {
    assert.equal(formatLocalDateIso(new Date(2026, 0, 5, 23, 59, 59)), "2026-01-05");
    assert.equal(formatLocalDateIso(new Date(2026, 10, 28, 0, 0, 1)), "2026-11-28");
    assert.match(formatLocalDateIso(), /^\d{4}-\d{2}-\d{2}$/);
  });
});

describe("WorklineClient", () => {
  it("calls GET /healthz without Authorization header", async () => {
    const { fetchMock, calls } = createMockFetch(() =>
      jsonResponse({ ok: true, service: "workline", version: "0.1.0" }),
    );
    const client = createWorklineClient({
      baseUrl: "http://127.0.0.1:43110/",
      token: "secret-token",
      fetch: fetchMock,
    });

    assert.ok(client instanceof WorklineClient);
    const health = await client.healthz();
    assert.deepEqual(health, { ok: true, service: "workline", version: "0.1.0" });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, "http://127.0.0.1:43110/healthz");
    assert.equal(calls[0].init.method, "GET");
    assert.equal(calls[0].init.headers.Authorization, undefined);
    assert.equal(calls[0].init.headers["Content-Type"], undefined);
  });

  it("supports same-origin relative URLs and updateConfig", async () => {
    const { fetchMock, calls } = createMockFetch(() => jsonResponse([]));
    const client = createWorklineClient({
      baseUrl: "",
      token: "  ",
      fetch: fetchMock,
    });

    await client.listThreads();
    assert.equal(calls[0].url, "/api/v1/threads");
    assert.equal(calls[0].init.headers.Authorization, undefined);

    client.updateConfig({ baseUrl: "http://192.168.1.10:8080//", token: " tok-123 " });
    assert.equal(client.baseUrl, "http://192.168.1.10:8080");
    assert.equal(client.token, " tok-123 ");

    await client.listThreads("active");
    assert.equal(calls[1].url, "http://192.168.1.10:8080/api/v1/threads?mode=active");
    assert.equal(calls[1].init.headers.Authorization, "Bearer tok-123");

    client.updateConfig({ token: "" });
    await client.listThreads();
    assert.equal(calls[2].url, "http://192.168.1.10:8080/api/v1/threads");
    assert.equal(calls[2].init.headers.Authorization, undefined);
  });

  it("routes all overview, thread, task, and note endpoints accurately", async () => {
    const { fetchMock, calls } = createMockFetch(() => jsonResponse({ ok: true }));
    const client = createWorklineClient({
      baseUrl: "http://localhost:9000",
      token: "abc",
      fetch: fetchMock,
    });

    await client.getOverview({ today: "2026-11-28", scope: "work" });
    await client.createThread({ name: "Release v1", scope: "work" });
    await client.getThreadDetail("th/1", {
      include_archived_notes: true,
      completed_limit: 10,
    });
    await client.updateThread("th-1", { mode: "paused", clear_next_review_date: true });
    await client.resumeThread("th-1");
    await client.deferThreadReview("th-1", {
      preset: "two_weeks",
      today: "2026-11-28",
    });
    await client.listTasks({ thread_id: "th-1", status: "waiting", include_done: false });
    await client.createTask({ thread_id: "th-1", title: "Ship client" });
    await client.updateTask("tk-1", { status: "done" });
    await client.listNotes({ unassigned: true, include_archived: false, limit: 20 });
    await client.createNote({ content: "Remember LAN test", thread_id: null });
    await client.updateNote("nt-1", { is_pinned: true, clear_thread_id: true });
    await client.convertNoteToTask("nt-1", {
      thread_id: "th-1",
      waiting_note: "Pending review",
      archive_note: true,
    });
    await client.appendNoteToThreadDoc("nt-1", {
      thread_id: "th-1",
      heading: "Notes",
      archive_note: true,
    });

    const summary = calls.map((c) => ({
      method: c.init.method,
      url: c.url,
      auth: c.init.headers.Authorization,
      contentType: c.init.headers["Content-Type"],
      body: c.init.body ? JSON.parse(c.init.body) : undefined,
    }));

    assert.deepEqual(summary, [
      {
        method: "GET",
        url: "http://localhost:9000/api/v1/overview?today=2026-11-28&scope=work",
        auth: "Bearer abc",
        contentType: undefined,
        body: undefined,
      },
      {
        method: "POST",
        url: "http://localhost:9000/api/v1/threads",
        auth: "Bearer abc",
        contentType: "application/json",
        body: { name: "Release v1", scope: "work" },
      },
      {
        method: "GET",
        url: "http://localhost:9000/api/v1/threads/th%2F1?include_archived_notes=true&completed_limit=10",
        auth: "Bearer abc",
        contentType: undefined,
        body: undefined,
      },
      {
        method: "PATCH",
        url: "http://localhost:9000/api/v1/threads/th-1",
        auth: "Bearer abc",
        contentType: "application/json",
        body: { mode: "paused", clear_next_review_date: true },
      },
      {
        method: "POST",
        url: "http://localhost:9000/api/v1/threads/th-1/resume",
        auth: "Bearer abc",
        contentType: undefined,
        body: undefined,
      },
      {
        method: "POST",
        url: "http://localhost:9000/api/v1/threads/th-1/defer",
        auth: "Bearer abc",
        contentType: "application/json",
        body: { preset: "two_weeks", today: "2026-11-28" },
      },
      {
        method: "GET",
        url: "http://localhost:9000/api/v1/tasks?thread_id=th-1&status=waiting&include_done=false",
        auth: "Bearer abc",
        contentType: undefined,
        body: undefined,
      },
      {
        method: "POST",
        url: "http://localhost:9000/api/v1/tasks",
        auth: "Bearer abc",
        contentType: "application/json",
        body: { thread_id: "th-1", title: "Ship client" },
      },
      {
        method: "PATCH",
        url: "http://localhost:9000/api/v1/tasks/tk-1",
        auth: "Bearer abc",
        contentType: "application/json",
        body: { status: "done" },
      },
      {
        method: "GET",
        url: "http://localhost:9000/api/v1/notes?unassigned=true&include_archived=false&limit=20",
        auth: "Bearer abc",
        contentType: undefined,
        body: undefined,
      },
      {
        method: "POST",
        url: "http://localhost:9000/api/v1/notes",
        auth: "Bearer abc",
        contentType: "application/json",
        body: { content: "Remember LAN test", thread_id: null },
      },
      {
        method: "PATCH",
        url: "http://localhost:9000/api/v1/notes/nt-1",
        auth: "Bearer abc",
        contentType: "application/json",
        body: { is_pinned: true, clear_thread_id: true },
      },
      {
        method: "POST",
        url: "http://localhost:9000/api/v1/notes/nt-1/convert-to-task",
        auth: "Bearer abc",
        contentType: "application/json",
        body: { thread_id: "th-1", waiting_note: "Pending review", archive_note: true },
      },
      {
        method: "POST",
        url: "http://localhost:9000/api/v1/notes/nt-1/append-to-thread-doc",
        auth: "Bearer abc",
        contentType: "application/json",
        body: { thread_id: "th-1", heading: "Notes", archive_note: true },
      },
    ]);
  });

  it("parses JSON { error } responses into WorklineApiError with isUnauthorized", async () => {
    const { fetchMock } = createMockFetch(() =>
      jsonResponse({ error: "Invalid bearer token" }, 401, "Unauthorized"),
    );
    const client = createWorklineClient({
      baseUrl: "http://localhost:9000",
      token: "wrong",
      fetch: fetchMock,
    });

    await assert.rejects(
      () => client.getOverview(),
      (err) => {
        assert.ok(err instanceof Error);
        assert.ok(err instanceof WorklineApiError);
        assert.equal(err.name, "WorklineApiError");
        assert.equal(err.status, 401);
        assert.equal(err.isUnauthorized, true);
        assert.equal(err.message, "Invalid bearer token");
        assert.deepEqual(err.body, { error: "Invalid bearer token" });
        return true;
      },
    );
  });

  it("handles non-JSON error responses and empty error bodies cleanly", async () => {
    const plainClient = createWorklineClient({
      baseUrl: "http://localhost:9000",
      token: "ok",
      fetch: async () =>
        new Response("Bad Gateway", { status: 502, statusText: "Bad Gateway" }),
    });

    await assert.rejects(
      () => plainClient.listThreads(),
      (err) => {
        assert.ok(err instanceof WorklineApiError);
        assert.equal(err.status, 502);
        assert.equal(err.isUnauthorized, false);
        assert.equal(err.message, "Bad Gateway");
        assert.equal(err.body, "Bad Gateway");
        return true;
      },
    );

    const emptyClient = createWorklineClient({
      baseUrl: "http://localhost:9000",
      token: "ok",
      fetch: async () =>
        new Response("", { status: 500, statusText: "Internal Server Error" }),
    });

    await assert.rejects(
      () => emptyClient.listThreads(),
      (err) => {
        assert.ok(err instanceof WorklineApiError);
        assert.equal(err.status, 500);
        assert.equal(err.message, "HTTP 500 Internal Server Error");
        assert.equal(err.body, undefined);
        return true;
      },
    );
  });

  it("throws WorklineApiError if a 200 response contains invalid JSON", async () => {
    const client = createWorklineClient({
      baseUrl: "http://localhost:9000",
      token: "ok",
      fetch: async () =>
        new Response("<html>not json</html>", { status: 200, statusText: "OK" }),
    });

    await assert.rejects(
      () => client.healthz(),
      (err) => {
        assert.ok(err instanceof WorklineApiError);
        assert.equal(err.status, 200);
        assert.equal(err.message, "Invalid JSON response from Workline API");
        assert.equal(err.body, "<html>not json</html>");
        return true;
      },
    );
  });
});
