"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useI18n } from "@/components/providers/locale-provider";
import {
  addChecklistItemAction,
  removeChecklistItemAction,
  toggleChecklistItemAction,
  updateChecklistItemAction,
  updateTicketStatusAction,
  type TaskActionState,
} from "@/features/task/actions";
import { ChecklistAddForm } from "@/features/task/components/checklist-add-form";
import { ChecklistItemRow } from "@/features/task/components/checklist-item-row";
import {
  TicketCompletionDialog,
  type TicketCompletionDialogState,
} from "@/features/task/components/ticket-completion-dialog";
import type { BoardMember } from "@/features/task/types";
import {
  suggestReopenStatus,
  type TicketCompletionSnapshot,
} from "@/lib/task/completion";

const initialState: TaskActionState = { status: "idle" };

interface ChecklistItemView {
  id: string;
  title: string;
  completed: boolean;
  assigneeId: string;
  dueDate: string | null;
}

interface ChecklistSectionProps {
  projectId: string;
  taskId: string;
  ticketStatus: string;
  ticketDueDate: string | null;
  currentUserId: string;
  members: BoardMember[];
  items: ChecklistItemView[];
  canEdit?: boolean;
}

export function ChecklistSection({
  projectId,
  taskId,
  ticketStatus,
  ticketDueDate,
  currentUserId,
  members,
  items,
  canEdit = true,
}: ChecklistSectionProps) {
  const { t } = useI18n();
  const router = useRouter();
  const formRef = useRef<HTMLFormElement>(null);
  const [isPending, startTransition] = useTransition();
  const [dialog, setDialog] = useState<TicketCompletionDialogState>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [pendingUncompleteId, setPendingUncompleteId] = useState<string | null>(
    null,
  );
  const [pendingAdd, setPendingAdd] = useState<FormData | null>(null);

  const completedCount = items.filter((item) => item.completed).length;
  const allComplete = items.length > 0 && completedCount === items.length;
  const defaultDue = ticketDueDate?.slice(0, 10) ?? "";

  function openClosePrompt(ticket: TicketCompletionSnapshot | undefined) {
    if (ticket?.prompt) {
      setDialog({ kind: ticket.prompt });
    }
  }

  function requestUncomplete(checklistId: string) {
    if (allComplete) {
      setPendingUncompleteId(checklistId);
      setDialog({
        kind: "confirm_reopen",
        reopenStatus: suggestReopenStatus(completedCount - 1),
      });
      return;
    }

    startTransition(async () => {
      const result = await toggleChecklistItemAction({
        projectId,
        taskId,
        checklistId,
        completed: false,
      });
      if (result.status === "error") {
        setActionError(result.message ?? "Could not update the task.");
        return;
      }
      setActionError(null);
      router.refresh();
    });
  }

  return (
    <section className="rounded-2xl border border-zinc-800/80 bg-zinc-900/40 p-5">
      <div className="mb-4 flex items-center justify-between gap-2">
        <h2 className="text-sm font-medium text-zinc-200">
          {t.task.checklist}
        </h2>
        <p className="text-xs tabular-nums text-zinc-500">
          {completedCount}/{items.length}
        </p>
      </div>

      {items.length === 0 ? (
        <p className="mb-4 text-sm text-zinc-500">{t.task.noChecklist}</p>
      ) : (
        <ul className="mb-4 space-y-2">
          {items.map((item) => (
            <ChecklistItemRow
              key={item.id}
              item={item}
              members={members}
              defaultDue={defaultDue}
              canEdit={canEdit}
              canRemove={items.length > 1}
              disabled={isPending}
              onComplete={() => {
                startTransition(async () => {
                  const result = await toggleChecklistItemAction({
                    projectId,
                    taskId,
                    checklistId: item.id,
                    completed: true,
                  });
                  if (result.status === "error") {
                    setActionError(
                      result.message ?? "Could not update the task.",
                    );
                    return;
                  }
                  setActionError(null);
                  openClosePrompt(result.ticket);
                  router.refresh();
                });
              }}
              onUncomplete={() => requestUncomplete(item.id)}
              onRemove={() => {
                startTransition(async () => {
                  const result = await removeChecklistItemAction({
                    projectId,
                    taskId,
                    checklistId: item.id,
                  });
                  if (result.status === "error") {
                    setActionError(
                      result.message ?? "Could not remove the task.",
                    );
                    return;
                  }
                  setActionError(null);
                  openClosePrompt(result.ticket);
                  router.refresh();
                });
              }}
              onAssigneeChange={(assigneeId) => {
                startTransition(async () => {
                  await updateChecklistItemAction({
                    projectId,
                    taskId,
                    checklistId: item.id,
                    assigneeId,
                  });
                  router.refresh();
                });
              }}
              onDueDateChange={(dueDate) => {
                startTransition(async () => {
                  await updateChecklistItemAction({
                    projectId,
                    taskId,
                    checklistId: item.id,
                    dueDate,
                  });
                  router.refresh();
                });
              }}
            />
          ))}
        </ul>
      )}

      {canEdit ? (
        <ChecklistAddForm
          formRef={formRef}
          currentUserId={currentUserId}
          members={members}
          defaultDue={defaultDue}
          pending={isPending}
          onSubmit={(event) => {
            event.preventDefault();
            const formData = new FormData(event.currentTarget);
            if (allComplete) {
              setPendingAdd(formData);
              setDialog({
                kind: "confirm_reopen",
                reopenStatus: suggestReopenStatus(completedCount),
              });
              return;
            }
            startTransition(async () => {
              const result = await addChecklistItemAction(
                projectId,
                taskId,
                initialState,
                formData,
              );
              if (result.status === "error") {
                setActionError(result.message ?? "Could not add the task.");
                return;
              }
              setActionError(null);
              formRef.current?.reset();
              openClosePrompt(result.ticket);
              router.refresh();
            });
          }}
        />
      ) : null}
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
          setPendingUncompleteId(null);
          setPendingAdd(null);
        }}
        onChooseStatus={(status) => {
          startTransition(async () => {
            const result = await updateTicketStatusAction({
              projectId,
              taskId,
              status,
            });
            if (result.status === "error") {
              setActionError(result.message ?? "Could not update the ticket.");
              return;
            }
            setActionError(null);
            setDialog(null);
            router.refresh();
          });
        }}
        onConfirmReopen={() => {
          startTransition(async () => {
            if (pendingUncompleteId) {
              const result = await toggleChecklistItemAction({
                projectId,
                taskId,
                checklistId: pendingUncompleteId,
                completed: false,
              });
              if (result.status === "error") {
                setActionError(result.message ?? "Could not update the task.");
                return;
              }
            }
            if (pendingAdd) {
              const result = await addChecklistItemAction(
                projectId,
                taskId,
                initialState,
                pendingAdd,
              );
              if (result.status === "error") {
                setActionError(result.message ?? "Could not add the task.");
                return;
              }
              formRef.current?.reset();
            }
            const reopenStatus =
              dialog?.kind === "confirm_reopen"
                ? dialog.reopenStatus
                : suggestReopenStatus(completedCount);
            if (ticketStatus !== reopenStatus) {
              const result = await updateTicketStatusAction({
                projectId,
                taskId,
                status: reopenStatus,
              });
              if (result.status === "error") {
                setActionError(
                  result.message ?? "Could not update the ticket.",
                );
                return;
              }
            }
            setActionError(null);
            setPendingUncompleteId(null);
            setPendingAdd(null);
            setDialog(null);
            router.refresh();
          });
        }}
      />
    </section>
  );
}
