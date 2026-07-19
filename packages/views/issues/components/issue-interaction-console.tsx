"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bot, CircleStop, CornerDownLeft, Loader2, TerminalSquare, Wrench } from "lucide-react";
import { toast } from "sonner";
import { api, dispatchReasonCode } from "@multica/core/api";
import { taskMessagesOptions } from "@multica/core/chat/queries";
import { issueKeys } from "@multica/core/issues/queries";
import type { Agent, AgentTask } from "@multica/core/types/agent";
import type { TimelineItem } from "../../common/task-transcript/build-timeline";
import { buildTimeline } from "../../common/task-transcript/build-timeline";
import { useT } from "../../i18n";
import { Button } from "@multica/ui/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@multica/ui/components/ui/dialog";
import { Textarea } from "@multica/ui/components/ui/textarea";
import { cn } from "@multica/ui/lib/utils";

const ACTIVE_STATUSES = new Set<AgentTask["status"]>([
  "queued",
  "dispatched",
  "waiting_local_directory",
  "running",
]);

interface IssueInteractionConsoleProps {
  issueId: string;
  issueIdentifier: string;
  agent: Agent;
}

function taskOutput(task: AgentTask): string {
  if (typeof task.result === "string") return task.result;
  if (task.result && typeof task.result === "object" && "output" in task.result) {
    const output = (task.result as { output?: unknown }).output;
    return typeof output === "string" ? output : "";
  }
  return "";
}

function statusTone(status: AgentTask["status"]): string {
  switch (status) {
    case "completed":
      return "text-success";
    case "failed":
      return "text-destructive";
    case "cancelled":
      return "text-muted-foreground";
    case "running":
      return "text-info";
    default:
      return "text-warning";
  }
}

function LiveTurnOutput({ task, onActivity }: { task: AgentTask; onActivity: () => void }) {
  const { data: messages = [] } = useQuery(taskMessagesOptions(task.id));
  const items = useMemo(() => buildTimeline(messages), [messages]);

  useEffect(() => {
    onActivity();
  }, [messages.length, onActivity]);

  if (items.length === 0) {
    return (
      <div className="flex items-center gap-2 py-2 text-xs text-muted-foreground">
        <Loader2 className="size-3 animate-spin" />
        <span>...</span>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {items.map((item) => (
        <TerminalItem key={`${item.seq}-${item.type}`} item={item} />
      ))}
    </div>
  );
}

function TerminalItem({ item }: { item: TimelineItem }) {
  if (item.type === "tool_use") {
    return (
      <div className="rounded-md border border-border/60 bg-background/40 px-3 py-2 text-xs">
        <div className="flex items-center gap-1.5 font-medium text-muted-foreground">
          <Wrench className="size-3" />
          <span>{item.tool ?? "tool"}</span>
        </div>
        {item.input && Object.keys(item.input).length > 0 && (
          <pre className="mt-1 overflow-x-auto whitespace-pre-wrap break-words font-mono text-[11px] text-foreground/80">
            {JSON.stringify(item.input, null, 2)}
          </pre>
        )}
      </div>
    );
  }
  if (item.type === "tool_result") {
    return (
      <pre className="overflow-x-auto whitespace-pre-wrap break-words border-l-2 border-border pl-3 font-mono text-[11px] text-muted-foreground">
        {item.output ?? ""}
      </pre>
    );
  }
  if (item.type === "thinking") {
    return (
      <div className="whitespace-pre-wrap break-words text-xs italic text-muted-foreground">
        {item.content}
      </div>
    );
  }
  return (
    <div
      className={cn(
        "whitespace-pre-wrap break-words text-sm leading-6",
        item.type === "error" && "text-destructive",
      )}
    >
      {item.content}
    </div>
  );
}

function InteractionTurn({
  task,
  onStop,
  onActivity,
  stopping,
}: {
  task: AgentTask;
  onStop: (task: AgentTask) => void;
  onActivity: () => void;
  stopping: boolean;
}) {
  const { t } = useT("issues");
  const active = ACTIVE_STATUSES.has(task.status);
  const output = taskOutput(task);
  const statusLabel = (() => {
    switch (task.status) {
      case "queued": return t(($) => $.interaction.status.queued);
      case "dispatched": return t(($) => $.interaction.status.dispatched);
      case "waiting_local_directory": return t(($) => $.interaction.status.waiting_local_directory);
      case "running": return t(($) => $.interaction.status.running);
      case "completed": return t(($) => $.interaction.status.completed);
      case "failed": return t(($) => $.interaction.status.failed);
      case "cancelled": return t(($) => $.interaction.status.cancelled);
    }
  })();

  return (
    <div className="space-y-3">
      <div className="ml-auto max-w-[85%] rounded-xl rounded-br-sm bg-primary px-3 py-2 text-sm text-primary-foreground shadow-sm">
        <div className="whitespace-pre-wrap break-words">{task.interaction_prompt}</div>
      </div>

      <div className="flex max-w-[92%] items-start gap-2">
        <div className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-md border border-border bg-surface">
          <Bot className="size-3.5 text-muted-foreground" />
        </div>
        <div className="min-w-0 flex-1 rounded-xl rounded-tl-sm border border-border/70 bg-surface px-3 py-2 shadow-sm">
          <div className="mb-2 flex items-center gap-2 text-[11px]">
            <span className={cn("font-medium", statusTone(task.status))}>
              {statusLabel}
            </span>
            {active && (
              <button
                type="button"
                onClick={() => onStop(task)}
                disabled={stopping}
                className="ml-auto inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-destructive hover:bg-destructive/10 disabled:opacity-50"
              >
                {stopping ? <Loader2 className="size-3 animate-spin" /> : <CircleStop className="size-3" />}
                {t(($) => $.interaction.stop)}
              </button>
            )}
          </div>

          {active ? (
            task.status === "queued" ? (
              <p className="text-xs text-muted-foreground">{t(($) => $.interaction.queued_hint)}</p>
            ) : (
              <LiveTurnOutput task={task} onActivity={onActivity} />
            )
          ) : output ? (
            <div className="whitespace-pre-wrap break-words text-sm leading-6">{output}</div>
          ) : task.error ? (
            <div className="whitespace-pre-wrap break-words text-sm text-destructive">{task.error}</div>
          ) : (
            <p className="text-xs text-muted-foreground">{t(($) => $.interaction.no_output)}</p>
          )}
        </div>
      </div>
    </div>
  );
}

export function IssueInteractionConsole({
  issueId,
  issueIdentifier,
  agent,
}: IssueInteractionConsoleProps) {
  const { t } = useT("issues");
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [prompt, setPrompt] = useState("");
  const [stoppingTaskId, setStoppingTaskId] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  const { data: tasks = [] } = useQuery({
    queryKey: issueKeys.tasks(issueId),
    queryFn: () => api.listTasksByIssue(issueId),
    enabled: open,
    staleTime: 30_000,
  });
  const interactions = useMemo(
    () =>
      tasks
        .filter((task) => task.agent_id === agent.id && !!task.interaction_prompt)
        .toSorted((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime()),
    [tasks, agent.id],
  );

  const scrollToBottom = useCallback(() => {
    requestAnimationFrame(() => {
      if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    });
  }, []);

  const send = useMutation({
    mutationFn: (content: string) => api.startIssueInteraction(issueId, agent.id, content),
    onSuccess: (task) => {
      queryClient.setQueryData<AgentTask[]>(issueKeys.tasks(issueId), (old = []) => {
        if (old.some((item) => item.id === task.id)) return old;
        return [...old, task];
      });
      setPrompt("");
    },
    onError: (error) => {
      toast.error(
        dispatchReasonCode(error) === "invocation_not_allowed"
          ? t(($) => $.interaction.blocked)
          : t(($) => $.interaction.send_failed),
      );
    },
  });

  useEffect(() => {
    if (!open) return;
    scrollToBottom();
  }, [open, interactions.length, tasks, scrollToBottom]);

  const handleSend = () => {
    const content = prompt.trim();
    if (!content || send.isPending) return;
    send.mutate(content);
  };

  const handleStop = async (task: AgentTask) => {
    if (stoppingTaskId) return;
    setStoppingTaskId(task.id);
    try {
      await api.cancelTask(issueId, task.id);
      await queryClient.invalidateQueries({ queryKey: issueKeys.tasks(issueId) });
    } catch {
      toast.error(t(($) => $.execution_log.cancel_failed));
    } finally {
      setStoppingTaskId(null);
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label={t(($) => $.interaction.open)}
            title={t(($) => $.interaction.open)}
          />
        }
      >
        <TerminalSquare />
      </DialogTrigger>
      <DialogContent className="grid h-[min(760px,calc(100vh-2rem))] grid-rows-[auto_minmax(0,1fr)_auto] gap-0 overflow-hidden p-0 sm:max-w-4xl">
        <DialogHeader className="border-b border-border px-5 py-4 pr-12">
          <DialogTitle className="flex items-center gap-2">
            <TerminalSquare className="size-4" />
            {t(($) => $.interaction.title)}
          </DialogTitle>
          <DialogDescription>
            {t(($) => $.interaction.description, {
              issue: issueIdentifier,
              agent: agent.name,
            })}
          </DialogDescription>
        </DialogHeader>

        <div ref={scrollRef} className="min-h-0 overflow-y-auto bg-muted/20 px-5 py-5">
          {interactions.length === 0 ? (
            <div className="flex h-full min-h-48 flex-col items-center justify-center gap-2 text-center text-muted-foreground">
              <TerminalSquare className="size-8 opacity-40" />
              <p className="text-sm">{t(($) => $.interaction.empty)}</p>
              <p className="max-w-md text-xs">{t(($) => $.interaction.continuity_hint)}</p>
            </div>
          ) : (
            <div className="mx-auto max-w-3xl space-y-6">
              {interactions.map((task) => (
                <InteractionTurn
                  key={task.id}
                  task={task}
                  onStop={handleStop}
                  onActivity={scrollToBottom}
                  stopping={stoppingTaskId === task.id}
                />
              ))}
            </div>
          )}
        </div>

        <div className="border-t border-border bg-surface-raised p-4">
          <div className="mx-auto max-w-3xl">
            <div className="relative">
              <Textarea
                value={prompt}
                onChange={(event) => setPrompt(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey) {
                    event.preventDefault();
                    handleSend();
                  }
                }}
                maxLength={32_000}
                placeholder={t(($) => $.interaction.placeholder, { agent: agent.name })}
                className="max-h-36 min-h-20 resize-none pr-12 font-mono text-sm"
              />
              <Button
                type="button"
                size="icon-sm"
                onClick={handleSend}
                disabled={!prompt.trim() || send.isPending}
                aria-label={t(($) => $.interaction.send)}
                className="absolute bottom-2 right-2"
              >
                {send.isPending ? <Loader2 className="animate-spin" /> : <CornerDownLeft />}
              </Button>
            </div>
            <p className="mt-1.5 text-[11px] text-muted-foreground">
              {t(($) => $.interaction.input_hint)}
            </p>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
