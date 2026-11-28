import { Fragment, useEffect, useMemo, useState } from "react";
import {
  CheckSquareIcon,
  Columns2Icon,
  EyeIcon,
  FileTextIcon,
  PencilLineIcon,
  RotateCcwIcon,
  SaveIcon,
  SquareIcon,
} from "lucide-react";
import { CodeWell } from "@/components/ds";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { Separator } from "@/components/ui/separator";
import { Textarea } from "@/components/ui/textarea";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  parseSafeMarkdownBlocks,
  tokenizeInlineMarkdown,
  type MarkdownInlineToken,
} from "@/lib/markdown";
import { cn } from "@/lib/utils";

type DocEditorViewMode = "split" | "preview" | "edit";

export interface SafeMarkdownPreviewProps {
  markdown: string;
  emptyHint?: string;
  className?: string;
}

function renderInlineTokens(
  tokens: MarkdownInlineToken[],
  keyPrefix: string,
): React.ReactNode {
  return tokens.map((token, index) => {
    const key = `${keyPrefix}-${index}`;
    switch (token.type) {
      case "text":
        return <Fragment key={key}>{token.text}</Fragment>;
      case "code":
        return (
          <code
            key={key}
            className="rounded-xs border border-border-subtle bg-surface-panel px-1 py-0.5 font-mono text-code text-primary-ink"
          >
            {token.code}
          </code>
        );
      case "bold":
        return (
          <strong key={key} className="font-semibold text-foreground">
            {renderInlineTokens(token.children, `${key}-b`)}
          </strong>
        );
      case "italic":
        return (
          <em key={key} className="italic text-ink-secondary">
            {renderInlineTokens(token.children, `${key}-i`)}
          </em>
        );
      case "strike":
        return (
          <del key={key} className="text-muted-foreground line-through">
            {renderInlineTokens(token.children, `${key}-s`)}
          </del>
        );
      case "link":
        return (
          <a
            key={key}
            href={token.href}
            target="_blank"
            rel="noopener noreferrer"
            className="text-primary-ink underline underline-offset-3 hover:text-primary"
          >
            {renderInlineTokens(token.label, `${key}-l`)}
          </a>
        );
    }
  });
}

export function SafeMarkdownPreview({
  markdown,
  emptyHint = "尚未编写置顶说明。点击「编辑」或「分栏」记录长期上下文、关键链接或SOP。",
  className,
}: SafeMarkdownPreviewProps) {
  const blocks = useMemo(() => parseSafeMarkdownBlocks(markdown), [markdown]);

  if (blocks.length === 0) {
    return (
      <p className={cn("text-caption text-muted-foreground", className)}>
        {emptyHint}
      </p>
    );
  }

  return (
    <div className={cn("flex flex-col gap-2.5 text-body text-foreground", className)}>
      {blocks.map((block, blockIdx) => {
        const blockKey = `md-block-${blockIdx}`;

        if (block.type === "hr") {
          return <Separator key={blockKey} className="my-1" />;
        }

        if (block.type === "heading") {
          const inlineNodes = renderInlineTokens(
            tokenizeInlineMarkdown(block.text),
            blockKey,
          );
          if (block.level === 1) {
            return (
              <h3
                key={blockKey}
                className="border-b border-border-subtle pb-1 text-title-lg font-semibold text-foreground"
              >
                {inlineNodes}
              </h3>
            );
          }
          if (block.level === 2) {
            return (
              <h4
                key={blockKey}
                className="text-title font-semibold text-foreground"
              >
                {inlineNodes}
              </h4>
            );
          }
          if (block.level === 3) {
            return (
              <h5
                key={blockKey}
                className="text-body font-semibold text-foreground"
              >
                {inlineNodes}
              </h5>
            );
          }
          return (
            <h6
              key={blockKey}
              className="text-caption font-semibold text-ink-secondary"
            >
              {inlineNodes}
            </h6>
          );
        }

        if (block.type === "code_block") {
          return (
            <div key={blockKey} className="flex flex-col gap-1">
              {block.language && (
                <span className="font-mono text-micro text-muted-foreground">
                  {block.language}
                </span>
              )}
              <CodeWell
                code={block.code}
                copyValue={block.code}
                wrapLines
                className="bg-surface-canvas"
              />
            </div>
          );
        }

        if (block.type === "blockquote") {
          return (
            <blockquote
              key={blockKey}
              className="flex flex-col gap-1 rounded-xs border-l border-border-strong bg-surface-subtle/65 px-3 py-1.5 text-caption text-ink-secondary"
            >
              {block.lines.map((line, lineIdx) => (
                <p key={`${blockKey}-q-${lineIdx}`}>
                  {renderInlineTokens(
                    tokenizeInlineMarkdown(line),
                    `${blockKey}-q-${lineIdx}`,
                  )}
                </p>
              ))}
            </blockquote>
          );
        }

        if (block.type === "unordered_list") {
          return (
            <ul key={blockKey} className="flex flex-col gap-1 pl-1">
              {block.items.map((item, itemIdx) => (
                <li
                  key={`${blockKey}-ul-${itemIdx}`}
                  className="flex items-start gap-2 text-body text-foreground"
                >
                  {item.checked !== null ? (
                    item.checked ? (
                      <CheckSquareIcon
                        aria-hidden="true"
                        className="mt-0.5 size-3.5 shrink-0 text-status-ok"
                      />
                    ) : (
                      <SquareIcon
                        aria-hidden="true"
                        className="mt-0.5 size-3.5 shrink-0 text-ink-muted"
                      />
                    )
                  ) : (
                    <span
                      aria-hidden="true"
                      className="mt-2 size-1 shrink-0 rounded-xs bg-ink-muted"
                    />
                  )}
                  <span
                    className={cn(
                      "min-w-0 flex-1 break-words",
                      item.checked && "text-muted-foreground line-through",
                    )}
                  >
                    {renderInlineTokens(
                      tokenizeInlineMarkdown(item.text),
                      `${blockKey}-ul-${itemIdx}`,
                    )}
                  </span>
                </li>
              ))}
            </ul>
          );
        }

        if (block.type === "ordered_list") {
          return (
            <ol key={blockKey} className="flex flex-col gap-1 pl-1">
              {block.items.map((item, itemIdx) => (
                <li
                  key={`${blockKey}-ol-${itemIdx}`}
                  className="flex items-start gap-2 text-body text-foreground"
                >
                  <span className="mt-0.5 shrink-0 font-mono text-caption tabular-nums text-ink-muted">
                    {itemIdx + 1}.
                  </span>
                  <span className="min-w-0 flex-1 break-words">
                    {renderInlineTokens(
                      tokenizeInlineMarkdown(item.text),
                      `${blockKey}-ol-${itemIdx}`,
                    )}
                  </span>
                </li>
              ))}
            </ol>
          );
        }

        // paragraph
        return (
          <p
            key={blockKey}
            className="max-w-[72ch] break-words whitespace-pre-wrap text-body text-ink-secondary"
          >
            {block.lines.map((line, lineIdx) => (
              <Fragment key={`${blockKey}-p-${lineIdx}`}>
                {lineIdx > 0 && "\n"}
                {renderInlineTokens(
                  tokenizeInlineMarkdown(line),
                  `${blockKey}-p-${lineIdx}`,
                )}
              </Fragment>
            ))}
          </p>
        );
      })}
    </div>
  );
}

export interface MarkdownDocPanelProps {
  threadId: string;
  pinnedDoc: string;
  isSaving: boolean;
  onSavePinnedDoc: (nextDoc: string) => Promise<void>;
}

const VIEW_MODES: {
  value: DocEditorViewMode;
  label: string;
  icon: typeof Columns2Icon;
}[] = [
  { value: "split", label: "分栏", icon: Columns2Icon },
  { value: "preview", label: "预览", icon: EyeIcon },
  { value: "edit", label: "编辑", icon: PencilLineIcon },
];

export function MarkdownDocPanel({
  threadId,
  pinnedDoc,
  isSaving,
  onSavePinnedDoc,
}: MarkdownDocPanelProps) {
  const [draft, setDraft] = useState(pinnedDoc);
  const [viewMode, setViewMode] = useState<DocEditorViewMode>(() =>
    pinnedDoc.trim().length > 0 ? "preview" : "split",
  );

  // Sync draft when switching thread or when external append updates pinnedDoc cleanly
  useEffect(() => {
    setDraft(pinnedDoc);
  }, [threadId, pinnedDoc]);

  const isDirty = draft !== pinnedDoc;

  async function handleSave() {
    if (!isDirty || isSaving) {
      return;
    }
    await onSavePinnedDoc(draft);
  }

  function handleEditorKeyDown(
    event: React.KeyboardEvent<HTMLTextAreaElement>,
  ) {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
      event.preventDefault();
      void handleSave();
    }
  }

  return (
    <section
      aria-label="工作线置顶说明"
      className="flex flex-col gap-2.5 rounded-md border border-border-subtle bg-surface-sunken p-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <FileTextIcon aria-hidden="true" className="size-3.5 text-primary" />
          <h3 className="text-body font-semibold text-foreground">
            置顶说明 (Markdown)
          </h3>
          {isDirty ? (
            <Badge variant="warning">未保存更改</Badge>
          ) : (
            <Badge variant="outline">已同步</Badge>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <div
            role="group"
            aria-label="置顶说明视图模式"
            className="inline-flex h-6 items-center gap-0.5 rounded-xs border border-border-subtle bg-surface-panel p-0.5"
          >
            {VIEW_MODES.map((mode) => {
              const Icon = mode.icon;
              const active = viewMode === mode.value;
              return (
                <button
                  key={mode.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setViewMode(mode.value)}
                  className={cn(
                    "inline-flex h-5 items-center gap-1 rounded-xs px-1.5 text-micro font-medium transition-colors duration-150 outline-none focus-visible:ring-1 focus-visible:ring-ring",
                    active
                      ? "bg-surface-active text-foreground"
                      : "text-ink-muted hover:text-foreground",
                  )}
                >
                  <Icon aria-hidden="true" className="size-3" />
                  <span>{mode.label}</span>
                </button>
              );
            })}
          </div>

          {isDirty && (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  disabled={isSaving}
                  onClick={() => setDraft(pinnedDoc)}
                >
                  <RotateCcwIcon data-icon="inline-start" />
                  <span>放弃修改</span>
                </Button>
              </TooltipTrigger>
              <TooltipContent side="top">还原至上次已保存内容</TooltipContent>
            </Tooltip>
          )}

          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                type="button"
                variant={isDirty ? "default" : "outline"}
                size="xs"
                disabled={!isDirty || isSaving}
                onClick={() => void handleSave()}
              >
                <SaveIcon data-icon="inline-start" />
                <span>{isSaving ? "保存中..." : "保存说明"}</span>
              </Button>
            </TooltipTrigger>
            <TooltipContent side="top">
              <span>保存置顶 Markdown 说明</span>
              <Kbd>Ctrl + S</Kbd>
            </TooltipContent>
          </Tooltip>
        </div>
      </div>

      <div
        className={cn(
          "grid gap-3",
          viewMode === "split" ? "grid-cols-1 md:grid-cols-2" : "grid-cols-1",
        )}
      >
        {(viewMode === "edit" || viewMode === "split") && (
          <Textarea
            value={draft}
            onChange={(event) => setDraft(event.currentTarget.value)}
            onKeyDown={handleEditorKeyDown}
            rows={7}
            aria-label="置顶说明 Markdown 编辑区"
            placeholder="# 背景与关键信息&#10;- 核心仓库 / 文档链接&#10;- [ ] 长期注意事项"
            className="min-h-36 bg-surface-canvas font-mono text-code"
          />
        )}

        {(viewMode === "preview" || viewMode === "split") && (
          <div className="min-h-24 rounded-sm border border-border-subtle bg-surface-panel p-3">
            <SafeMarkdownPreview markdown={draft} />
          </div>
        )}
      </div>
    </section>
  );
}
