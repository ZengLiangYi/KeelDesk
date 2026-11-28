import type {
  AppendNoteToThreadDocRequest,
  AppendNoteToThreadDocResponse,
  ConvertNoteToTaskRequest,
  ConvertNoteToTaskResponse,
  CreateNoteRequest,
  CreateTaskRequest,
  CreateThreadRequest,
  DeferThreadReviewRequest,
  HealthResponse,
  ListNotesQuery,
  ListTasksQuery,
  Note,
  OverviewQuery,
  Task,
  Thread,
  ThreadDetailQuery,
  ThreadDetailResponse,
  ThreadMode,
  TodayOverviewResponse,
  UpdateNoteRequest,
  UpdateTaskRequest,
  UpdateThreadRequest,
} from "./types.js";

export class WorklineApiError extends Error {
  readonly status: number;
  readonly body?: unknown;

  constructor(message: string, status: number, body?: unknown) {
    super(message);
    this.name = "WorklineApiError";
    this.status = status;
    this.body = body;
    Object.setPrototypeOf(this, new.target.prototype);
  }

  get isUnauthorized(): boolean {
    return this.status === 401;
  }
}

export interface WorklineClientConfig {
  baseUrl: string;
  token: string;
  fetch?: typeof globalThis.fetch;
}

/**
 * Normalizes a base URL by trimming whitespace and stripping trailing slashes.
 * Empty strings (and root `"/"`) normalize to `""` for same-origin static hosting.
 */
export function normalizeBaseUrl(baseUrl: string): string {
  const trimmed = baseUrl.trim();
  if (trimmed.length === 0) {
    return "";
  }
  return trimmed.replace(/\/+$/, "");
}

type QueryParamValue = string | number | boolean | null | undefined;
type QueryParams = Record<string, QueryParamValue>;

function buildQueryString(params?: QueryParams): string {
  if (!params) {
    return "";
  }
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null) {
      search.set(key, String(value));
    }
  }
  const encoded = search.toString();
  return encoded.length > 0 ? `?${encoded}` : "";
}

function extractErrorMessage(
  status: number,
  statusText: string,
  parsedBody: unknown,
  rawText: string,
): string {
  if (parsedBody && typeof parsedBody === "object") {
    const record = parsedBody as Record<string, unknown>;
    if (typeof record.error === "string" && record.error.trim().length > 0) {
      return record.error.trim();
    }
    if (typeof record.message === "string" && record.message.trim().length > 0) {
      return record.message.trim();
    }
  }
  if (typeof parsedBody === "string" && parsedBody.trim().length > 0) {
    return parsedBody.trim();
  }
  if (rawText.trim().length > 0) {
    return rawText.trim();
  }
  return statusText ? `HTTP ${status} ${statusText}` : `HTTP ${status}`;
}

interface RequestOptions {
  method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
  path: string;
  query?: QueryParams;
  body?: unknown;
  auth?: boolean;
}

export class WorklineClient {
  private _baseUrl: string;
  private _token: string;
  private readonly customFetch?: typeof globalThis.fetch;

  constructor(config: WorklineClientConfig) {
    this._baseUrl = normalizeBaseUrl(config.baseUrl);
    this._token = config.token;
    this.customFetch = config.fetch;
  }

  get baseUrl(): string {
    return this._baseUrl;
  }

  get token(): string {
    return this._token;
  }

  updateConfig(
    partial: Partial<Pick<WorklineClientConfig, "baseUrl" | "token">>,
  ): void {
    if (partial.baseUrl !== undefined) {
      this._baseUrl = normalizeBaseUrl(partial.baseUrl);
    }
    if (partial.token !== undefined) {
      this._token = partial.token;
    }
  }

  private callFetch(
    input: RequestInfo | URL,
    init?: RequestInit,
  ): Promise<Response> {
    if (this.customFetch) {
      return this.customFetch(input, init);
    }
    return globalThis.fetch(input, init);
  }

  private async request<T>(options: RequestOptions): Promise<T> {
    const { method, path, query, body, auth = true } = options;
    const url = `${this._baseUrl}${path}${buildQueryString(query)}`;

    const headers: Record<string, string> = {
      Accept: "application/json",
    };

    if (auth) {
      const trimmedToken = this._token.trim();
      if (trimmedToken.length > 0) {
        headers.Authorization = `Bearer ${trimmedToken}`;
      }
    }

    let serializedBody: string | undefined;
    if (body !== undefined) {
      headers["Content-Type"] = "application/json";
      serializedBody = JSON.stringify(body);
    }

    const response = await this.callFetch(url, {
      method,
      headers,
      body: serializedBody,
    });

    const rawText = await response.text();
    let parsedBody: unknown = undefined;
    let jsonParseFailed = false;

    if (rawText.trim().length > 0) {
      try {
        parsedBody = JSON.parse(rawText);
      } catch {
        jsonParseFailed = true;
        parsedBody = rawText;
      }
    }

    if (!response.ok) {
      const message = extractErrorMessage(
        response.status,
        response.statusText,
        parsedBody,
        rawText,
      );
      throw new WorklineApiError(message, response.status, parsedBody);
    }

    if (response.status === 204 || rawText.trim().length === 0) {
      return undefined as T;
    }

    if (jsonParseFailed) {
      throw new WorklineApiError(
        "Invalid JSON response from Workline API",
        response.status,
        rawText,
      );
    }

    return parsedBody as T;
  }

  healthz(): Promise<HealthResponse> {
    return this.request<HealthResponse>({
      method: "GET",
      path: "/healthz",
      auth: false,
    });
  }

  getOverview(query?: OverviewQuery): Promise<TodayOverviewResponse> {
    return this.request<TodayOverviewResponse>({
      method: "GET",
      path: "/api/v1/overview",
      query: query
        ? {
            today: query.today,
            scope: query.scope,
            q: query.q,
            recent_notes_limit: query.recent_notes_limit,
          }
        : undefined,
    });
  }

  listThreads(mode?: ThreadMode): Promise<Thread[]> {
    return this.request<Thread[]>({
      method: "GET",
      path: "/api/v1/threads",
      query: mode ? { mode } : undefined,
    });
  }

  createThread(input: CreateThreadRequest): Promise<Thread> {
    return this.request<Thread>({
      method: "POST",
      path: "/api/v1/threads",
      body: input,
    });
  }

  getThreadDetail(
    threadId: string,
    query?: ThreadDetailQuery,
  ): Promise<ThreadDetailResponse> {
    return this.request<ThreadDetailResponse>({
      method: "GET",
      path: `/api/v1/threads/${encodeURIComponent(threadId)}`,
      query: query
        ? {
            include_archived_notes: query.include_archived_notes,
            completed_from: query.completed_from,
            completed_to: query.completed_to,
            completed_limit: query.completed_limit,
          }
        : undefined,
    });
  }

  updateThread(threadId: string, input: UpdateThreadRequest): Promise<Thread> {
    return this.request<Thread>({
      method: "PATCH",
      path: `/api/v1/threads/${encodeURIComponent(threadId)}`,
      body: input,
    });
  }

  resumeThread(threadId: string): Promise<Thread> {
    return this.request<Thread>({
      method: "POST",
      path: `/api/v1/threads/${encodeURIComponent(threadId)}/resume`,
    });
  }

  deferThreadReview(
    threadId: string,
    input: DeferThreadReviewRequest,
  ): Promise<Thread> {
    return this.request<Thread>({
      method: "POST",
      path: `/api/v1/threads/${encodeURIComponent(threadId)}/defer`,
      body: input,
    });
  }

  listTasks(query?: ListTasksQuery): Promise<Task[]> {
    return this.request<Task[]>({
      method: "GET",
      path: "/api/v1/tasks",
      query: query
        ? {
            thread_id: query.thread_id,
            status: query.status,
            include_done: query.include_done,
            completed_from: query.completed_from,
            completed_to: query.completed_to,
          }
        : undefined,
    });
  }

  createTask(input: CreateTaskRequest): Promise<Task> {
    return this.request<Task>({
      method: "POST",
      path: "/api/v1/tasks",
      body: input,
    });
  }

  updateTask(taskId: string, input: UpdateTaskRequest): Promise<Task> {
    return this.request<Task>({
      method: "PATCH",
      path: `/api/v1/tasks/${encodeURIComponent(taskId)}`,
      body: input,
    });
  }

  listNotes(query?: ListNotesQuery): Promise<Note[]> {
    return this.request<Note[]>({
      method: "GET",
      path: "/api/v1/notes",
      query: query
        ? {
            q: query.q,
            thread_id: query.thread_id,
            unassigned: query.unassigned,
            include_archived: query.include_archived,
            pinned_only: query.pinned_only,
            limit: query.limit,
          }
        : undefined,
    });
  }

  createNote(input: CreateNoteRequest): Promise<Note> {
    return this.request<Note>({
      method: "POST",
      path: "/api/v1/notes",
      body: input,
    });
  }

  updateNote(noteId: string, input: UpdateNoteRequest): Promise<Note> {
    return this.request<Note>({
      method: "PATCH",
      path: `/api/v1/notes/${encodeURIComponent(noteId)}`,
      body: input,
    });
  }

  convertNoteToTask(
    noteId: string,
    input: ConvertNoteToTaskRequest,
  ): Promise<ConvertNoteToTaskResponse> {
    return this.request<ConvertNoteToTaskResponse>({
      method: "POST",
      path: `/api/v1/notes/${encodeURIComponent(noteId)}/convert-to-task`,
      body: input,
    });
  }

  appendNoteToThreadDoc(
    noteId: string,
    input: AppendNoteToThreadDocRequest,
  ): Promise<AppendNoteToThreadDocResponse> {
    return this.request<AppendNoteToThreadDocResponse>({
      method: "POST",
      path: `/api/v1/notes/${encodeURIComponent(noteId)}/append-to-thread-doc`,
      body: input,
    });
  }
}

export function createWorklineClient(
  config: WorklineClientConfig,
): WorklineClient {
  return new WorklineClient(config);
}
