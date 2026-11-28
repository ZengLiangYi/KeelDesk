import { useEffect, useMemo, useState } from "react";
import { FilePlus2Icon, ListPlusIcon } from "lucide-react";
import type {
  AppendNoteToThreadDocRequest,
  ConvertNoteToTaskRequest,
  Note,
  TaskStatus,
  Thread,
} from "@keeldesk/workline-client";
import { Button } from "@/components/ui/button";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  deriveTaskTitleFromNote,
  sortThreadsForAssignment,
  threadModeLabel,
  threadScopeLabel,
} from "@/lib/workline-helpers";

export interface ConvertNoteToTaskDialogProps {
  note: Note | null;
  threads: Thread[];
  onClose: () => void;
  onConfirmConvert: (
    noteId: string,
    input: ConvertNoteToTaskRequest,
  ) => Promise<void>;
}

export function ConvertNoteToTaskDialog({
  note,
  threads,
  onClose,
  onConfirmConvert,
}: ConvertNoteToTaskDialogProps) {
  const assignableThreads = useMemo(
    () => sortThreadsForAssignment(threads),
    [threads],
  );

  const [threadId, setThreadId] = useState("");
  const [title, setTitle] = useState("");
  const [status, setStatus] = useState<TaskStatus>("doing");
  const [waitingNote, setWaitingNote] = useState("");
  const [archiveNote, setArchiveNote] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (!note) {
      return;
    }
    const preferredThread =
      (note.thread_id &&
        assignableThreads.find((item) => item.id === note.thread_id)?.id) ||
      assignableThreads[0]?.id ||
      "";
    setThreadId(preferredThread);
    setTitle(deriveTaskTitleFromNote(note.content));
    setStatus("doing");
    setWaitingNote("");
    setArchiveNote(true);
  }, [note, assignableThreads]);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!note || !threadId) {
      return;
    }
    setIsSubmitting(true);
    try {
      await onConfirmConvert(note.id, {
        thread_id: threadId,
        title: title.trim() || undefined,
        status,
        waiting_note:
          status === "waiting" && waitingNote.trim()
            ? waitingNote.trim()
            : undefined,
        archive_note: archiveNote,
      });
      onClose();
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Dialog open={note !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ListPlusIcon aria-hidden="true" className="size-4 text-primary" />
            <span>将随手记转为工作线任务</span>
          </DialogTitle>
          <DialogDescription>
            服务端将在同一事务内创建目标任务并按需归档原随手记，避免重复遗留。
          </DialogDescription>
        </DialogHeader>

        {assignableThreads.length === 0 ? (
          <div className="rounded-md border border-border-subtle bg-surface-sunken p-3 text-caption text-muted-foreground">
            当前尚无可用工作线，请先在「工作线」视图新建至少一条工作线后再转换任务。
          </div>
        ) : (
          <form
            onSubmit={(event) => void handleSubmit(event)}
            className="flex flex-col gap-3"
          >
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="convert-note-thread">归属工作线</Label>
              <Select value={threadId} onValueChange={setThreadId}>
                <SelectTrigger id="convert-note-thread" className="w-full">
                  <SelectValue placeholder="选择目标工作线" />
                </SelectTrigger>
                <SelectContent>
                  {assignableThreads.map((item) => (
                    <SelectItem key={item.id} value={item.id}>
                      {threadScopeLabel(item.scope)} · {item.name}（
                      {threadModeLabel(item.mode)}）
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="convert-note-title">任务标题</Label>
              <Input
                id="convert-note-title"
                value={title}
                onChange={(event) => setTitle(event.currentTarget.value)}
                placeholder="输入任务标题..."
                required
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="convert-note-status">初始状态</Label>
              <Select
                value={status}
                onValueChange={(val) => setStatus(val as TaskStatus)}
              >
                <SelectTrigger id="convert-note-status" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="doing">进行中 (doing)</SelectItem>
                  <SelectItem value="todo">待办队列 (todo)</SelectItem>
                  <SelectItem value="waiting">等反馈 (waiting)</SelectItem>
                </SelectContent>
              </Select>
            </div>

            {status === "waiting" && (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="convert-note-waiting">等谁反馈说明</Label>
                <Input
                  id="convert-note-waiting"
                  value={waitingNote}
                  onChange={(event) => setWaitingNote(event.currentTarget.value)}
                  placeholder="例如：等法务确认合同条款..."
                />
              </div>
            )}

            <label className="flex cursor-pointer items-center gap-2 pt-0.5 text-caption text-ink-secondary">
              <Checkbox
                checked={archiveNote}
                onCheckedChange={(checked) => setArchiveNote(checked === true)}
              />
              <span>转换成功后自动归档原随手记</span>
            </label>

            <DialogFooter className="pt-1">
              <Button
                type="button"
                variant="outline"
                disabled={isSubmitting}
                onClick={onClose}
              >
                取消
              </Button>
              <Button
                type="submit"
                disabled={isSubmitting || !threadId || !title.trim()}
              >
                {isSubmitting ? "转换中..." : "确认转为任务"}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

export interface AppendNoteToDocDialogProps {
  note: Note | null;
  threads: Thread[];
  onClose: () => void;
  onConfirmAppend: (
    noteId: string,
    input: AppendNoteToThreadDocRequest,
  ) => Promise<void>;
}

export function AppendNoteToDocDialog({
  note,
  threads,
  onClose,
  onConfirmAppend,
}: AppendNoteToDocDialogProps) {
  const assignableThreads = useMemo(
    () => sortThreadsForAssignment(threads),
    [threads],
  );

  const [threadId, setThreadId] = useState("");
  const [heading, setHeading] = useState("");
  const [archiveNote, setArchiveNote] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (!note) {
      return;
    }
    const preferredThread =
      (note.thread_id &&
        assignableThreads.find((item) => item.id === note.thread_id)?.id) ||
      assignableThreads[0]?.id ||
      "";
    setThreadId(preferredThread);
    setHeading("");
    setArchiveNote(true);
  }, [note, assignableThreads]);

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!note || !threadId) {
      return;
    }
    setIsSubmitting(true);
    try {
      await onConfirmAppend(note.id, {
        thread_id: threadId,
        heading: heading.trim() || undefined,
        archive_note: archiveNote,
      });
      onClose();
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Dialog open={note !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FilePlus2Icon aria-hidden="true" className="size-4 text-primary" />
            <span>追加至工作线置顶说明</span>
          </DialogTitle>
          <DialogDescription>
            将随手记正文追加到目标工作线的 Markdown 置顶说明末尾，并在同一事务内按需归档原记录。
          </DialogDescription>
        </DialogHeader>

        {assignableThreads.length === 0 ? (
          <div className="rounded-md border border-border-subtle bg-surface-sunken p-3 text-caption text-muted-foreground">
            当前尚无可用工作线，请先新建工作线后再追加说明。
          </div>
        ) : (
          <form
            onSubmit={(event) => void handleSubmit(event)}
            className="flex flex-col gap-3"
          >
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="append-doc-thread">目标工作线</Label>
              <Select value={threadId} onValueChange={setThreadId}>
                <SelectTrigger id="append-doc-thread" className="w-full">
                  <SelectValue placeholder="选择目标工作线" />
                </SelectTrigger>
                <SelectContent>
                  {assignableThreads.map((item) => (
                    <SelectItem key={item.id} value={item.id}>
                      {threadScopeLabel(item.scope)} · {item.name}（
                      {threadModeLabel(item.mode)}）
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="append-doc-heading">
                可选 Markdown 小节标题
              </Label>
              <Input
                id="append-doc-heading"
                value={heading}
                onChange={(event) => setHeading(event.currentTarget.value)}
                placeholder="留空直接追加正文，或输入小节标题如：会议纪要补充"
              />
            </div>

            {note && (
              <div className="max-h-28 overflow-y-auto rounded-md border border-border-subtle bg-surface-sunken px-3 py-2 text-caption whitespace-pre-wrap text-ink-secondary">
                {note.content}
              </div>
            )}

            <label className="flex cursor-pointer items-center gap-2 pt-0.5 text-caption text-ink-secondary">
              <Checkbox
                checked={archiveNote}
                onCheckedChange={(checked) => setArchiveNote(checked === true)}
              />
              <span>追加成功后自动归档原随手记</span>
            </label>

            <DialogFooter className="pt-1">
              <Button
                type="button"
                variant="outline"
                disabled={isSubmitting}
                onClick={onClose}
              >
                取消
              </Button>
              <Button type="submit" disabled={isSubmitting || !threadId}>
                {isSubmitting ? "追加中..." : "确认追加至说明"}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
