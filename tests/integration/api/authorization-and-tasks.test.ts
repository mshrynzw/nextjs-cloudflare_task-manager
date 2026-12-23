import { describe, expect, it } from "vitest";
import { ApiError } from "@/lib/api/errors";
import {
  addProjectMemberForUser,
  createProjectForUser,
  getProject,
  getProjects,
  removeProjectMemberForUser,
  updateProjectForUser,
} from "@/lib/services/project-service";
import {
  addComment,
  createTaskForProject,
  getTaskDetail,
  getTasksForProject,
  patchChecklistItem,
  updateTaskPositionForUser,
  updateTaskStatusForUser,
} from "@/lib/services/task-service";
import { getDashboardOverview } from "@/lib/services/dashboard-service";
import {
  seedWorkspaceOwner,
  seedWorkspaceOwnerAndMember,
} from "../../helpers/db";

describe("authorization boundaries", () => {
  it("rejects outsiders from viewing a project", async () => {
    const { db, userId, outsiderId, workspaceId } = await seedWorkspaceOwner();
    const project = await createProjectForUser(db, userId, {
      workspaceId,
      name: "Private",
      status: "active",
      priority: "medium",
      color: "#111111",
    });

    await expect(
      getProject(db, outsiderId, project.id!),
    ).rejects.toBeInstanceOf(ApiError);

    try {
      await getProject(db, outsiderId, project.id!);
    } catch (error) {
      expect(error).toMatchObject({ code: "FORBIDDEN", status: 403 });
    }
  });

  it("lets workspace members view public projects without membership", async () => {
    const { db, userId, memberId, workspaceId } =
      await seedWorkspaceOwnerAndMember();
    const project = await createProjectForUser(db, userId, {
      workspaceId,
      name: "Public",
      status: "active",
      priority: "medium",
      color: "#111111",
    });

    const listedAll = await getProjects(db, memberId, {
      page: 1,
      limit: 20,
      scope: "all",
    });
    expect(listedAll.data).toHaveLength(1);
    expect(listedAll.data[0]?.visibility).toBe("workspace");
    expect(listedAll.data[0]?.canEdit).toBe(false);

    const listedMine = await getProjects(db, memberId, {
      page: 1,
      limit: 20,
      scope: "mine",
    });
    expect(listedMine.data).toHaveLength(0);

    const detail = await getProject(db, memberId, project.id!);
    expect(detail.name).toBe("Public");
    expect(detail.canEdit).toBe(false);

    const tasks = await getTasksForProject(db, memberId, project.id!, {});
    expect(tasks).toEqual([]);
  });

  it("hides members-only projects from workspace non-members", async () => {
    const { db, userId, memberId, workspaceId } =
      await seedWorkspaceOwnerAndMember();
    const project = await createProjectForUser(db, userId, {
      workspaceId,
      name: "Secret",
      status: "active",
      priority: "medium",
      color: "#111111",
      visibility: "members",
    });

    const listed = await getProjects(db, memberId, {
      page: 1,
      limit: 20,
      scope: "all",
    });
    expect(listed.data).toHaveLength(0);

    await expect(getProject(db, memberId, project.id!)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });

  it("lets owners switch a public project to members-only", async () => {
    const { db, userId, memberId, workspaceId } =
      await seedWorkspaceOwnerAndMember();
    const project = await createProjectForUser(db, userId, {
      workspaceId,
      name: "Switchable",
      status: "active",
      priority: "medium",
      color: "#111111",
    });

    await updateProjectForUser(db, userId, project.id!, {
      visibility: "members",
    });

    await expect(getProject(db, memberId, project.id!)).rejects.toMatchObject({
      code: "FORBIDDEN",
    });
  });

  it("rejects visibility changes from non-owners", async () => {
    const { db, userId, memberId, workspaceId } =
      await seedWorkspaceOwnerAndMember();
    const project = await createProjectForUser(db, userId, {
      workspaceId,
      name: "Owned",
      status: "active",
      priority: "medium",
      color: "#111111",
    });
    await addProjectMemberForUser(db, userId, project.id!, {
      userId: memberId,
      role: "member",
    });

    await expect(
      updateProjectForUser(db, memberId, project.id!, {
        visibility: "members",
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("defaults dashboard progress to joined projects and allows all-accessible scope", async () => {
    const { db, userId, memberId, workspaceId } =
      await seedWorkspaceOwnerAndMember();
    const project = await createProjectForUser(db, userId, {
      workspaceId,
      name: "Insights",
      status: "active",
      priority: "medium",
      color: "#111111",
    });
    await createTaskForProject(db, userId, project.id!, {
      title: "Visible task",
    });

    const mineOverview = await getDashboardOverview(db, memberId);
    expect(mineOverview.projects.some((item) => item.id === project.id)).toBe(
      false,
    );
    expect(mineOverview.kpis.totalProjects).toBe(0);
    expect(mineOverview.kpis.openTasks).toBe(0);
    expect(mineOverview.todayTasks).toHaveLength(0);

    const allOverview = await getDashboardOverview(db, memberId, {
      progressScope: "all",
      activityScope: "all",
    });
    expect(allOverview.projects.some((item) => item.id === project.id)).toBe(
      true,
    );
    expect(allOverview.kpis.totalProjects).toBe(1);
  });

  it("counts dashboard KPIs for tasks assigned to the current user", async () => {
    const { db, userId, memberId, workspaceId } =
      await seedWorkspaceOwnerAndMember();
    const project = await createProjectForUser(db, userId, {
      workspaceId,
      name: "Assigned insights",
      status: "active",
      priority: "medium",
      color: "#111111",
    });
    await addProjectMemberForUser(db, userId, project.id!, {
      userId: memberId,
      role: "member",
    });
    await createTaskForProject(db, userId, project.id!, {
      title: "Mine",
      firstTask: { assigneeId: memberId },
    });

    const overview = await getDashboardOverview(db, memberId);
    expect(overview.kpis.openTasks).toBe(1);
    expect(overview.kpis.todayTasks).toBe(1);
  });

  it("hides members-only project tasks from dashboard insights", async () => {
    const { db, userId, memberId, workspaceId } =
      await seedWorkspaceOwnerAndMember();
    const project = await createProjectForUser(db, userId, {
      workspaceId,
      name: "Secret insights",
      status: "active",
      priority: "medium",
      color: "#111111",
      visibility: "members",
    });
    await createTaskForProject(db, userId, project.id!, {
      title: "Hidden task",
    });

    const overview = await getDashboardOverview(db, memberId);
    expect(overview.projects.some((item) => item.id === project.id)).toBe(
      false,
    );
    expect(overview.kpis.totalProjects).toBe(0);
    expect(Number(overview.kpis.openTasks ?? 0)).toBe(0);
  });
});

describe("project members", () => {
  it("adds workspace members when creating a project", async () => {
    const { db, userId, memberId, workspaceId } =
      await seedWorkspaceOwnerAndMember();
    const project = await createProjectForUser(db, userId, {
      workspaceId,
      name: "With members",
      status: "active",
      priority: "medium",
      color: "#111111",
      memberIds: [memberId, userId],
    });

    const detail = await getProject(db, memberId, project.id!);
    expect(detail.canEdit).toBe(true);
    expect(detail.members.map((member) => member.id).sort()).toEqual(
      [userId, memberId].sort(),
    );
  });

  it("rejects memberIds outside the workspace", async () => {
    const { db, userId, outsiderId, workspaceId } = await seedWorkspaceOwner();
    await expect(
      createProjectForUser(db, userId, {
        workspaceId,
        name: "Invalid members",
        status: "active",
        priority: "medium",
        color: "#111111",
        memberIds: [outsiderId],
      }),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
  });

  it("rejects duplicate member additions and last-owner removal", async () => {
    const { db, userId, memberId, workspaceId } =
      await seedWorkspaceOwnerAndMember();
    const project = await createProjectForUser(db, userId, {
      workspaceId,
      name: "Managed",
      status: "active",
      priority: "medium",
      color: "#111111",
    });

    await addProjectMemberForUser(db, userId, project.id!, {
      userId: memberId,
      role: "member",
    });
    await expect(
      addProjectMemberForUser(db, userId, project.id!, {
        userId: memberId,
        role: "member",
      }),
    ).rejects.toMatchObject({ code: "CONFLICT" });

    await expect(
      removeProjectMemberForUser(db, userId, project.id!, userId),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });

    await removeProjectMemberForUser(db, userId, project.id!, memberId);
    const after = await getProject(db, userId, project.id!);
    expect(after.members).toHaveLength(1);
    expect(after.members[0]?.id).toBe(userId);
  });

  it("rejects member management from non-owners", async () => {
    const { db, userId, memberId, workspaceId } =
      await seedWorkspaceOwnerAndMember();
    const project = await createProjectForUser(db, userId, {
      workspaceId,
      name: "Owned",
      status: "active",
      priority: "medium",
      color: "#111111",
      memberIds: [memberId],
    });

    await expect(
      addProjectMemberForUser(db, memberId, project.id!, {
        userId: userId,
        role: "member",
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});

describe("task workflow", () => {
  it("moves a task between columns and adds a comment", async () => {
    const { db, userId, workspaceId } = await seedWorkspaceOwner();
    const project = await createProjectForUser(db, userId, {
      workspaceId,
      name: "Board",
      status: "active",
      priority: "high",
      color: "#222222",
    });

    const task = await createTaskForProject(db, userId, project.id!, {
      title: "Move me",
      status: "todo",
      priority: "medium",
    });

    const moved = await updateTaskPositionForUser(db, userId, task!.id, {
      status: "in_progress",
      position: 1,
    });
    expect(moved.status).toBe("in_progress");
    expect(moved.position).toBe(1);

    const detail = await getTaskDetail(db, userId, task!.id);
    await patchChecklistItem(db, userId, detail.checklist[0]!.id, {
      completed: true,
    });
    const completed = await getTaskDetail(db, userId, task!.id);
    expect(completed.status).toBe("in_progress");
    await updateTaskStatusForUser(db, userId, task!.id, "done");
    const closed = await getTaskDetail(db, userId, task!.id);
    expect(closed.status).toBe("done");

    const comment = await addComment(db, userId, task!.id, "Looks good");
    expect(comment.content).toBe("Looks good");
    expect(comment.authorId).toBe(userId);
  });

  it("rejects outsiders from creating tasks", async () => {
    const { db, userId, outsiderId, workspaceId } = await seedWorkspaceOwner();
    const project = await createProjectForUser(db, userId, {
      workspaceId,
      name: "Locked",
      status: "active",
      priority: "low",
      color: "#333333",
    });

    await expect(
      createTaskForProject(db, outsiderId, project.id!, {
        title: "Intrusion",
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("rejects workspace non-members from creating tasks on a public project", async () => {
    const { db, userId, memberId, workspaceId } =
      await seedWorkspaceOwnerAndMember();
    const project = await createProjectForUser(db, userId, {
      workspaceId,
      name: "Locked public",
      status: "active",
      priority: "low",
      color: "#333333",
    });

    await expect(
      createTaskForProject(db, memberId, project.id!, {
        title: "Intrusion",
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});
