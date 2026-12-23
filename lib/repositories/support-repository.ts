import { and, asc, desc, eq, inArray, isNull, or } from "drizzle-orm";
import type { AppDatabase } from "@/lib/db/client";
import {
  canReadLinkedProjectOrUnscopedSql,
  projectMembershipJoin,
  workspaceMembershipJoin,
} from "@/lib/db/access";
import { createId, nowUnix } from "@/lib/db/id";
import {
  checklistItems,
  comments,
  notifications,
  projectMembers,
  projects,
  tasks,
  users,
  workspaceMembers,
} from "@/lib/db/schema";

export async function listCommentsForTask(db: AppDatabase, taskId: string) {
  return db
    .select({
      id: comments.id,
      content: comments.content,
      authorId: comments.authorId,
      createdAt: comments.createdAt,
      authorName: users.name,
      authorImage: users.image,
    })
    .from(comments)
    .leftJoin(users, eq(users.id, comments.authorId))
    .where(and(eq(comments.taskId, taskId), isNull(comments.deletedAt)))
    .orderBy(asc(comments.createdAt))
    .all();
}

export async function findCommentById(db: AppDatabase, commentId: string) {
  return db.select().from(comments).where(eq(comments.id, commentId)).get();
}

export async function createComment(
  db: AppDatabase,
  input: { taskId: string; authorId: string; content: string },
) {
  const timestamp = nowUnix();
  return db
    .insert(comments)
    .values({
      id: createId("comment"),
      taskId: input.taskId,
      authorId: input.authorId,
      content: input.content,
      createdAt: timestamp,
      updatedAt: timestamp,
    })
    .returning()
    .get();
}

export async function updateComment(
  db: AppDatabase,
  commentId: string,
  content: string,
) {
  return db
    .update(comments)
    .set({ content, updatedAt: nowUnix() })
    .where(eq(comments.id, commentId))
    .returning()
    .get();
}

export async function softDeleteComment(db: AppDatabase, commentId: string) {
  return db
    .update(comments)
    .set({ deletedAt: nowUnix(), updatedAt: nowUnix() })
    .where(eq(comments.id, commentId))
    .returning()
    .get();
}

export async function listChecklistForTask(db: AppDatabase, taskId: string) {
  return db
    .select()
    .from(checklistItems)
    .where(eq(checklistItems.taskId, taskId))
    .orderBy(asc(checklistItems.position))
    .all();
}

export async function findChecklistItemById(
  db: AppDatabase,
  checklistId: string,
) {
  return db
    .select()
    .from(checklistItems)
    .where(eq(checklistItems.id, checklistId))
    .get();
}

export async function createChecklistItem(
  db: AppDatabase,
  input: {
    taskId: string;
    title: string;
    position: number;
    assigneeId: string;
    dueDate: number;
    completed?: number;
  },
) {
  const timestamp = nowUnix();
  return db
    .insert(checklistItems)
    .values({
      id: createId("checklist"),
      taskId: input.taskId,
      title: input.title,
      completed: input.completed ?? 0,
      assigneeId: input.assigneeId,
      dueDate: input.dueDate,
      position: input.position,
      createdAt: timestamp,
      updatedAt: timestamp,
    })
    .returning()
    .get();
}

export async function updateChecklistItem(
  db: AppDatabase,
  checklistId: string,
  input: Partial<{
    title: string;
    completed: number;
    position: number;
    assigneeId: string;
    dueDate: number;
  }>,
) {
  return db
    .update(checklistItems)
    .set({ ...input, updatedAt: nowUnix() })
    .where(eq(checklistItems.id, checklistId))
    .returning()
    .get();
}

export async function deleteChecklistItem(
  db: AppDatabase,
  checklistId: string,
) {
  return db
    .delete(checklistItems)
    .where(eq(checklistItems.id, checklistId))
    .run();
}

export async function countChecklistForTask(db: AppDatabase, taskId: string) {
  const items = await listChecklistForTask(db, taskId);
  return items.length;
}

export async function countIncompleteAssignedTasks(
  db: AppDatabase,
  userId: string,
  projectIds: string[],
) {
  if (projectIds.length === 0) {
    return 0;
  }

  const rows = await db
    .select({ id: checklistItems.id })
    .from(checklistItems)
    .innerJoin(tasks, eq(tasks.id, checklistItems.taskId))
    .where(
      and(
        eq(checklistItems.assigneeId, userId),
        eq(checklistItems.completed, 0),
        inArray(tasks.projectId, projectIds),
        isNull(tasks.archivedAt),
      ),
    )
    .all();

  return rows.length;
}

export async function listNotificationsForUser(
  db: AppDatabase,
  userId: string,
  options?: { limit?: number },
) {
  const limit = Math.min(Math.max(options?.limit ?? 50, 1), 100);

  return db
    .select({
      id: notifications.id,
      type: notifications.type,
      title: notifications.title,
      body: notifications.body,
      entityType: notifications.entityType,
      entityId: notifications.entityId,
      readAt: notifications.readAt,
      createdAt: notifications.createdAt,
    })
    .from(notifications)
    .leftJoin(
      tasks,
      and(
        eq(tasks.id, notifications.entityId),
        or(
          eq(notifications.entityType, "task"),
          eq(notifications.entityType, "portfolio_seed"),
        ),
      ),
    )
    .leftJoin(projects, eq(projects.id, tasks.projectId))
    .leftJoin(workspaceMembers, workspaceMembershipJoin(userId))
    .leftJoin(projectMembers, projectMembershipJoin(userId))
    .where(
      and(
        eq(notifications.userId, userId),
        canReadLinkedProjectOrUnscopedSql(),
      ),
    )
    .orderBy(desc(notifications.createdAt))
    .limit(limit)
    .all();
}

export async function markNotificationRead(
  db: AppDatabase,
  notificationId: string,
  userId: string,
) {
  return db
    .update(notifications)
    .set({ readAt: nowUnix() })
    .where(
      and(
        eq(notifications.id, notificationId),
        eq(notifications.userId, userId),
      ),
    )
    .returning()
    .get();
}

export async function markAllNotificationsRead(
  db: AppDatabase,
  userId: string,
) {
  return db
    .update(notifications)
    .set({ readAt: nowUnix() })
    .where(eq(notifications.userId, userId))
    .run();
}
