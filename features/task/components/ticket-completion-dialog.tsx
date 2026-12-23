"use client";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogDescription,
  DialogPopup,
  DialogTitle,
} from "@/components/ui/dialog";
import { useI18n } from "@/components/providers/locale-provider";
import type {
  TicketClosePrompt,
  TicketReopenStatus,
} from "@/lib/task/completion";

export type TicketCompletionDialogState =
  | { kind: TicketClosePrompt }
  | { kind: "confirm_reopen"; reopenStatus: TicketReopenStatus }
  | null;

interface TicketCompletionDialogProps {
  state: TicketCompletionDialogState;
  pending?: boolean;
  onChooseStatus: (status: "review" | "done") => void;
  onConfirmReopen: () => void;
  onDismiss: () => void;
}

export function TicketCompletionDialog({
  state,
  pending = false,
  onChooseStatus,
  onConfirmReopen,
  onDismiss,
}: TicketCompletionDialogProps) {
  const { t } = useI18n();
  const reopen = state?.kind === "confirm_reopen" ? state : null;
  const closePrompt =
    state?.kind === "choose_close" || state?.kind === "confirm_done"
      ? state.kind
      : null;

  return (
    <Dialog
      open={state !== null}
      onOpenChange={(open) => {
        if (!open) {
          onDismiss();
        }
      }}
    >
      {state ? (
        <DialogPopup>
          <DialogTitle>
            {reopen
              ? reopen.reopenStatus === "todo"
                ? t.task.reopenTodoTitle
                : t.task.reopenInProgressTitle
              : t.task.allTasksCompleteTitle}
          </DialogTitle>
          <DialogDescription>
            {reopen
              ? reopen.reopenStatus === "todo"
                ? t.task.reopenTodoBody
                : t.task.reopenInProgressBody
              : closePrompt === "confirm_done"
                ? t.task.allTasksCompleteReviewBody
                : t.task.allTasksCompleteBody}
          </DialogDescription>
          <div className="mt-5 flex flex-wrap justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={pending}
              onClick={onDismiss}
            >
              {reopen ? t.common.cancel : t.task.later}
            </Button>
            {reopen ? (
              <Button
                type="button"
                disabled={pending}
                onClick={onConfirmReopen}
              >
                {t.task.confirmReopen}
              </Button>
            ) : (
              <>
                {closePrompt === "choose_close" ? (
                  <Button
                    type="button"
                    variant="secondary"
                    disabled={pending}
                    onClick={() => onChooseStatus("review")}
                  >
                    {t.task.moveToReview}
                  </Button>
                ) : null}
                <Button
                  type="button"
                  disabled={pending}
                  onClick={() => onChooseStatus("done")}
                >
                  {t.task.moveToDone}
                </Button>
              </>
            )}
          </div>
        </DialogPopup>
      ) : null}
    </Dialog>
  );
}
