"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import {
  toggleChecklistItemAction,
  updateTicketStatusAction,
} from "@/features/task/actions";
import {
  TicketCompletionDialog,
  type TicketCompletionDialogState,
} from "@/features/task/components/ticket-completion-dialog";
import { cn } from "@/lib/utils";

interface DashboardTaskListProps {
  tasks: Array<{
    id: string;
    ticketId: string;
    title: string;
    ticketTitle: string;
    projectId: string;
    projectName: string;
    dueDate: string | null;
  }>;
  empty: string;
  dash: string;
  danger?: boolean;
}

export function DashboardTaskList({
  tasks,
  empty,
  dash,
  danger,
}: DashboardTaskListProps) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [dialog, setDialog] = useState<TicketCompletionDialogState>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [activeTicket, setActiveTicket] = useState<{
    projectId: string;
    ticketId: string;
  } | null>(null);

  return (
    <>
      {tasks.length === 0 ? (
        <p className="text-sm text-zinc-500">{empty}</p>
      ) : (
        <ul className="divide-y divide-zinc-800/80">
          {tasks.map((task) => (
            <li
              key={task.id}
              className="flex items-start justify-between gap-3 py-3 first:pt-0 last:pb-0"
            >
              <div className="flex min-w-0 items-start gap-2">
                <input
                  type="checkbox"
                  disabled={isPending}
                  aria-label={task.title}
                  className="mt-1 size-4 rounded border-zinc-700"
                  onChange={(event) => {
                    if (!event.target.checked) {
                      return;
                    }
                    startTransition(async () => {
                      const result = await toggleChecklistItemAction({
                        projectId: task.projectId,
                        taskId: task.ticketId,
                        checklistId: task.id,
                        completed: true,
                      });
                      if (result.status === "error") {
                        setActionError(
                          result.message ?? "Could not update the task.",
                        );
                        return;
                      }
                      setActionError(null);
                      if (result.ticket?.prompt) {
                        setActiveTicket({
                          projectId: task.projectId,
                          ticketId: task.ticketId,
                        });
                        setDialog({ kind: result.ticket.prompt });
                      }
                      router.refresh();
                    });
                  }}
                />
                <div className="min-w-0">
                  <Link
                    href={`/projects/${task.projectId}/tasks/${task.ticketId}`}
                    className="truncate text-sm text-zinc-100 hover:underline"
                  >
                    {task.title}
                  </Link>
                  <p className="mt-0.5 text-xs text-zinc-500">
                    {task.ticketTitle} · {task.projectName}
                  </p>
                </div>
              </div>
              <span
                className={cn(
                  "shrink-0 text-[11px] tabular-nums",
                  danger ? "text-rose-400" : "text-zinc-500",
                )}
              >
                {task.dueDate?.slice(0, 10) ?? dash}
              </span>
            </li>
          ))}
        </ul>
      )}
      {actionError ? (
        <p className="mt-2 text-sm text-rose-400" role="alert">
          {actionError}
        </p>
      ) : null}
      <TicketCompletionDialog
        state={dialog}
        pending={isPending}
        onDismiss={() => {
          setDialog(null);
          setActiveTicket(null);
        }}
        onConfirmReopen={() => undefined}
        onChooseStatus={(status) => {
          if (!activeTicket) {
            return;
          }
          startTransition(async () => {
            const result = await updateTicketStatusAction({
              projectId: activeTicket.projectId,
              taskId: activeTicket.ticketId,
              status,
            });
            if (result.status === "error") {
              setActionError(result.message ?? "Could not update the ticket.");
              return;
            }
            setActionError(null);
            setDialog(null);
            setActiveTicket(null);
            router.refresh();
          });
        }}
      />
    </>
  );
}
