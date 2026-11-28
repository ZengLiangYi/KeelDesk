import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircleIcon,
  CheckCircle2Icon,
  KeyRoundIcon,
  RefreshCwIcon,
  ServerIcon,
  SparklesIcon,
} from "lucide-react";
import {
  KeelDevTools,
  isTauriRuntime,
  useKeelDevTools,
  useMcpServerState,
} from "@keeldesk/react";
import {
  WorklineApiError,
  createWorklineClient,
  formatLocalDateIso,
  type AppendNoteToThreadDocRequest,
  type ConvertNoteToTaskRequest,
  type CreateNoteRequest,
  type CreateTaskRequest,
  type CreateThreadRequest,
  type DeferPreset,
  type ListNotesQuery,
  type Note,
  type Thread,
  type ThreadDetailQuery,
  type ThreadDetailResponse,
  type TodayOverviewResponse,
  type UpdateNoteRequest,
  type UpdateTaskRequest,
  type UpdateThreadRequest,
} from "@keeldesk/workline-client";
import { ConnectionDialog } from "@/components/ConnectionDialog";
import { ThreadsView } from "@/components/ThreadsView";
import { TodayAndNotesView } from "@/components/TodayAndNotesView";
import {
  WorklineHeader,
  type ConnectionState,
  type WorklineScreen,
} from "@/components/WorklineHeader";
import { WorklineSkeleton } from "@/components/WorklineSkeleton";
import { EmptyState, StatusDot, formatTimeHms } from "@/components/ds";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { TooltipProvider } from "@/components/ui/tooltip";
import {
  createBrowserHostAdapter,
  type WorklineConnectionConfig,
  type WorklineHostAdapter,
} from "@/lib/runtime-bridge";
import {
  filterActionableThreadTasks,
  type ScopeFilter,
} from "@/lib/workline-helpers";
import "./App.css";

export interface WorklineAppProps {
  hostAdapter?: WorklineHostAdapter;
}

const DEFAULT_DESKTOP_MCP_ENDPOINT = "http://127.0.0.1:19528/mcp";
const DEFAULT_DESKTOP_MCP_BIND = "127.0.0.1:19528/mcp";

export function WorklineApp({ hostAdapter }: WorklineAppProps) {
  const defaultBrowserAdapter = useMemo(() => createBrowserHostAdapter(), []);
  const adapter = hostAdapter ?? defaultBrowserAdapter;
  const isDesktop = adapter.isDesktopTauri || isTauriRuntime();

  // Desktop KeelDesk MCP spine hooks (no-op / preview-safe outside Tauri)
  const mcpState = useMcpServerState();
  const devTools = useKeelDevTools({ enabled: isDesktop });
  const [isDevToolsOpen, setIsDevToolsOpen] = useState(false);

  // Connection & boot state
  const [isBooting, setIsBooting] = useState(true);
  const [connectionConfig, setConnectionConfig] =
    useState<WorklineConnectionConfig>({
      base_url: "",
      token: "",
    });
  const [connectionState, setConnectionState] =
    useState<ConnectionState>("connecting");
  const [connectionDialogOpen, setConnectionDialogOpen] = useState(false);
  const [authErrorNotice, setAuthErrorNotice] = useState<string | null>(null);
  const [runtimeError, setRuntimeError] = useState<string | null>(null);

  // Navigation & filter state
  const [activeScreen, setActiveScreen] = useState<WorklineScreen>("today");
  const [scopeFilter, setScopeFilter] = useState<ScopeFilter>("all");
  const [createThreadDialogOpen, setCreateThreadDialogOpen] = useState(false);

  // Domain data state
  const [overview, setOverview] = useState<TodayOverviewResponse | null>(null);
  const [allThreads, setAllThreads] = useState<Thread[]>([]);
  const [selectedThreadId, setSelectedThreadId] = useState<string | null>(null);
  const [threadDetail, setThreadDetail] =
    useState<ThreadDetailResponse | null>(null);
  const [isLoadingDetail, setIsLoadingDetail] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [lastSyncedAtIso, setLastSyncedAtIso] = useState<string | null>(null);
  const [liveStatusMessage, setLiveStatusMessage] = useState<string>("");

  const lastDetailQueryRef = useRef<ThreadDetailQuery>({
    completed_limit: 150,
  });
  const selectedThreadIdRef = useRef<string | null>(selectedThreadId);
  useEffect(() => {
    selectedThreadIdRef.current = selectedThreadId;
  }, [selectedThreadId]);

  const client = useMemo(
    () =>
      createWorklineClient({
        baseUrl: connectionConfig.base_url,
        token: connectionConfig.token,
      }),
    [connectionConfig.base_url, connectionConfig.token],
  );

  const announcePolite = useCallback((message: string) => {
    setLiveStatusMessage(message);
  }, []);

  const handleApiError = useCallback(
    (err: unknown, contextLabel?: string) => {
      if (err instanceof WorklineApiError && err.isUnauthorized) {
        setConnectionState("unauthorized");
        const detail =
          "服务端返回 401 Unauthorized，请核对并更新 Bearer Token。";
        setAuthErrorNotice(detail);
        setRuntimeError(null);
        setConnectionDialogOpen(true);
        announcePolite("访问凭证校验未通过，请重新配置访问令牌");
        return;
      }

      const rawMsg = err instanceof Error ? err.message : String(err);
      const formatted = contextLabel ? `${contextLabel}：${rawMsg}` : rawMsg;
      setConnectionState("error");
      setRuntimeError(formatted);
      announcePolite(formatted);
    },
    [announcePolite],
  );

  const loadThreadDetail = useCallback(
    async (threadId: string, query?: ThreadDetailQuery) => {
      if (!connectionConfig.token.trim()) {
        return;
      }
      const mergedQuery: ThreadDetailQuery = query ?? lastDetailQueryRef.current;
      lastDetailQueryRef.current = mergedQuery;

      setIsLoadingDetail(true);
      try {
        const detail = await client.getThreadDetail(threadId, mergedQuery);
        if (selectedThreadIdRef.current === threadId) {
          setThreadDetail(detail);
        }
      } catch (err) {
        handleApiError(err, "加载工作线详情失败");
      } finally {
        setIsLoadingDetail(false);
      }
    },
    [client, connectionConfig.token, handleApiError],
  );

  const refreshAll = useCallback(
    async (explicitConfig?: WorklineConnectionConfig) => {
      const targetConfig = explicitConfig ?? connectionConfig;
      if (!targetConfig.token.trim()) {
        setConnectionState("missing_token");
        setIsBooting(false);
        return;
      }

      const activeClient = explicitConfig
        ? createWorklineClient({
            baseUrl: targetConfig.base_url,
            token: targetConfig.token,
          })
        : client;

      setIsRefreshing(true);
      setRuntimeError(null);

      try {
        const [nextOverview, nextThreads] = await Promise.all([
          activeClient.getOverview({ recent_notes_limit: 40 }),
          activeClient.listThreads(),
        ]);

        setOverview(nextOverview);
        setAllThreads(nextThreads);
        setConnectionState("connected");
        setAuthErrorNotice(null);
        setLastSyncedAtIso(new Date().toISOString());

        const currentSelected = selectedThreadIdRef.current;
        const resolvedThreadId =
          currentSelected &&
          nextThreads.some((item) => item.id === currentSelected)
            ? currentSelected
            : (nextThreads.find((item) => item.mode !== "archived")?.id ??
              nextThreads[0]?.id ??
              null);

        if (resolvedThreadId !== currentSelected) {
          setSelectedThreadId(resolvedThreadId);
          selectedThreadIdRef.current = resolvedThreadId;
        }

        if (resolvedThreadId) {
          const detail = await activeClient.getThreadDetail(
            resolvedThreadId,
            lastDetailQueryRef.current,
          );
          if (selectedThreadIdRef.current === resolvedThreadId) {
            setThreadDetail(detail);
          }
        } else {
          setThreadDetail(null);
        }
      } catch (err) {
        handleApiError(err, "同步 Workline 数据失败");
      } finally {
        setIsRefreshing(false);
        setIsBooting(false);
      }
    },
    [client, connectionConfig, handleApiError],
  );

  // Initial host adapter boot
  useEffect(() => {
    let cancelled = false;
    void adapter
      .loadConnection()
      .then(async (loaded) => {
        if (cancelled) {
          return;
        }
        setConnectionConfig(loaded);
        if (!loaded.token.trim()) {
          setConnectionState("missing_token");
          setAuthErrorNotice(
            "首次使用请配置 Workline 服务端地址与 WORKLINE_AUTH_TOKEN。",
          );
          setConnectionDialogOpen(true);
          setIsBooting(false);
          return;
        }
        await refreshAll(loaded);
      })
      .catch((err) => {
        if (!cancelled) {
          handleApiError(err, "读取本地连接配置失败");
          setIsBooting(false);
        }
      });

    return () => {
      cancelled = true;
    };
    // Run once per adapter instance
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [adapter]);

  // Subscribe to external Tauri MCP refresh events when provided by hostAdapter
  useEffect(() => {
    if (!adapter.subscribeExternalRefresh) {
      return;
    }
    let unlisten: (() => void) | null = null;
    let cancelled = false;

    void adapter
      .subscribeExternalRefresh((payload) => {
        if (cancelled) {
          return;
        }
        void refreshAll().then(() => {
          announcePolite(`已同步外部工具变更 (${payload.tool_name})`);
        });
      })
      .then((cleanup) => {
        if (cancelled) {
          cleanup();
        } else {
          unlisten = cleanup;
        }
      });

    return () => {
      cancelled = true;
      if (unlisten) {
        unlisten();
      }
    };
  }, [adapter, refreshAll, announcePolite]);

  const handleSaveAndReconnect = useCallback(
    async (nextConfig: WorklineConnectionConfig) => {
      const saved = await adapter.saveConnection(nextConfig);
      setConnectionConfig(saved);
      if (!saved.token.trim()) {
        setOverview(null);
        setAllThreads([]);
        setThreadDetail(null);
        setConnectionState("missing_token");
        setAuthErrorNotice("尚未填写 Bearer Token，请配置后连接。");
        return;
      }
      setConnectionState("connecting");
      await refreshAll(saved);
      announcePolite("已保存连接配置并完成同步");
    },
    [adapter, refreshAll, announcePolite],
  );

  const handleJumpToThread = useCallback((threadId: string) => {
    setSelectedThreadId(threadId);
    selectedThreadIdRef.current = threadId;
    setActiveScreen("threads");
  }, []);

  const handleRequestCreateThread = useCallback(() => {
    setActiveScreen("threads");
    setCreateThreadDialogOpen(true);
  }, []);

  // Domain mutation handlers (all keep overview + active thread detail synchronized)
  const handleCreateNote = useCallback(
    async (input: CreateNoteRequest) => {
      try {
        await client.createNote(input);
        await refreshAll();
        announcePolite("已记录随手记");
      } catch (err) {
        handleApiError(err, "记录随手记失败");
        throw err;
      }
    },
    [client, refreshAll, announcePolite, handleApiError],
  );

  const handleUpdateNote = useCallback(
    async (noteId: string, patch: UpdateNoteRequest) => {
      try {
        await client.updateNote(noteId, patch);
        await refreshAll();
        announcePolite("已更新随手记");
      } catch (err) {
        handleApiError(err, "更新随手记失败");
        throw err;
      }
    },
    [client, refreshAll, announcePolite, handleApiError],
  );

  const handleQueryNotes = useCallback(
    async (query: ListNotesQuery): Promise<Note[]> => {
      return client.listNotes(query);
    },
    [client],
  );

  const handleConvertNoteToTask = useCallback(
    async (noteId: string, input: ConvertNoteToTaskRequest) => {
      try {
        await client.convertNoteToTask(noteId, input);
        await refreshAll();
        announcePolite("已将随手记转为工作线任务");
      } catch (err) {
        handleApiError(err, "随手记转任务失败");
        throw err;
      }
    },
    [client, refreshAll, announcePolite, handleApiError],
  );

  const handleAppendNoteToThreadDoc = useCallback(
    async (noteId: string, input: AppendNoteToThreadDocRequest) => {
      try {
        await client.appendNoteToThreadDoc(noteId, input);
        await refreshAll();
        announcePolite("已将随手记追加至工作线置顶说明");
      } catch (err) {
        handleApiError(err, "追加至置顶说明失败");
        throw err;
      }
    },
    [client, refreshAll, announcePolite, handleApiError],
  );

  const handleCreateTask = useCallback(
    async (input: CreateTaskRequest) => {
      try {
        await client.createTask(input);
        await refreshAll();
        announcePolite("已新建任务");
      } catch (err) {
        handleApiError(err, "新建任务失败");
        throw err;
      }
    },
    [client, refreshAll, announcePolite, handleApiError],
  );

  const handleUpdateTask = useCallback(
    async (taskId: string, patch: UpdateTaskRequest) => {
      try {
        await client.updateTask(taskId, patch);
        await refreshAll();
        if (patch.status === "done") {
          announcePolite("任务已标记完成");
        } else if (patch.status === "waiting") {
          announcePolite("任务已转入等反馈跟进区");
        } else {
          announcePolite("任务已更新");
        }
      } catch (err) {
        handleApiError(err, "更新任务失败");
        throw err;
      }
    },
    [client, refreshAll, announcePolite, handleApiError],
  );

  const handleCreateThread = useCallback(
    async (input: CreateThreadRequest): Promise<Thread> => {
      try {
        const created = await client.createThread(input);
        setSelectedThreadId(created.id);
        selectedThreadIdRef.current = created.id;
        await refreshAll();
        announcePolite(`已创建工作线「${created.name}」`);
        return created;
      } catch (err) {
        handleApiError(err, "创建工作线失败");
        throw err;
      }
    },
    [client, refreshAll, announcePolite, handleApiError],
  );

  const handleUpdateThread = useCallback(
    async (threadId: string, patch: UpdateThreadRequest) => {
      try {
        await client.updateThread(threadId, patch);
        await refreshAll();
        announcePolite(
          patch.pinned_doc !== undefined
            ? "置顶 Markdown 说明已保存"
            : "工作线已更新",
        );
      } catch (err) {
        handleApiError(err, "更新工作线失败");
        throw err;
      }
    },
    [client, refreshAll, announcePolite, handleApiError],
  );

  const handleResumeThread = useCallback(
    async (threadId: string) => {
      try {
        await client.resumeThread(threadId);
        await refreshAll();
        announcePolite("工作线已恢复为推进中");
      } catch (err) {
        handleApiError(err, "恢复工作线失败");
        throw err;
      }
    },
    [client, refreshAll, announcePolite, handleApiError],
  );

  const handleDeferThreadReview = useCallback(
    async (threadId: string, preset: DeferPreset, todayIso: string) => {
      try {
        await client.deferThreadReview(threadId, {
          preset,
          today: todayIso,
        });
        await refreshAll();
        announcePolite(
          preset === "two_weeks"
            ? "已将暂停查看日期顺延 2 周"
            : "已将暂停查看日期顺延 1 个月",
        );
      } catch (err) {
        handleApiError(err, "顺延查看日期失败");
        throw err;
      }
    },
    [client, refreshAll, announcePolite, handleApiError],
  );

  // Derived header telemetry counters
  const threadMap = useMemo(() => {
    const map = new Map<string, Thread>();
    if (overview) {
      for (const item of overview.threads) {
        map.set(item.id, item);
      }
    }
    for (const item of allThreads) {
      map.set(item.id, item);
    }
    return map;
  }, [overview, allThreads]);

  const todayActiveCount = useMemo(() => {
    if (!overview) {
      return 0;
    }
    const doing = filterActionableThreadTasks(
      overview.doing_tasks,
      threadMap,
      scopeFilter,
    );
    const todo = filterActionableThreadTasks(
      overview.todo_tasks,
      threadMap,
      scopeFilter,
    );
    return doing.length + todo.length;
  }, [overview, threadMap, scopeFilter]);

  const visibleThreadCount = useMemo(() => {
    const nonArchived = allThreads.filter((item) => item.mode !== "archived");
    if (scopeFilter === "all") {
      return nonArchived.length;
    }
    return nonArchived.filter((item) => item.scope === scopeFilter).length;
  }, [allThreads, scopeFilter]);

  const duePausedCount = useMemo(() => {
    if (!overview) {
      return 0;
    }
    if (scopeFilter === "all") {
      return overview.due_paused_threads.length;
    }
    return overview.due_paused_threads.filter(
      (item) => item.scope === scopeFilter,
    ).length;
  }, [overview, scopeFilter]);

  const desktopEndpointUrl = isTauriRuntime()
    ? mcpState.endpointUrl
    : DEFAULT_DESKTOP_MCP_ENDPOINT;
  const desktopBindLabel = isTauriRuntime()
    ? `${mcpState.bindAddr}/mcp`
    : DEFAULT_DESKTOP_MCP_BIND;

  if (isBooting) {
    return <WorklineSkeleton />;
  }

  return (
    <TooltipProvider delayDuration={180}>
      <div className="flex min-h-dvh w-full flex-col bg-background text-foreground md:h-dvh md:overflow-clip">
        <ConnectionDialog
          open={connectionDialogOpen}
          onOpenChange={setConnectionDialogOpen}
          config={connectionConfig}
          isDesktopTauri={isDesktop}
          mcpEndpointUrl={desktopEndpointUrl}
          authErrorNotice={authErrorNotice}
          onSaveAndReconnect={handleSaveAndReconnect}
        />

        {isDesktop && (
          <KeelDevTools
            open={isDevToolsOpen}
            onOpenChange={setIsDevToolsOpen}
            devTools={devTools}
            activeSessions={mcpState.activeSessions}
            lastHealthCheck={mcpState.lastHealthCheck}
            isCheckingHealth={mcpState.isCheckingHealth}
            onCheckHealth={() => {
              void mcpState.checkHealth();
            }}
            enableShortcut={isDesktop}
          />
        )}

        <WorklineHeader
          activeScreen={activeScreen}
          onScreenChange={setActiveScreen}
          scopeFilter={scopeFilter}
          onScopeFilterChange={setScopeFilter}
          todayActiveCount={todayActiveCount}
          threadCount={visibleThreadCount}
          duePausedCount={duePausedCount}
          connectionState={connectionState}
          isRefreshing={isRefreshing}
          onRefresh={() => void refreshAll()}
          onOpenConnectionDialog={() => setConnectionDialogOpen(true)}
          isDesktopTauri={isDesktop}
          mcpStatus={mcpState.status}
          mcpEndpointUrl={desktopEndpointUrl}
          mcpBindLabel={desktopBindLabel}
          devToolsCount={devTools.stats.totalCount}
          devToolsHasAttention={devTools.stats.errorOrBlockedCount > 0}
          isDevToolsOpen={isDevToolsOpen}
          onToggleDevTools={() => setIsDevToolsOpen((prev) => !prev)}
        />

        {runtimeError && (
          <div className="shrink-0 px-3 pt-2.5">
            <Alert variant="destructive">
              <AlertCircleIcon />
              <AlertTitle className="flex flex-wrap items-center justify-between gap-2">
                <span>服务通信异常</span>
                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    onClick={() => void refreshAll()}
                  >
                    <RefreshCwIcon data-icon="inline-start" />
                    <span>立即重试</span>
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="xs"
                    onClick={() => setConnectionDialogOpen(true)}
                  >
                    <KeyRoundIcon data-icon="inline-start" />
                    <span>检查连接配置</span>
                  </Button>
                </div>
              </AlertTitle>
              <AlertDescription className="font-mono text-caption">
                {runtimeError}
              </AlertDescription>
            </Alert>
          </div>
        )}

        <main className="flex min-h-0 min-w-0 flex-1 flex-col md:overflow-hidden">
          {!overview ? (
            <div className="flex flex-1 items-center justify-center p-4">
              <Card className="w-full max-w-lg">
                <CardContent className="p-4">
                  <EmptyState
                    icon={
                      connectionState === "missing_token" ||
                      connectionState === "unauthorized" ? (
                        <KeyRoundIcon />
                      ) : (
                        <SparklesIcon />
                      )
                    }
                    title={
                      connectionState === "unauthorized"
                        ? "Bearer Token 鉴权未通过"
                        : connectionState === "error"
                          ? "暂无法连接 Workline 服务端"
                          : "欢迎使用 KeelDesk Workline"
                    }
                    description={
                      connectionState === "unauthorized"
                        ? "服务端拒绝了当前访问令牌 (401 Unauthorized)，请核对 WORKLINE_AUTH_TOKEN 后重新连接。"
                        : connectionState === "error"
                          ? "请确认 Workline 服务已启动且地址可达，或打开连接配置核对 Base URL。"
                          : "配置您的单人 Workline 服务端地址与 Bearer Token，即可在手机网页、桌面浏览器与 Windows 11 客户端之间实时同步今日推进、随手记与工作线上下文。"
                    }
                    action={
                      <div className="flex flex-wrap items-center justify-center gap-2">
                        <Button
                          type="button"
                          onClick={() => setConnectionDialogOpen(true)}
                        >
                          <KeyRoundIcon data-icon="inline-start" />
                          <span>配置服务与访问令牌</span>
                        </Button>
                        {connectionConfig.token.trim().length > 0 && (
                          <Button
                            type="button"
                            variant="outline"
                            disabled={isRefreshing}
                            onClick={() => void refreshAll()}
                          >
                            <RefreshCwIcon data-icon="inline-start" />
                            <span>重试同步</span>
                          </Button>
                        )}
                      </div>
                    }
                  />
                </CardContent>
              </Card>
            </div>
          ) : activeScreen === "today" ? (
            <TodayAndNotesView
              overview={overview}
              threads={allThreads}
              scopeFilter={scopeFilter}
              onJumpToThread={handleJumpToThread}
              onRequestCreateThread={handleRequestCreateThread}
              onCreateNote={handleCreateNote}
              onUpdateNote={handleUpdateNote}
              onQueryNotes={handleQueryNotes}
              onConvertNoteToTask={handleConvertNoteToTask}
              onAppendNoteToThreadDoc={handleAppendNoteToThreadDoc}
              onCreateTask={handleCreateTask}
              onUpdateTask={handleUpdateTask}
              onResumeThread={handleResumeThread}
              onDeferThreadReview={handleDeferThreadReview}
            />
          ) : (
            <ThreadsView
              threads={allThreads}
              todayIso={overview.today || formatLocalDateIso()}
              scopeFilter={scopeFilter}
              selectedThreadId={selectedThreadId}
              onSelectThread={setSelectedThreadId}
              threadDetail={threadDetail}
              isLoadingDetail={isLoadingDetail}
              onReloadDetail={loadThreadDetail}
              createDialogOpen={createThreadDialogOpen}
              onCreateDialogOpenChange={setCreateThreadDialogOpen}
              onCreateThread={handleCreateThread}
              onUpdateThread={handleUpdateThread}
              onResumeThread={handleResumeThread}
              onDeferThreadReview={handleDeferThreadReview}
              onCreateTask={handleCreateTask}
              onUpdateTask={handleUpdateTask}
              onConvertNoteToTask={handleConvertNoteToTask}
              onAppendNoteToThreadDoc={handleAppendNoteToThreadDoc}
            />
          )}
        </main>

        <footer className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t border-border-subtle bg-surface-panel px-3 py-1.5 text-micro text-muted-foreground">
          <div className="flex min-w-0 items-center gap-2">
            <ServerIcon aria-hidden="true" className="size-3 shrink-0" />
            <span className="truncate font-mono">
              {connectionConfig.base_url || "同源服务 (/api/v1)"}
            </span>
            {lastSyncedAtIso && (
              <>
                <span aria-hidden="true" className="text-border-strong">
                  ·
                </span>
                <span className="font-mono tabular-nums">
                  最近同步 {formatTimeHms(lastSyncedAtIso)}
                </span>
              </>
            )}
          </div>

          <div
            role="status"
            aria-live="polite"
            className="flex items-center gap-1.5 text-ink-secondary"
          >
            {liveStatusMessage ? (
              <>
                <CheckCircle2Icon
                  aria-hidden="true"
                  className="size-3 shrink-0 text-status-ok"
                />
                <span>{liveStatusMessage}</span>
              </>
            ) : (
              <>
                <StatusDot
                  tone={connectionState === "connected" ? "ok" : "neutral"}
                />
                <span className="font-mono tabular-nums">
                  {overview?.today ?? formatLocalDateIso()}
                </span>
              </>
            )}
          </div>
        </footer>
      </div>
    </TooltipProvider>
  );
}

export default WorklineApp;
