import {
  conflict,
  forbidden,
  notFound,
  validationError,
} from "@/lib/api/errors";
import { fromUnixDate, requireUnixDate } from "@/lib/api/schemas";
import { findProjectMembership } from "@/lib/auth/membership";
import {
  requireProjectWriteAccess,
  resolveProjectAccess,
} from "@/lib/auth/project-access";
import { hasMinimumRole, type MembershipRole } from "@/lib/auth/roles";
import type { AppDatabase } from "@/lib/db/client";
import { findProjectById } from "@/lib/repositories/project-repository";
import {
  archiveTask,
  createActivity,
  createTask,
  findTaskById,
  getNextTaskPosition,
  listTasksForProject,
  updateTask,
  type ListTasksQuery,
} from "@/lib/repositories/task-repository";
import {
  countChecklistForTask,
  createChecklistItem,
  createComment,
  deleteChecklistItem,
  findChecklistItemById,
  findCommentById,
  listChecklistForTask,
  listCommentsForTask,
  softDeleteComment,
  updateChecklistItem,
  updateComment,
} from "@/lib/repositories/support-repository";
import {
  assertTaskDueWithinTicket,
  assertTicketDueDateFitsTasks,
  parseRequiredDueDate,
  requireProjectAssignee,
  reconcileTicketAfterTaskChange,
} from "@/lib/services/ticket-rules";

function asRole(role: string): MembershipRole {
  return role as MembershipRole;
}

async function requireProjectAccess(
  db: AppDatabase,
  userId: string,
  projectId: string,
  minimumRole: MembershipRole = "viewer",
) {
  if (minimumRole === "viewer") {
    await resolveProjectAccess(db, userId, projectId);
    return;
  }
  await requireProjectWriteAccess(db, userId, projectId, minimumRole);
}

async function requireTaskAccess(
  db: AppDatabase,
  userId: string,
  taskId: string,
  minimumRole: MembershipRole = "viewer",
) {
  const task = await findTaskById(db, taskId);
  if (!task || task.archivedAt) {
    throw notFound("Task not found");
  }
  await requireProjectAccess(db, userId, task.projectId, minimumRole);
  return task;
}

function serializeTicket(
  task: NonNullable<Awaited<ReturnType<typeof findTaskById>>>,
) {
  return {
    id: task.id,
    title: task.title,
    description: task.description,
    status: task.status,
    priority: task.priority,
    projectId: task.projectId,
    assigneeId: task.assigneeId,
    reporterId: task.reporterId,
    dueDate: fromUnixDate(task.dueDate),
    position: task.position,
    completedAt: task.completedAt,
    updatedAt: task.updatedAt,
  };
}

function serializeWorkTask(
  item: NonNullable<Awaited<ReturnType<typeof findChecklistItemById>>>,
) {
  return {
    id: item.id,
    title: item.title,
    completed: Boolean(item.completed),
    assigneeId: item.assigneeId,
    dueDate: fromUnixDate(item.dueDate),
    position: item.position,
  };
}

async function assertCanMarkDone(
  db: AppDatabase,
  ticketId: string,
  nextStatus: string | undefined,
) {
  if (nextStatus !== "done") {
    return;
  }
  const items = await listChecklistForTask(db, ticketId);
  if (items.some((item) => !item.completed)) {
    throw conflict("Complete every task before moving this ticket to Done.");
  }
}

export async function getTasksForProject(
  db: AppDatabase,
  userId: string,
  projectId: string,
  query: ListTasksQuery,
) {
  await requireProjectAccess(db, userId, projectId);
  const rows = await listTasksForProject(db, projectId, query);
  return rows.map(serializeTicket);
}

export async function createTaskForProject(
  db: AppDatabase,
  userId: string,
  projectId: string,
  input: {
    title: string;
    description?: string | null;
    status?: string;
    priority?: string;
    dueDate?: string;
    firstTask?: {
      title?: string;
      assigneeId?: string;
      dueDate?: string;
    };
  },
) {
  await requireProjectAccess(db, userId, projectId, "member");
  const project = await findProjectById(db, projectId);
  if (!project) {
    throw notFound("Project not found");
  }

  const ticketDue = parseRequiredDueDate(input.dueDate);
  const firstTaskDue = parseRequiredDueDate(
    input.firstTask?.dueDate,
    ticketDue.iso,
  );
  assertTaskDueWithinTicket(firstTaskDue.iso, ticketDue.iso);

  const firstAssigneeId = input.firstTask?.assigneeId ?? userId;
  await requireProjectAssignee(db, projectId, firstAssigneeId);

  const status = input.status ?? "todo";
  if (status === "done") {
    throw conflict("Create the ticket first, then complete its tasks.");
  }

  const position = await getNextTaskPosition(db, projectId, status);
  const task = await createTask(db, {
    projectId,
    title: input.title,
    description: input.description,
    status,
    priority: input.priority ?? "medium",
    assigneeId: null,
    reporterId: userId,
    dueDate: ticketDue.unix,
    position,
  });

  if (!task) {
    throw notFound("Task not found");
  }

  await createChecklistItem(db, {
    taskId: task.id,
    title: input.firstTask?.title ?? input.title,
    assigneeId: firstAssigneeId,
    dueDate: firstTaskDue.unix,
    position: 1,
  });

  await createActivity(db, {
    workspaceId: project.workspaceId,
    projectId,
    taskId: task.id,
    userId,
    action: "task_created",
    metadata: { title: input.title },
  });

  return serializeTicket(task);
}

export async function getTaskDetail(
  db: AppDatabase,
  userId: string,
  taskId: string,
) {
  const task = await requireTaskAccess(db, userId, taskId);
  const [checklist, comments] = await Promise.all([
    listChecklistForTask(db, taskId),
    listCommentsForTask(db, taskId),
  ]);

  return {
    ...serializeTicket(task),
    checklist: checklist.map((item) => serializeWorkTask(item)),
    comments: comments.map((item) => ({
      id: item.id,
      content: item.content,
      authorId: item.authorId,
      authorName: item.authorName,
      authorImage: item.authorImage,
      createdAt: item.createdAt,
    })),
  };
}

export async function updateTaskForUser(
  db: AppDatabase,
  userId: string,
  taskId: string,
  input: Partial<{
    title: string;
    description: string | null;
    status: string;
    priority: string;
    dueDate: string;
  }>,
) {
  const existing = await requireTaskAccess(db, userId, taskId, "member");
  const project = await findProjectById(db, existing.projectId);
  if (!project) {
    throw notFound("Project not found");
  }

  const nextDueIso =
    input.dueDate ?? fromUnixDate(existing.dueDate) ?? undefined;
  if (!nextDueIso) {
    throw validationError("Ticket due date is required.");
  }
  if (input.dueDate) {
    await assertTicketDueDateFitsTasks(db, taskId, input.dueDate);
  }

  await assertCanMarkDone(db, taskId, input.status);

  const nextStatus = input.status ?? existing.status;
  const enteringDone = nextStatus === "done" && existing.status !== "done";
  const leavingDone = nextStatus !== "done" && existing.status === "done";

  const updated = await updateTask(db, taskId, {
    title: input.title,
    description: input.description,
    status: input.status,
    priority: input.priority,
    dueDate: requireUnixDate(nextDueIso),
    statusBeforeDone: enteringDone
      ? existing.status
      : leavingDone
        ? null
        : undefined,
    completedAt:
      input.status === undefined
        ? undefined
        : input.status === "done"
          ? (existing.completedAt ?? Math.floor(Date.now() / 1000))
          : null,
  });

  if (!updated) {
    throw notFound("Task not found");
  }

  if (input.status && input.status !== existing.status) {
    await createActivity(db, {
      workspaceId: project.workspaceId,
      projectId: existing.projectId,
      taskId,
      userId,
      action: "task_status_changed",
      metadata: { from: existing.status, to: input.status },
    });
  }

  return serializeTicket(updated);
}

export async function deleteTaskForUser(
  db: AppDatabase,
  userId: string,
  taskId: string,
) {
  await requireTaskAccess(db, userId, taskId, "member");
  await archiveTask(db, taskId);
  return { deleted: true };
}

export async function updateTaskStatusForUser(
  db: AppDatabase,
  userId: string,
  taskId: string,
  status: string,
) {
  return updateTaskForUser(db, userId, taskId, { status });
}

export async function updateTaskPositionForUser(
  db: AppDatabase,
  userId: string,
  taskId: string,
  input: { status: string; position: number },
) {
  const existing = await requireTaskAccess(db, userId, taskId, "member");
  const project = await findProjectById(db, existing.projectId);
  if (!project) {
    throw notFound("Project not found");
  }

  await assertCanMarkDone(db, taskId, input.status);

  const enteringDone = input.status === "done" && existing.status !== "done";
  const leavingDone = input.status !== "done" && existing.status === "done";

  const updated = await updateTask(db, taskId, {
    status: input.status,
    position: input.position,
    statusBeforeDone: enteringDone
      ? existing.status
      : leavingDone
        ? null
        : undefined,
    completedAt:
      input.status === "done"
        ? (existing.completedAt ?? Math.floor(Date.now() / 1000))
        : null,
  });

  if (!updated) {
    throw notFound("Task not found");
  }

  await createActivity(db, {
    workspaceId: project.workspaceId,
    projectId: existing.projectId,
    taskId,
    userId,
    action: "task_status_changed",
    metadata: {
      from: existing.status,
      to: input.status,
      position: input.position,
    },
  });

  return {
    id: updated.id,
    status: updated.status,
    position: updated.position,
  };
}

export async function getChecklist(
  db: AppDatabase,
  userId: string,
  taskId: string,
) {
  await requireTaskAccess(db, userId, taskId);
  const items = await listChecklistForTask(db, taskId);
  return items.map((item) => serializeWorkTask(item));
}

export async function addChecklistItem(
  db: AppDatabase,
  userId: string,
  taskId: string,
  input: { title: string; assigneeId?: string; dueDate?: string },
) {
  const ticket = await requireTaskAccess(db, userId, taskId, "member");
  const ticketDue = fromUnixDate(ticket.dueDate);
  if (!ticketDue) {
    throw validationError("Ticket due date is required.");
  }

  const due = parseRequiredDueDate(input.dueDate, ticketDue);
  assertTaskDueWithinTicket(due.iso, ticketDue);
  const assigneeId = input.assigneeId ?? userId;
  await requireProjectAssignee(db, ticket.projectId, assigneeId);

  const existing = await listChecklistForTask(db, taskId);
  const item = await createChecklistItem(db, {
    taskId,
    title: input.title,
    assigneeId,
    dueDate: due.unix,
    position: existing.length + 1,
  });

  if (!item) {
    return null;
  }

  const ticketState = await reconcileTicketAfterTaskChange(db, ticket);
  return {
    ...serializeWorkTask(item),
    ticket: ticketState,
  };
}

export async function patchChecklistItem(
  db: AppDatabase,
  userId: string,
  checklistId: string,
  input: Partial<{
    title: string;
    completed: boolean;
    position: number;
    assigneeId: string;
    dueDate: string;
  }>,
) {
  const item = await findChecklistItemById(db, checklistId);
  if (!item) {
    throw notFound("Checklist item not found");
  }
  const ticket = await requireTaskAccess(db, userId, item.taskId, "member");
  const ticketDue = fromUnixDate(ticket.dueDate);
  if (!ticketDue) {
    throw validationError("Ticket due date is required.");
  }

  if (input.assigneeId) {
    await requireProjectAssignee(db, ticket.projectId, input.assigneeId);
  }
  if (input.dueDate) {
    assertTaskDueWithinTicket(input.dueDate, ticketDue);
  }

  const updated = await updateChecklistItem(db, checklistId, {
    title: input.title,
    completed:
      input.completed === undefined ? undefined : input.completed ? 1 : 0,
    position: input.position,
    assigneeId: input.assigneeId,
    dueDate: input.dueDate ? requireUnixDate(input.dueDate) : undefined,
  });

  const ticketState = await reconcileTicketAfterTaskChange(db, ticket);

  return updated
    ? {
        ...serializeWorkTask(updated),
        ticket: ticketState,
      }
    : null;
}

export async function removeChecklistItem(
  db: AppDatabase,
  userId: string,
  checklistId: string,
) {
  const item = await findChecklistItemById(db, checklistId);
  if (!item) {
    throw notFound("Checklist item not found");
  }
  const ticket = await requireTaskAccess(db, userId, item.taskId, "member");
  const count = await countChecklistForTask(db, item.taskId);
  if (count <= 1) {
    throw conflict("A ticket must keep at least one task.");
  }
  await deleteChecklistItem(db, checklistId);
  const ticketState = await reconcileTicketAfterTaskChange(db, ticket);
  return { deleted: true, ticket: ticketState };
}

export async function getComments(
  db: AppDatabase,
  userId: string,
  taskId: string,
) {
  await requireTaskAccess(db, userId, taskId);
  const items = await listCommentsForTask(db, taskId);
  return items.map((item) => ({
    id: item.id,
    content: item.content,
    authorId: item.authorId,
    authorName: item.authorName,
    authorImage: item.authorImage,
    createdAt: item.createdAt,
  }));
}

export async function addComment(
  db: AppDatabase,
  userId: string,
  taskId: string,
  content: string,
) {
  const task = await requireTaskAccess(db, userId, taskId, "member");
  const project = await findProjectById(db, task.projectId);
  if (!project) {
    throw notFound("Project not found");
  }

  const comment = await createComment(db, {
    taskId,
    authorId: userId,
    content,
  });

  await createActivity(db, {
    workspaceId: project.workspaceId,
    projectId: task.projectId,
    taskId,
    userId,
    action: "comment_created",
  });

  return {
    id: comment?.id,
    content: comment?.content,
    authorId: comment?.authorId,
    createdAt: comment?.createdAt,
  };
}

export async function patchComment(
  db: AppDatabase,
  userId: string,
  commentId: string,
  content: string,
) {
  const comment = await findCommentById(db, commentId);
  if (!comment || comment.deletedAt) {
    throw notFound("Comment not found");
  }
  await requireTaskAccess(db, userId, comment.taskId, "member");
  if (comment.authorId !== userId) {
    throw forbidden("Only the author can edit this comment");
  }
  const updated = await updateComment(db, commentId, content);
  return {
    id: updated?.id,
    content: updated?.content,
    authorId: updated?.authorId,
    createdAt: updated?.createdAt,
  };
}

export async function removeComment(
  db: AppDatabase,
  userId: string,
  commentId: string,
) {
  const comment = await findCommentById(db, commentId);
  if (!comment || comment.deletedAt) {
    throw notFound("Comment not found");
  }

  const task = await findTaskById(db, comment.taskId);
  if (!task) {
    throw notFound("Task not found");
  }

  await requireTaskAccess(db, userId, comment.taskId, "member");

  if (comment.authorId !== userId) {
    const projectMembership = await findProjectMembership(
      db,
      userId,
      task.projectId,
    );
    if (
      !projectMembership ||
      !hasMinimumRole(asRole(projectMembership.role), "owner")
    ) {
      throw forbidden("Only the author or project owner can delete comments");
    }
  }

  await softDeleteComment(db, commentId);
  return { deleted: true };
}
