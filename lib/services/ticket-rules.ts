import { conflict, validationError } from "@/lib/api/errors";
import { fromUnixDate, requireUnixDate } from "@/lib/api/schemas";
import { findProjectMembership } from "@/lib/auth/membership";
import type { AppDatabase } from "@/lib/db/client";
import { todayIsoDate } from "@/lib/task/dates";
import { listChecklistForTask } from "@/lib/repositories/support-repository";
import { updateTask } from "@/lib/repositories/task-repository";
import {
  buildTicketCompletionSnapshot,
  suggestReopenStatus,
  type TicketCompletionSnapshot,
} from "@/lib/task/completion";

export function resolveDueDate(value: string | undefined, fallback: string) {
  return value ?? fallback;
}

export function assertTaskDueWithinTicket(
  taskDueDate: string,
  ticketDueDate: string,
) {
  if (taskDueDate > ticketDueDate) {
    throw validationError(
      "Task due date cannot be after the ticket due date.",
      [
        {
          field: "dueDate",
          message: "Task due date cannot be after the ticket due date.",
        },
      ],
    );
  }
}

export async function requireProjectAssignee(
  db: AppDatabase,
  projectId: string,
  assigneeId: string,
) {
  const membership = await findProjectMembership(db, assigneeId, projectId);
  if (!membership) {
    throw validationError("Assignee must be a project member.", [
      { field: "assigneeId", message: "Assignee must be a project member." },
    ]);
  }
}

export async function assertTicketDueDateFitsTasks(
  db: AppDatabase,
  ticketId: string,
  nextDueDate: string,
) {
  const items = await listChecklistForTask(db, ticketId);
  const overflowing = items.filter((item) => {
    const taskDue = fromUnixDate(item.dueDate);
    return taskDue !== null && taskDue > nextDueDate;
  });

  if (overflowing.length > 0) {
    throw conflict(
      "Some tasks are due after the new ticket due date. Update those tasks first.",
    );
  }
}

export async function reconcileTicketAfterTaskChange(
  db: AppDatabase,
  ticket: {
    id: string;
    status: string;
    statusBeforeDone: string | null;
    completedAt: number | null;
  },
): Promise<TicketCompletionSnapshot> {
  const items = await listChecklistForTask(db, ticket.id);
  const completedCount = items.filter((item) => Boolean(item.completed)).length;
  const snapshot = buildTicketCompletionSnapshot({
    id: ticket.id,
    status: ticket.status,
    completedCount,
    totalCount: items.length,
  });

  if (ticket.status === "done" && !snapshot.allComplete) {
    const nextStatus = suggestReopenStatus(completedCount);
    const updated = await updateTask(db, ticket.id, {
      status: nextStatus,
      statusBeforeDone: null,
      completedAt: null,
    });
    return buildTicketCompletionSnapshot({
      id: ticket.id,
      status: updated?.status ?? nextStatus,
      completedCount,
      totalCount: items.length,
    });
  }

  return snapshot;
}

export function parseRequiredDueDate(
  value: string | undefined,
  fallback?: string,
) {
  const resolved = value ?? fallback ?? todayIsoDate();
  return {
    iso: resolved,
    unix: requireUnixDate(resolved),
  };
}
