import { useEffect, useState } from "react";
import {
  ActivityIcon,
  AlertCircleIcon,
  CheckCircle2Icon,
  EyeIcon,
  EyeOffIcon,
  KeyRoundIcon,
  ServerIcon,
  ShieldCheckIcon,
} from "lucide-react";
import {
  WorklineApiError,
  createWorklineClient,
} from "@keeldesk/workline-client";
import {
  CopyButton,
  MetricPill,
  SafetyTierBadge,
} from "@/components/ds";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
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
import { Separator } from "@/components/ui/separator";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  normalizeWorklineBaseUrl,
  type WorklineConnectionConfig,
} from "@/lib/runtime-bridge";

export interface ConnectionDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  config: WorklineConnectionConfig;
  isDesktopTauri: boolean;
  mcpEndpointUrl?: string;
  authErrorNotice?: string | null;
  onSaveAndReconnect: (config: WorklineConnectionConfig) => Promise<void>;
}

interface ProbeOutcome {
  ok: boolean;
  latencyMs: number;
  message: string;
}

const DESKTOP_SAFE_MCP_TOOLS = [
  {
    name: "workline_overview",
    description: "读取今日待推进、等反馈跟进项、到期暂停线与近期随手记概览",
  },
  {
    name: "workline_get_thread",
    description: "读取单条工作线的置顶说明、阶段节点、未完任务与历史记录",
  },
  {
    name: "workline_upsert_task",
    description: "在指定工作线新增或更新任务状态、等待说明与子步骤清单",
  },
] as const;

export function ConnectionDialog({
  open,
  onOpenChange,
  config,
  isDesktopTauri,
  mcpEndpointUrl = "http://127.0.0.1:19528/mcp",
  authErrorNotice,
  onSaveAndReconnect,
}: ConnectionDialogProps) {
  const [baseUrlDraft, setBaseUrlDraft] = useState(config.base_url);
  const [tokenDraft, setTokenDraft] = useState(config.token);
  const [showToken, setShowToken] = useState(false);
  const [isTesting, setIsTesting] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [probeOutcome, setProbeOutcome] = useState<ProbeOutcome | null>(null);

  useEffect(() => {
    if (open) {
      setBaseUrlDraft(config.base_url);
      setTokenDraft(config.token);
      setProbeOutcome(null);
    }
  }, [open, config.base_url, config.token]);

  async function handleTestConnection() {
    setIsTesting(true);
    setProbeOutcome(null);

    const probeClient = createWorklineClient({
      baseUrl: normalizeWorklineBaseUrl(baseUrlDraft),
      token: tokenDraft.trim(),
    });

    const startedAt = performance.now();
    try {
      const health = await probeClient.healthz();
      await probeClient.getOverview({ recent_notes_limit: 1 });
      const latencyMs = Math.max(1, Math.round(performance.now() - startedAt));
      setProbeOutcome({
        ok: true,
        latencyMs,
        message: `连通并鉴权成功 · ${health.service} v${health.version}`,
      });
    } catch (err) {
      const latencyMs = Math.max(1, Math.round(performance.now() - startedAt));
      if (err instanceof WorklineApiError && err.isUnauthorized) {
        setProbeOutcome({
          ok: false,
          latencyMs,
          message: "服务端可达，但 Bearer Token 无效或为空 (401 Unauthorized)",
        });
      } else {
        const msg = err instanceof Error ? err.message : String(err);
        setProbeOutcome({
          ok: false,
          latencyMs,
          message: `连接测试失败：${msg}`,
        });
      }
    } finally {
      setIsTesting(false);
    }
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsSaving(true);
    try {
      await onSaveAndReconnect({
        base_url: normalizeWorklineBaseUrl(baseUrlDraft),
        token: tokenDraft.trim(),
      });
      onOpenChange(false);
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <KeyRoundIcon
              aria-hidden="true"
              className="size-4 text-primary"
            />
            <span>KeelDesk Workline 服务连接配置</span>
          </DialogTitle>
          <DialogDescription>
            配置单人 Workline 服务端地址与 Bearer Token。网页同源部署可留空地址，Windows 11 桌面端默认指向云端或局域网服务。
          </DialogDescription>
        </DialogHeader>

        {authErrorNotice && (
          <Alert variant="warning">
            <AlertCircleIcon />
            <AlertTitle>需要配置有效访问凭证</AlertTitle>
            <AlertDescription>{authErrorNotice}</AlertDescription>
          </Alert>
        )}

        <form onSubmit={(event) => void handleSubmit(event)} className="flex flex-col gap-3.5">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="workline-base-url">
              <ServerIcon aria-hidden="true" className="size-3.5 text-ink-muted" />
              <span>服务端地址 (Base URL)</span>
            </Label>
            <Input
              id="workline-base-url"
              type="text"
              value={baseUrlDraft}
              onChange={(event) => setBaseUrlDraft(event.currentTarget.value)}
              placeholder="留空表示当前同源域名，桌面端填 https://line.zengliangyi.online"
              autoComplete="url"
              spellCheck={false}
              className="font-mono"
            />
            <span className="text-micro text-muted-foreground">
              示例：同源网页留空；桌面端填写{" "}
              <code className="font-mono text-ink-secondary">
                https://line.zengliangyi.online
              </code>{" "}
              或{" "}
              <code className="font-mono text-ink-secondary">
                http://127.0.0.1:43110
              </code>
            </span>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="workline-bearer-token">
              <KeyRoundIcon aria-hidden="true" className="size-3.5 text-ink-muted" />
              <span>访问令牌 (Bearer Token)</span>
            </Label>
            <div className="flex items-center gap-1.5">
              <Input
                id="workline-bearer-token"
                type={showToken ? "text" : "password"}
                value={tokenDraft}
                onChange={(event) => setTokenDraft(event.currentTarget.value)}
                placeholder="输入 WORKLINE_AUTH_TOKEN..."
                autoComplete="off"
                spellCheck={false}
                className="font-mono"
              />
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    aria-label={showToken ? "隐藏访问令牌" : "显示访问令牌"}
                    onClick={() => setShowToken((prev) => !prev)}
                  >
                    {showToken ? <EyeOffIcon /> : <EyeIcon />}
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="top">
                  {showToken ? "隐藏令牌明文" : "查看令牌明文"}
                </TooltipContent>
              </Tooltip>
            </div>
          </div>

          <div role="status" aria-live="polite" className="min-h-0">
            {probeOutcome && (
              <Alert variant={probeOutcome.ok ? "success" : "destructive"}>
                {probeOutcome.ok ? <CheckCircle2Icon /> : <AlertCircleIcon />}
                <AlertTitle className="flex items-center justify-between gap-2">
                  <span>{probeOutcome.ok ? "连接验证通过" : "连接验证未通过"}</span>
                  <MetricPill tone={probeOutcome.ok ? "ok" : "danger"}>
                    {probeOutcome.latencyMs} ms
                  </MetricPill>
                </AlertTitle>
                <AlertDescription className="font-mono text-caption">
                  {probeOutcome.message}
                </AlertDescription>
              </Alert>
            )}
          </div>

          {isDesktopTauri && (
            <>
              <Separator />
              <div className="flex flex-col gap-2 rounded-md border border-border-subtle bg-surface-sunken p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <ShieldCheckIcon
                      aria-hidden="true"
                      className="size-3.5 text-status-ok"
                    />
                    <span className="text-caption font-medium text-foreground">
                      KeelDesk 本地内嵌 MCP 端点
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <code className="rounded-xs border border-border-subtle bg-surface-panel px-1.5 py-0.5 font-mono text-micro tabular-nums text-foreground select-all">
                      {mcpEndpointUrl}
                    </code>
                    <CopyButton
                      value={mcpEndpointUrl}
                      label="复制 MCP 端点"
                      copiedLabel="已复制端点"
                      variant="outline"
                      size="xs"
                      showText
                    />
                  </div>
                </div>

                <div className="flex flex-col gap-1.5 pt-1">
                  {DESKTOP_SAFE_MCP_TOOLS.map((tool) => (
                    <div
                      key={tool.name}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xs border border-border-subtle bg-surface-panel px-2.5 py-1.5"
                    >
                      <div className="flex min-w-0 flex-col gap-0.5">
                        <code className="font-mono text-caption font-medium text-foreground">
                          {tool.name}
                        </code>
                        <span className="text-micro text-muted-foreground">
                          {tool.description}
                        </span>
                      </div>
                      <SafetyTierBadge
                        safety="safe"
                        mode="compact"
                        withTooltip={false}
                      />
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}

          <DialogFooter className="pt-1">
            <Button
              type="button"
              variant="outline"
              disabled={isTesting || isSaving}
              onClick={() => void handleTestConnection()}
            >
              <ActivityIcon data-icon="inline-start" />
              <span>{isTesting ? "探测中..." : "测试连接"}</span>
            </Button>
            <Button type="submit" disabled={isSaving || isTesting}>
              <span>{isSaving ? "保存重连中..." : "保存并重连"}</span>
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
