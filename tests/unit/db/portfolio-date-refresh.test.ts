import { describe, expect, it } from "vitest";
import {
  DEMO_OVERDUE_TASK_TARGET,
  DEMO_TODAY_TASK_TARGET,
  addUtcDays,
  planPortfolioDateRefresh,
  utcDateUnix,
  utcDayEndUnix,
} from "@/lib/db/portfolio-date-refresh";

const TODAY = "2026-12-24";
const DEMO_USER_ID = "user_demo";

function openTask(id: string, ticketId: string, assigneeId = DEMO_USER_ID) {
  return { id, ticketId, assigneeId, completed: 0 };
}

describe("planPortfolioDateRefresh", () => {
  it("keeps a stable mix of overdue and today tasks for the demo user", () => {
    const tickets = Array.from({ length: 12 }, (_, index) => ({
      id: `ticket_${String(index).padStart(2, "0")}`,
      projectId: "project_1",
      status: "todo",
    }));
    const tasks = tickets.map((ticket, index) =>
      openTask(`task_${String(index).padStart(2, "0")}`, ticket.id),
    );

    const plan = planPortfolioDateRefresh({
      todayIso: TODAY,
      demoUserId: DEMO_USER_ID,
      tickets,
      tasks,
    });

    expect(plan.demoOverdueCount).toBe(DEMO_OVERDUE_TASK_TARGET);
    expect(plan.demoTodayCount).toBe(DEMO_TODAY_TASK_TARGET);

    const todayStart = utcDateUnix(TODAY);
    const todayEnd = utcDayEndUnix(TODAY);
    const demoOpen = plan.tasks.filter((task) =>
      tasks.some((row) => row.id === task.id && row.completed === 0),
    );

    expect(demoOpen.filter((task) => task.dueDate < todayStart)).toHaveLength(
      DEMO_OVERDUE_TASK_TARGET,
    );
    expect(
      demoOpen.filter(
        (task) => task.dueDate >= todayStart && task.dueDate <= todayEnd,
      ),
    ).toHaveLength(DEMO_TODAY_TASK_TARGET);
    expect(
      demoOpen.filter((task) => task.dueDate > todayEnd).length,
    ).toBeGreaterThan(0);
  });

  it("keeps every task due date on or before its ticket due date", () => {
    const tickets = [
      { id: "ticket_open", projectId: "project_1", status: "in_progress" },
      { id: "ticket_done", projectId: "project_1", status: "done" },
    ];
    const tasks = [
      openTask("task_overdue", "ticket_open"),
      openTask("task_today", "ticket_open"),
      {
        id: "task_done",
        ticketId: "ticket_done",
        assigneeId: DEMO_USER_ID,
        completed: 1,
      },
    ];

    const plan = planPortfolioDateRefresh({
      todayIso: TODAY,
      demoUserId: DEMO_USER_ID,
      tickets,
      tasks,
    });

    const ticketDue = new Map(
      plan.tickets.map((ticket) => [ticket.id, ticket]),
    );
    const taskTicket = new Map(tasks.map((task) => [task.id, task.ticketId]));

    for (const task of plan.tasks) {
      const ticketId = taskTicket.get(task.id);
      const ticket = ticketId ? ticketDue.get(ticketId) : undefined;
      expect(ticket).toBeDefined();
      if (!ticket) {
        throw new Error(`Missing ticket due date for ${task.id}`);
      }
      expect(task.dueDate).toBeLessThanOrEqual(ticket.dueDate);
    }
  });

  it("does not assign demo overdue or today slots to other members", () => {
    const tickets = [
      { id: "ticket_1", projectId: "project_1", status: "todo" },
    ];
    const tasks = [
      openTask("task_other", "ticket_1", "user_maya"),
      {
        id: "task_done",
        ticketId: "ticket_1",
        assigneeId: DEMO_USER_ID,
        completed: 1,
      },
    ];

    const plan = planPortfolioDateRefresh({
      todayIso: TODAY,
      demoUserId: DEMO_USER_ID,
      tickets,
      tasks,
    });

    expect(plan.demoOverdueCount).toBe(0);
    expect(plan.demoTodayCount).toBe(0);
    expect(
      plan.tasks.find((task) => task.id === "task_other")?.dueDate,
    ).toBeGreaterThan(utcDayEndUnix(TODAY));
    expect(plan.tasks.find((task) => task.id === "task_done")?.dueDate).toBe(
      utcDateUnix(addUtcDays(TODAY, -2)),
    );
  });
});
