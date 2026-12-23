import {
  and,
  asc,
  desc,
  eq,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  lte,
  or,
  sql,
  type SQL,
} from "drizzle-orm";
import type { AppDatabase } from "@/lib/db/client";
import {
  canReadProjectSql,
  projectMembershipJoin,
  workspaceMembershipJoin,
} from "@/lib/db/access";
import {
  activities,
  checklistItems,
  projectMembers,
  projects,
  tasks,
  users,
  workspaceMembers,
} from "@/lib/db/schema";

/** Dashboard KPIs / task lists: visible projects, assigned to the current user. */
function assignedAccessibleWorkWhere(userId: string, extra: SQL[] = []) {
  return and(
    isNull(tasks.archivedAt),
    isNull(projects.archivedAt),
    canReadProjectSql(),
    eq(checklistItems.assigneeId, userId),
    ...extra,
  );
}

/** Lean task rows for analytics / insights (no description). */
export async function listAccessibleWorkItemsForUser(
  db: AppDatabase,
  userId: string,
) {
  return db
    .select({
      id: checklistItems.id,
      ticketId: tasks.id,
      title: checklistItems.title,
      completed: checklistItems.completed,
      status: tasks.status,
      priority: tasks.priority,
      projectId: tasks.projectId,
      projectName: projects.name,
      assigneeId: checklistItems.assigneeId,
      dueDate: checklistItems.dueDate,
      createdAt: checklistItems.createdAt,
      updatedAt: checklistItems.updatedAt,
    })
    .from(checklistItems)
    .innerJoin(tasks, eq(tasks.id, checklistItems.taskId))
    .innerJoin(projects, eq(projects.id, tasks.projectId))
    .innerJoin(workspaceMembers, workspaceMembershipJoin(userId))
    .leftJoin(projectMembers, projectMembershipJoin(userId))
    .where(
      and(
        isNull(tasks.archivedAt),
        isNull(projects.archivedAt),
        canReadProjectSql(),
      ),
    )
    .orderBy(desc(checklistItems.updatedAt))
    .all();
}

export async function listAccessibleTasksForUser(
  db: AppDatabase,
  userId: string,
) {
  return db
    .select({
      id: tasks.id,
      title: tasks.title,
      status: tasks.status,
      priority: tasks.priority,
      projectId: tasks.projectId,
      projectName: projects.name,
      assigneeId: tasks.assigneeId,
      dueDate: tasks.dueDate,
      createdAt: tasks.createdAt,
      updatedAt: tasks.updatedAt,
      completedAt: tasks.completedAt,
    })
    .from(tasks)
    .innerJoin(projects, eq(projects.id, tasks.projectId))
    .innerJoin(workspaceMembers, workspaceMembershipJoin(userId))
    .leftJoin(projectMembers, projectMembershipJoin(userId))
    .where(
      and(
        isNull(tasks.archivedAt),
        isNull(projects.archivedAt),
        canReadProjectSql(),
      ),
    )
    .orderBy(desc(tasks.updatedAt))
    .all();
}

export async function getAccessibleTaskKpis(
  db: AppDatabase,
  userId: string,
  todayStart: number,
  todayEnd: number,
) {
  const row = await db
    .select({
      total: sql<number>`count(*)`,
      completed: sql<number>`sum(case when ${checklistItems.completed} = 1 then 1 else 0 end)`,
      open: sql<number>`sum(case when ${checklistItems.completed} = 0 then 1 else 0 end)`,
      overdue: sql<number>`sum(case when ${checklistItems.completed} = 0 and ${checklistItems.dueDate} < ${todayStart} then 1 else 0 end)`,
      todayDue: sql<number>`sum(case when ${checklistItems.completed} = 0 and ${checklistItems.dueDate} >= ${todayStart} and ${checklistItems.dueDate} <= ${todayEnd} then 1 else 0 end)`,
      completedToday: sql<number>`sum(case when ${checklistItems.completed} = 1 and ${checklistItems.updatedAt} >= ${todayStart} and ${checklistItems.updatedAt} <= ${todayEnd} then 1 else 0 end)`,
    })
    .from(checklistItems)
    .innerJoin(tasks, eq(tasks.id, checklistItems.taskId))
    .innerJoin(projects, eq(projects.id, tasks.projectId))
    .innerJoin(workspaceMembers, workspaceMembershipJoin(userId))
    .leftJoin(projectMembers, projectMembershipJoin(userId))
    .where(assignedAccessibleWorkWhere(userId))
    .get();

  return {
    total: Number(row?.total ?? 0),
    completed: Number(row?.completed ?? 0),
    open: Number(row?.open ?? 0),
    overdue: Number(row?.overdue ?? 0),
    todayDue: Number(row?.todayDue ?? 0),
    completedToday: Number(row?.completedToday ?? 0),
  };
}

const taskSummarySelect = {
  id: checklistItems.id,
  ticketId: tasks.id,
  title: checklistItems.title,
  ticketTitle: tasks.title,
  status: tasks.status,
  priority: tasks.priority,
  projectId: tasks.projectId,
  projectName: projects.name,
  dueDate: checklistItems.dueDate,
};

export async function listAccessibleOpenTasksDueBetween(
  db: AppDatabase,
  userId: string,
  startUnix: number,
  endUnix: number,
  limit = 8,
) {
  return db
    .select(taskSummarySelect)
    .from(checklistItems)
    .innerJoin(tasks, eq(tasks.id, checklistItems.taskId))
    .innerJoin(projects, eq(projects.id, tasks.projectId))
    .innerJoin(workspaceMembers, workspaceMembershipJoin(userId))
    .leftJoin(projectMembers, projectMembershipJoin(userId))
    .where(
      assignedAccessibleWorkWhere(userId, [
        eq(checklistItems.completed, 0),
        gte(checklistItems.dueDate, startUnix),
        lte(checklistItems.dueDate, endUnix),
      ]),
    )
    .orderBy(asc(checklistItems.dueDate))
    .limit(limit)
    .all();
}

export async function listAccessibleOverdueTasks(
  db: AppDatabase,
  userId: string,
  beforeUnix: number,
  limit = 8,
) {
  return db
    .select(taskSummarySelect)
    .from(checklistItems)
    .innerJoin(tasks, eq(tasks.id, checklistItems.taskId))
    .innerJoin(projects, eq(projects.id, tasks.projectId))
    .innerJoin(workspaceMembers, workspaceMembershipJoin(userId))
    .leftJoin(projectMembers, projectMembershipJoin(userId))
    .where(
      assignedAccessibleWorkWhere(userId, [
        eq(checklistItems.completed, 0),
        lt(checklistItems.dueDate, beforeUnix),
      ]),
    )
    .orderBy(asc(checklistItems.dueDate))
    .limit(limit)
    .all();
}

export async function listAccessibleUpcomingTasks(
  db: AppDatabase,
  userId: string,
  afterUnix: number,
  limit = 8,
) {
  return db
    .select(taskSummarySelect)
    .from(checklistItems)
    .innerJoin(tasks, eq(tasks.id, checklistItems.taskId))
    .innerJoin(projects, eq(projects.id, tasks.projectId))
    .innerJoin(workspaceMembers, workspaceMembershipJoin(userId))
    .leftJoin(projectMembers, projectMembershipJoin(userId))
    .where(
      assignedAccessibleWorkWhere(userId, [
        eq(checklistItems.completed, 0),
        gte(checklistItems.dueDate, afterUnix + 1),
      ]),
    )
    .orderBy(asc(checklistItems.dueDate))
    .limit(limit)
    .all();
}

export type DashboardListScope = "mine" | "all";

function projectListScopeWhere(scope: DashboardListScope) {
  return scope === "mine" ? isNotNull(projectMembers.id) : canReadProjectSql();
}

function activityListScopeWhere(scope: DashboardListScope) {
  return scope === "mine"
    ? or(isNull(activities.projectId), isNotNull(projectMembers.id))
    : or(isNull(activities.projectId), canReadProjectSql());
}

export async function listAccessibleProjectsForUser(
  db: AppDatabase,
  userId: string,
  limit = 6,
  scope: DashboardListScope = "mine",
) {
  return db
    .select({
      id: projects.id,
      name: projects.name,
      description: projects.description,
      status: projects.status,
      priority: projects.priority,
      color: projects.color,
      progressWeights: projects.progressWeights,
      updatedAt: projects.updatedAt,
    })
    .from(projects)
    .innerJoin(workspaceMembers, workspaceMembershipJoin(userId))
    .leftJoin(projectMembers, projectMembershipJoin(userId))
    .where(and(isNull(projects.archivedAt), projectListScopeWhere(scope)))
    .orderBy(desc(projects.updatedAt))
    .limit(limit)
    .all();
}

export async function getTaskCountsByProjectIds(
  db: AppDatabase,
  projectIds: string[],
) {
  if (projectIds.length === 0) {
    return [];
  }

  return db
    .select({
      projectId: tasks.projectId,
      total: sql<number>`count(*)`,
      completed: sql<number>`sum(case when ${tasks.status} = 'done' then 1 else 0 end)`,
      backlog: sql<number>`sum(case when ${tasks.status} = 'backlog' then 1 else 0 end)`,
      todo: sql<number>`sum(case when ${tasks.status} = 'todo' then 1 else 0 end)`,
      inProgress: sql<number>`sum(case when ${tasks.status} = 'in_progress' then 1 else 0 end)`,
      review: sql<number>`sum(case when ${tasks.status} = 'review' then 1 else 0 end)`,
      done: sql<number>`sum(case when ${tasks.status} = 'done' then 1 else 0 end)`,
    })
    .from(tasks)
    .where(and(inArray(tasks.projectId, projectIds), isNull(tasks.archivedAt)))
    .groupBy(tasks.projectId)
    .all();
}

export async function listRecentActivitiesForUser(
  db: AppDatabase,
  userId: string,
  limit = 10,
  scope: DashboardListScope = "mine",
) {
  return db
    .select({
      id: activities.id,
      action: activities.action,
      projectId: activities.projectId,
      taskId: activities.taskId,
      userId: activities.userId,
      userName: users.name,
      projectName: projects.name,
      createdAt: activities.createdAt,
      metadata: activities.metadata,
    })
    .from(activities)
    .innerJoin(users, eq(users.id, activities.userId))
    .innerJoin(
      workspaceMembers,
      and(
        eq(workspaceMembers.workspaceId, activities.workspaceId),
        eq(workspaceMembers.userId, userId),
      ),
    )
    .leftJoin(projects, eq(projects.id, activities.projectId))
    .leftJoin(
      projectMembers,
      and(
        eq(projectMembers.projectId, activities.projectId),
        eq(projectMembers.userId, userId),
      ),
    )
    .where(activityListScopeWhere(scope))
    .orderBy(desc(activities.createdAt))
    .limit(limit)
    .all();
}

export async function listTasksInDateRange(
  db: AppDatabase,
  userId: string,
  startUnix: number,
  endUnix: number,
  filters?: { projectId?: string; assigneeId?: string },
) {
  const conditions = [
    isNull(tasks.archivedAt),
    isNull(projects.archivedAt),
    canReadProjectSql(),
    gte(checklistItems.dueDate, startUnix),
    lte(checklistItems.dueDate, endUnix),
  ];

  if (filters?.projectId) {
    conditions.push(eq(tasks.projectId, filters.projectId));
  }
  if (filters?.assigneeId) {
    conditions.push(eq(checklistItems.assigneeId, filters.assigneeId));
  }

  return db
    .select({
      id: checklistItems.id,
      ticketId: tasks.id,
      title: checklistItems.title,
      status: tasks.status,
      priority: tasks.priority,
      projectId: tasks.projectId,
      projectName: projects.name,
      assigneeId: checklistItems.assigneeId,
      dueDate: checklistItems.dueDate,
    })
    .from(checklistItems)
    .innerJoin(tasks, eq(tasks.id, checklistItems.taskId))
    .innerJoin(projects, eq(projects.id, tasks.projectId))
    .innerJoin(workspaceMembers, workspaceMembershipJoin(userId))
    .leftJoin(projectMembers, projectMembershipJoin(userId))
    .where(and(...conditions))
    .orderBy(checklistItems.dueDate)
    .all();
}

export async function listMemberWorkload(
  db: AppDatabase,
  userId: string,
  projectId?: string,
) {
  const conditions = [
    isNull(tasks.archivedAt),
    isNull(projects.archivedAt),
    canReadProjectSql(),
  ];
  if (projectId) {
    conditions.push(eq(tasks.projectId, projectId));
  }

  return db
    .select({
      userId: users.id,
      name: users.name,
      assignedTasks: sql<number>`count(*)`,
      completedTasks: sql<number>`sum(case when ${checklistItems.completed} = 1 then 1 else 0 end)`,
    })
    .from(checklistItems)
    .innerJoin(tasks, eq(tasks.id, checklistItems.taskId))
    .innerJoin(projects, eq(projects.id, tasks.projectId))
    .innerJoin(workspaceMembers, workspaceMembershipJoin(userId))
    .leftJoin(projectMembers, projectMembershipJoin(userId))
    .innerJoin(users, eq(users.id, checklistItems.assigneeId))
    .where(and(...conditions))
    .groupBy(users.id, users.name)
    .all();
}
