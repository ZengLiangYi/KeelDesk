import {
  KeyRoundIcon,
  LayersIcon,
  RefreshCwIcon,
  SparklesIcon,
  TerminalIcon,
} from "lucide-react";
import type { KeelServerStatus } from "@keeldesk/react";
import {
  CopyButton,
  MetricPill,
  StatusBadge,
  StatusDot,
  serverStatusToTone,
  type StatusTone,
} from "@/components/ds";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { Separator } from "@/components/ui/separator";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import type { ScopeFilter } from "@/lib/workline-helpers";
import { cn } from "@/lib/utils";

export type WorklineScreen = "today" | "threads";

export type ConnectionState =
  | "connected"
  | "connecting"
  | "missing_token"
  | "unauthorized"
  | "error";

export interface WorklineHeaderProps {
  activeScreen: WorklineScreen;
  onScreenChange: (screen: WorklineScreen) => void;
  scopeFilter: ScopeFilter;
  onScopeFilterChange: (scope: ScopeFilter) => void;
  todayActiveCount: number;
  threadCount: number;
  duePausedCount: number;
  connectionState: ConnectionState;
  isRefreshing: boolean;
  onRefresh: () => void;
  onOpenConnectionDialog: () => void;
  isDesktopTauri: boolean;
  mcpStatus?: KeelServerStatus;
  mcpEndpointUrl?: string;
  mcpBindLabel?: string;
  devToolsCount?: number;
  devToolsHasAttention?: boolean;
  isDevToolsOpen?: boolean;
  onToggleDevTools?: () => void;
}

function connectionStateMeta(state: ConnectionState): {
  tone: StatusTone;
  label: string;
  hint: string;
} {
  switch (state) {
    case "connected":
      return {
        tone: "ok",
        label: "已连接",
        hint: "Workline API 凭证校验通过，点击查看或修改连接配置",
      };
    case "connecting":
      return {
        tone: "info",
        label: "同步中",
        hint: "正在与 Workline 服务端同步数据",
      };
    case "missing_token":
      return {
        tone: "warn",
        label: "未配置凭证",
        hint: "尚未填写 Bearer Token，点击配置服务端与访问令牌",
      };
    case "unauthorized":
      return {
        tone: "danger",
        label: "鉴权失败",
        hint: "服务端返回 401 Unauthorized，点击更新访问令牌",
      };
    case "error":
      return {
        tone: "danger",
        label: "连接异常",
        hint: "无法连通 Workline 服务端，点击检查地址或网络状态",
      };
  }
}

const SCOPE_OPTIONS: { value: ScopeFilter; label: string }[] = [
  { value: "all", label: "全部" },
  { value: "work", label: "工作" },
  { value: "life", label: "生活" },
];

export function WorklineHeader({
  activeScreen,
  onScreenChange,
  scopeFilter,
  onScopeFilterChange,
  todayActiveCount,
  threadCount,
  duePausedCount,
  connectionState,
  isRefreshing,
  onRefresh,
  onOpenConnectionDialog,
  isDesktopTauri,
  mcpStatus = "running",
  mcpEndpointUrl = "http://127.0.0.1:19528/mcp",
  mcpBindLabel = "127.0.0.1:19528/mcp",
  devToolsCount = 0,
  devToolsHasAttention = false,
  isDevToolsOpen = false,
  onToggleDevTools,
}: WorklineHeaderProps) {
  const connMeta = connectionStateMeta(connectionState);

  return (
    <header className="shrink-0 border-b border-border-subtle bg-surface-panel px-3 py-2 sm:px-4">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        {/* Left: Brand Identity + Primary Line-Tab Navigation */}
        <div className="flex min-w-0 flex-wrap items-center gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex size-7 shrink-0 items-center justify-center rounded-md border border-primary-border bg-primary-subtle">
              <img
                src="/logo.svg"
                alt=""
                width={16}
                height={16}
                aria-hidden="true"
                className="size-4 object-contain dark:invert"
              />
            </div>

            <div className="flex items-center gap-1.5">
              <h1 className="text-title font-semibold text-foreground select-none">
                KeelDesk
              </h1>
              <Badge
                variant="secondary"
                className="font-mono text-micro select-none"
              >
                Workline
              </Badge>
            </div>
          </div>

          <Separator
            orientation="vertical"
            className="hidden h-5 sm:block"
          />

          <Tabs
            value={activeScreen}
            onValueChange={(val) => onScreenChange(val as WorklineScreen)}
            className="gap-0"
          >
            <TabsList
              variant="line"
              aria-label="Workline 主视图导航"
              className="h-7 gap-1.5"
            >
              <TabsTrigger
                value="today"
                className="flex-none gap-1.5 px-2.5 text-caption"
              >
                <SparklesIcon aria-hidden="true" className="size-3.5" />
                <span>今日与速记</span>
                <MetricPill
                  tone={todayActiveCount > 0 ? "primary" : "subtle"}
                  className="px-1.5 py-0 font-mono tabular-nums"
                >
                  {todayActiveCount}
                </MetricPill>
              </TabsTrigger>

              <TabsTrigger
                value="threads"
                className="flex-none gap-1.5 px-2.5 text-caption"
              >
                <LayersIcon aria-hidden="true" className="size-3.5" />
                <span>工作线</span>
                <MetricPill
                  tone="subtle"
                  className="px-1.5 py-0 font-mono tabular-nums"
                >
                  {threadCount}
                </MetricPill>
                {duePausedCount > 0 && (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <span className="inline-flex items-center gap-1 rounded-xs border border-status-warn-border bg-status-warn-subtle px-1 py-0 font-mono text-micro tabular-nums text-status-warn">
                        <StatusDot tone="warn" />
                        <span>{duePausedCount}</span>
                      </span>
                    </TooltipTrigger>
                    <TooltipContent side="bottom">
                      有 {duePausedCount} 条暂停工作线已到查看日期
                    </TooltipContent>
                  </Tooltip>
                )}
              </TabsTrigger>
            </TabsList>
          </Tabs>
        </div>

        {/* Right: Scope Filter + Refresh + Connection + Desktop MCP Spine */}
        <div className="flex flex-wrap items-center gap-2">
          <div
            role="group"
            aria-label="工作与生活范围筛选"
            className="inline-flex h-7 items-center gap-0.5 rounded-sm border border-border-subtle bg-surface-sunken p-0.5"
          >
            {SCOPE_OPTIONS.map((option) => {
              const isSelected = scopeFilter === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={isSelected}
                  onClick={() => onScopeFilterChange(option.value)}
                  className={cn(
                    "inline-flex h-6 items-center justify-center rounded-xs px-2 text-caption font-medium transition-colors duration-150 ease-(--ease-out-quart) outline-none select-none focus-visible:ring-2 focus-visible:ring-ring/50",
                    isSelected
                      ? "border border-border bg-surface-overlay text-foreground"
                      : "border border-transparent text-ink-muted hover:text-foreground",
                  )}
                >
                  {option.label}
                </button>
              );
            })}
          </div>

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isRefreshing}
                onClick={onRefresh}
              >
                <RefreshCwIcon
                  data-icon="inline-start"
                  className={cn(isRefreshing && "motion-safe:animate-spin")}
                />
                <span>刷新</span>
              </Button>
            </TooltipTrigger>
            <TooltipContent side="bottom">
              立即重新拉取今日视图与工作线快照
            </TooltipContent>
          </Tooltip>

          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={onOpenConnectionDialog}
                className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-sm border border-border bg-surface-sunken px-2.5 text-caption font-medium text-foreground transition-colors duration-150 ease-(--ease-out-quart) outline-none hover:border-border-strong hover:bg-surface-hover focus-visible:ring-2 focus-visible:ring-ring/50"
              >
                <StatusDot tone={connMeta.tone} />
                <span>{connMeta.label}</span>
                <KeyRoundIcon
                  aria-hidden="true"
                  className="size-3 text-ink-muted"
                />
              </button>
            </TooltipTrigger>
            <TooltipContent side="bottom">{connMeta.hint}</TooltipContent>
          </Tooltip>

          {isDesktopTauri && (
            <>
              <Separator
                orientation="vertical"
                className="hidden h-5 xl:block"
              />

              <div className="hidden items-center gap-1 rounded-sm border border-border-subtle bg-surface-sunken px-2 py-0.5 md:inline-flex">
                <StatusBadge
                  tone={serverStatusToTone(mcpStatus)}
                  mono
                  className="border-0 bg-transparent px-0.5 py-0 text-micro"
                >
                  {mcpBindLabel}
                </StatusBadge>
                <CopyButton
                  value={mcpEndpointUrl}
                  label="复制本地 MCP 端点地址"
                  copiedLabel="已复制 MCP 端点"
                  size="icon-xs"
                  side="bottom"
                />
              </div>

              {onToggleDevTools && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      type="button"
                      variant={isDevToolsOpen ? "secondary" : "outline"}
                      size="sm"
                      aria-expanded={isDevToolsOpen}
                      onClick={onToggleDevTools}
                      className="font-mono tabular-nums"
                    >
                      {devToolsHasAttention ? (
                        <StatusDot tone="danger" />
                      ) : (
                        <TerminalIcon data-icon="inline-start" />
                      )}
                      <span>DevTools</span>
                      <span className="text-muted-foreground">
                        {devToolsCount}
                      </span>
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="bottom">
                    <span>切换 KeelDevTools 协议调试器</span>
                    <Kbd>{"Ctrl + `"}</Kbd>
                  </TooltipContent>
                </Tooltip>
              )}
            </>
          )}
        </div>
      </div>
    </header>
  );
}
