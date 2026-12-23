import { describe, expect, it } from "vitest";
import { createId, nowUnix } from "@/lib/db/id";
import { users, workspaceMembers, workspaces } from "@/lib/db/schema";
import { createProjectForUser } from "@/lib/services/project-service";
import {
  addChecklistItem,
  createTaskForProject,
  getTaskDetail,
  patchChecklistItem,
  removeChecklistItem,
  updateTaskForUser,
  updateTaskStatusForUser,
} from "@/lib/services/task-service";
import { createTestDatabase } from "../../helpers/db";

async function seedActor() {
  const db = createTestDatabase();
  const timestamp = nowUnix();
  const userId = createId("user");
  const workspaceId = createId("workspace");

  await db.insert(users).values({
    id: userId,
    email: "tickets@example.com",
    createdAt: timestamp,
    updatedAt: timestamp,
  });
  await db.insert(workspaces).values({
    id: workspaceId,
    name: "Ticket Workspace",
    slug: `ticket-${workspaceId.slice(-6)}`,
    createdBy: userId,
    createdAt: timestamp,
    updatedAt: timestamp,
  });
  await db.insert(workspaceMembers).values({
    id: createId("wsmem"),
    workspaceId,
    userId,
    role: "owner",
    createdAt: timestamp,
    updatedAt: timestamp,
  });

  return { db, userId, workspaceId };
}

describe("ticket and task rules", () => {
  it("creates a ticket with a required first task", async () => {
    const { db, userId, workspaceId } = await seedActor();
    const project = await createProjectForUser(db, userId, {
      workspaceId,
      name: "Board",
      status: "active",
      priority: "medium",
      color: "#111111",
    });

    const ticket = await createTaskForProject(db, userId, project.id!, {
      title: "Ship landing page",
      dueDate: "2026-12-26",
    });
    const detail = await getTaskDetail(db, userId, ticket!.id);

    expect(detail.dueDate).toBe("2026-12-26");
    expect(detail.checklist).toHaveLength(1);
    expect(detail.checklist[0]?.title).toBe("Ship landing page");
    expect(detail.checklist[0]?.assigneeId).toBe(userId);
    expect(detail.checklist[0]?.dueDate).toBe("2026-12-26");
  });

  it("rejects a task due date after the ticket due date", async () => {
    const { db, userId, workspaceId } = await seedActor();
    const project = await createProjectForUser(db, userId, {
      workspaceId,
      name: "Board",
      status: "active",
      priority: "medium",
      color: "#111111",
    });
    const ticket = await createTaskForProject(db, userId, project.id!, {
      title: "Ship landing page",
      dueDate: "2026-12-26",
    });

    await expect(
      addChecklistItem(db, userId, ticket!.id, {
        title: "Too late",
        dueDate: "2026-12-27",
      }),
    ).rejects.toMatchObject({ code: "VALIDATION_ERROR" });
  });

  it("keeps the ticket status when every task is complete", async () => {
    const { db, userId, workspaceId } = await seedActor();
    const project = await createProjectForUser(db, userId, {
      workspaceId,
      name: "Board",
      status: "active",
      priority: "medium",
      color: "#111111",
    });
    const ticket = await createTaskForProject(db, userId, project.id!, {
      title: "Ship landing page",
      status: "in_progress",
      dueDate: "2026-12-26",
    });
    const detail = await getTaskDetail(db, userId, ticket!.id);
    const patched = await patchChecklistItem(
      db,
      userId,
      detail.checklist[0]!.id,
      {
        completed: true,
      },
    );

    const unchanged = await getTaskDetail(db, userId, ticket!.id);
    expect(unchanged.status).toBe("in_progress");
    expect(patched?.ticket).toMatchObject({
      allComplete: true,
      prompt: "choose_close",
      reopenStatus: null,
    });
  });

  it("asks to confirm done when a review ticket becomes fully complete", async () => {
    const { db, userId, workspaceId } = await seedActor();
    const project = await createProjectForUser(db, userId, {
      workspaceId,
      name: "Board",
      status: "active",
      priority: "medium",
      color: "#111111",
    });
    const ticket = await createTaskForProject(db, userId, project.id!, {
      title: "Ship landing page",
      status: "review",
      dueDate: "2026-12-26",
    });
    const detail = await getTaskDetail(db, userId, ticket!.id);
    const patched = await patchChecklistItem(
      db,
      userId,
      detail.checklist[0]!.id,
      {
        completed: true,
      },
    );

    expect(patched?.ticket.prompt).toBe("confirm_done");
    const unchanged = await getTaskDetail(db, userId, ticket!.id);
    expect(unchanged.status).toBe("review");
  });

  it("moves a done ticket back when a task is reopened", async () => {
    const { db, userId, workspaceId } = await seedActor();
    const project = await createProjectForUser(db, userId, {
      workspaceId,
      name: "Board",
      status: "active",
      priority: "medium",
      color: "#111111",
    });
    const ticket = await createTaskForProject(db, userId, project.id!, {
      title: "Ship landing page",
      status: "in_progress",
      dueDate: "2026-12-26",
    });
    const detail = await getTaskDetail(db, userId, ticket!.id);
    await patchChecklistItem(db, userId, detail.checklist[0]!.id, {
      completed: true,
    });
    await updateTaskStatusForUser(db, userId, ticket!.id, "done");

    await patchChecklistItem(db, userId, detail.checklist[0]!.id, {
      completed: false,
    });
    const restored = await getTaskDetail(db, userId, ticket!.id);
    expect(restored.status).toBe("todo");
  });

  it("moves a done ticket to in progress when a new task is added", async () => {
    const { db, userId, workspaceId } = await seedActor();
    const project = await createProjectForUser(db, userId, {
      workspaceId,
      name: "Board",
      status: "active",
      priority: "medium",
      color: "#111111",
    });
    const ticket = await createTaskForProject(db, userId, project.id!, {
      title: "Ship landing page",
      status: "in_progress",
      dueDate: "2026-12-26",
    });
    const detail = await getTaskDetail(db, userId, ticket!.id);
    await patchChecklistItem(db, userId, detail.checklist[0]!.id, {
      completed: true,
    });
    await updateTaskStatusForUser(db, userId, ticket!.id, "done");

    const added = await addChecklistItem(db, userId, ticket!.id, {
      title: "Follow-up",
      dueDate: "2026-12-26",
    });
    expect(added?.ticket).toMatchObject({
      status: "in_progress",
      allComplete: false,
      prompt: null,
      reopenStatus: "in_progress",
    });
    const reopened = await getTaskDetail(db, userId, ticket!.id);
    expect(reopened.status).toBe("in_progress");
  });

  it("rejects moving a ticket to done while tasks remain incomplete", async () => {
    const { db, userId, workspaceId } = await seedActor();
    const project = await createProjectForUser(db, userId, {
      workspaceId,
      name: "Board",
      status: "active",
      priority: "medium",
      color: "#111111",
    });
    const ticket = await createTaskForProject(db, userId, project.id!, {
      title: "Ship landing page",
      dueDate: "2026-12-26",
    });

    await expect(
      updateTaskStatusForUser(db, userId, ticket!.id, "done"),
    ).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("does not allow deleting the last task", async () => {
    const { db, userId, workspaceId } = await seedActor();
    const project = await createProjectForUser(db, userId, {
      workspaceId,
      name: "Board",
      status: "active",
      priority: "medium",
      color: "#111111",
    });
    const ticket = await createTaskForProject(db, userId, project.id!, {
      title: "Ship landing page",
      dueDate: "2026-12-26",
    });
    const detail = await getTaskDetail(db, userId, ticket!.id);

    await expect(
      removeChecklistItem(db, userId, detail.checklist[0]!.id),
    ).rejects.toMatchObject({ code: "CONFLICT" });
  });

  it("rejects shrinking a ticket due date past existing tasks", async () => {
    const { db, userId, workspaceId } = await seedActor();
    const project = await createProjectForUser(db, userId, {
      workspaceId,
      name: "Board",
      status: "active",
      priority: "medium",
      color: "#111111",
    });
    const ticket = await createTaskForProject(db, userId, project.id!, {
      title: "Ship landing page",
      dueDate: "2026-12-26",
    });

    await expect(
      updateTaskForUser(db, userId, ticket!.id, { dueDate: "2026-12-24" }),
    ).rejects.toMatchObject({ code: "CONFLICT" });
  });
});
