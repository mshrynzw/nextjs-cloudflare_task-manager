import { DEMO_PROJECT_NAME } from "./demo-credentials";

export const PORTFOLIO_PROJECT_NAMES = [
  DEMO_PROJECT_NAME,
  "モバイルアプリ公開",
  "API プラットフォーム",
  "分析ダッシュボード刷新",
  "顧客オンボーディング",
  "請求連携",
  "セキュリティ強化",
  "ドキュメントサイト",
  "通知センター",
  "カレンダー同期",
] as const;

export const DEMO_OVERDUE_TASK_TARGET = 4;
export const DEMO_TODAY_TASK_TARGET = 6;

const DAY_SECONDS = 24 * 60 * 60;
const OPEN_TICKET_BUFFER_DAYS = 7;
const DONE_LOOKBACK_DAYS = 2;

export interface PortfolioTicketRow {
  id: string;
  projectId: string;
  status: string;
}

export interface PortfolioTaskRow {
  id: string;
  ticketId: string;
  assigneeId: string;
  completed: number;
}

export interface PortfolioDatePlan {
  tickets: Array<{ id: string; dueDate: number }>;
  tasks: Array<{ id: string; dueDate: number }>;
  demoOverdueCount: number;
  demoTodayCount: number;
}

export function utcTodayIso(now = new Date()): string {
  return now.toISOString().slice(0, 10);
}

export function addUtcDays(isoDate: string, days: number): string {
  const date = new Date(`${isoDate}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function utcDateUnix(isoDate: string): number {
  return Math.floor(Date.parse(`${isoDate}T00:00:00.000Z`) / 1000);
}

export function utcDayEndUnix(isoDate: string): number {
  return utcDateUnix(isoDate) + DAY_SECONDS - 1;
}

function compareIds(left: string, right: string): number {
  return left.localeCompare(right);
}

/**
 * Reassign portfolio due dates so the demo dashboard keeps a stable mix of
 * overdue / today / upcoming work. Completion flags are left unchanged.
 */
export function planPortfolioDateRefresh(input: {
  todayIso: string;
  demoUserId: string;
  tickets: PortfolioTicketRow[];
  tasks: PortfolioTaskRow[];
}): PortfolioDatePlan {
  const todayUnix = utcDateUnix(input.todayIso);
  const tasksByTicket = new Map<string, PortfolioTaskRow[]>();

  for (const task of input.tasks) {
    const current = tasksByTicket.get(task.ticketId) ?? [];
    current.push(task);
    tasksByTicket.set(task.ticketId, current);
  }

  const demoOpenTasks = input.tasks
    .filter(
      (task) => task.assigneeId === input.demoUserId && task.completed === 0,
    )
    .slice()
    .sort((left, right) => compareIds(left.id, right.id));

  const taskDueById = new Map<string, number>();
  let demoOverdueCount = 0;
  let demoTodayCount = 0;
  let upcomingOffset = 1;

  for (const [index, task] of demoOpenTasks.entries()) {
    if (index < DEMO_OVERDUE_TASK_TARGET) {
      const daysAgo = index % 2 === 0 ? 1 : 2;
      taskDueById.set(
        task.id,
        utcDateUnix(addUtcDays(input.todayIso, -daysAgo)),
      );
      demoOverdueCount += 1;
      continue;
    }

    if (index < DEMO_OVERDUE_TASK_TARGET + DEMO_TODAY_TASK_TARGET) {
      taskDueById.set(task.id, todayUnix);
      demoTodayCount += 1;
      continue;
    }

    taskDueById.set(
      task.id,
      utcDateUnix(addUtcDays(input.todayIso, upcomingOffset)),
    );
    upcomingOffset = upcomingOffset >= 5 ? 1 : upcomingOffset + 1;
  }

  for (const task of input.tasks) {
    if (taskDueById.has(task.id)) {
      continue;
    }

    if (task.completed === 1) {
      taskDueById.set(
        task.id,
        utcDateUnix(addUtcDays(input.todayIso, -DONE_LOOKBACK_DAYS)),
      );
      continue;
    }

    const offset = (task.id.charCodeAt(task.id.length - 1) % 4) + 1;
    taskDueById.set(task.id, utcDateUnix(addUtcDays(input.todayIso, offset)));
  }

  const tickets = input.tickets.map((ticket) => {
    const childDueDates = (tasksByTicket.get(ticket.id) ?? []).map((task) => {
      const dueDate = taskDueById.get(task.id);
      if (dueDate == null) {
        throw new Error(`Missing planned due date for task ${task.id}`);
      }
      return dueDate;
    });
    const maxChildDue =
      childDueDates.length > 0 ? Math.max(...childDueDates) : todayUnix;
    const minimumDue =
      ticket.status === "done"
        ? utcDateUnix(addUtcDays(input.todayIso, -DONE_LOOKBACK_DAYS))
        : utcDateUnix(addUtcDays(input.todayIso, OPEN_TICKET_BUFFER_DAYS));

    return {
      id: ticket.id,
      dueDate: Math.max(maxChildDue, minimumDue),
    };
  });

  const ticketDueById = new Map(
    tickets.map((ticket) => [ticket.id, ticket.dueDate]),
  );

  const tasks = input.tasks.map((task) => {
    const dueDate = taskDueById.get(task.id);
    const ticketDue = ticketDueById.get(task.ticketId);
    if (dueDate == null || ticketDue == null) {
      throw new Error(`Missing planned due date for task ${task.id}`);
    }
    if (dueDate > ticketDue) {
      throw new Error(
        `Task ${task.id} due date exceeds ticket ${task.ticketId}`,
      );
    }
    return { id: task.id, dueDate };
  });

  return {
    tickets,
    tasks,
    demoOverdueCount,
    demoTodayCount,
  };
}
