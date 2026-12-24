/**
 * Refresh deadlines for portfolio demo projects on production D1.
 * Does NOT wipe workspaces and does NOT touch personal projects.
 *
 * Dry-run (default):
 *   pnpm db:refresh-portfolio-dates:prod
 *
 * Apply:
 *   CONFIRM_PROD_PORTFOLIO_DATES=yes pnpm db:refresh-portfolio-dates:prod
 */
import { DEMO_USER_EMAIL } from "../lib/db/demo-credentials";
import {
  PORTFOLIO_PROJECT_NAMES,
  planPortfolioDateRefresh,
  utcTodayIso,
  type PortfolioTaskRow,
  type PortfolioTicketRow,
} from "../lib/db/portfolio-date-refresh";
import { createHttpD1Database, resolveCloudflareApiToken } from "./http-d1";

const PROD_D1_DATABASE_ID = "69660894-ce1e-4095-87fb-e1e065f95d1d";
const DEFAULT_ACCOUNT_ID = "c632c87c9894bb706fffa68716010ab5";
const DAY = 24 * 60 * 60;

interface ProjectRow {
  id: string;
  name: string;
  deadline: number | null;
}

interface TicketQueryRow {
  id: string;
  project_id: string;
  status: string;
}

interface TaskQueryRow {
  id: string;
  task_id: string;
  assignee_id: string;
  completed: number;
}

async function main() {
  const apply = process.env.CONFIRM_PROD_PORTFOLIO_DATES === "yes";
  const accountId =
    process.env.CLOUDFLARE_ACCOUNT_ID?.trim() || DEFAULT_ACCOUNT_ID;
  const databaseId =
    process.env.CLOUDFLARE_D1_DATABASE_ID?.trim() || PROD_D1_DATABASE_ID;
  const apiToken = resolveCloudflareApiToken();
  const db = createHttpD1Database({ accountId, databaseId, apiToken });

  const placeholders = PORTFOLIO_PROJECT_NAMES.map(() => "?").join(", ");
  const todayIso = utcTodayIso();
  const now = Math.floor(Date.now() / 1000);

  const demoUser = await db
    .prepare(`SELECT id FROM users WHERE email = ?`)
    .bind(DEMO_USER_EMAIL)
    .first<{ id: string }>();

  if (!demoUser?.id) {
    throw new Error(
      `Demo user ${DEMO_USER_EMAIL} was not found in production.`,
    );
  }

  const portfolio = await db
    .prepare(
      `SELECT id, name, deadline
       FROM projects
       WHERE name IN (${placeholders})
       ORDER BY name`,
    )
    .bind(...PORTFOLIO_PROJECT_NAMES)
    .all<ProjectRow>();

  const personal = await db
    .prepare(
      `SELECT COUNT(*) AS count
       FROM projects
       WHERE name NOT IN (${placeholders})`,
    )
    .bind(...PORTFOLIO_PROJECT_NAMES)
    .first<{ count: number }>();

  const foundNames = new Set(portfolio.results.map((row) => row.name));
  const missing = PORTFOLIO_PROJECT_NAMES.filter(
    (name) => !foundNames.has(name),
  );

  if (missing.length > 0) {
    throw new Error(
      `Missing portfolio projects in production: ${missing.join(", ")}`,
    );
  }

  if (portfolio.results.length !== PORTFOLIO_PROJECT_NAMES.length) {
    throw new Error(
      `Expected ${PORTFOLIO_PROJECT_NAMES.length} portfolio projects, found ${portfolio.results.length}`,
    );
  }

  const tickets: PortfolioTicketRow[] = [];
  const tasks: PortfolioTaskRow[] = [];

  for (const project of portfolio.results) {
    const projectTickets = await db
      .prepare(
        `SELECT id, project_id, status
         FROM tasks
         WHERE project_id = ? AND archived_at IS NULL
         ORDER BY position ASC, created_at ASC`,
      )
      .bind(project.id)
      .all<TicketQueryRow>();

    for (const ticket of projectTickets.results) {
      tickets.push({
        id: ticket.id,
        projectId: ticket.project_id,
        status: ticket.status,
      });
    }

    const projectTasks = await db
      .prepare(
        `SELECT checklist_items.id, checklist_items.task_id,
                checklist_items.assignee_id, checklist_items.completed
         FROM checklist_items
         INNER JOIN tasks ON tasks.id = checklist_items.task_id
         WHERE tasks.project_id = ? AND tasks.archived_at IS NULL
         ORDER BY checklist_items.position ASC, checklist_items.created_at ASC`,
      )
      .bind(project.id)
      .all<TaskQueryRow>();

    for (const task of projectTasks.results) {
      tasks.push({
        id: task.id,
        ticketId: task.task_id,
        assigneeId: task.assignee_id,
        completed: Number(task.completed),
      });
    }
  }

  const plan = planPortfolioDateRefresh({
    todayIso,
    demoUserId: demoUser.id,
    tickets,
    tasks,
  });

  console.log(
    JSON.stringify(
      {
        mode: apply ? "apply" : "dry-run",
        todayIso,
        portfolioFound: portfolio.results.length,
        personalProjectsUntouched: Number(personal?.count ?? 0),
        ticketCount: tickets.length,
        taskCount: tasks.length,
        demoOverdueCount: plan.demoOverdueCount,
        demoTodayCount: plan.demoTodayCount,
        missing,
        portfolioBefore: portfolio.results.map((row) => ({
          name: row.name,
          deadline: row.deadline
            ? new Date(row.deadline * 1000).toISOString()
            : null,
        })),
      },
      null,
      2,
    ),
  );

  if (!apply) {
    console.log(
      "Dry-run only. Re-run with CONFIRM_PROD_PORTFOLIO_DATES=yes to apply.",
    );
    return;
  }

  let updatedProjects = 0;
  let updatedTickets = 0;
  let updatedTasks = 0;
  const ticketDueById = new Map(
    plan.tickets.map((ticket) => [ticket.id, ticket.dueDate]),
  );
  const taskDueById = new Map(
    plan.tasks.map((task) => [task.id, task.dueDate]),
  );

  for (const [index, name] of PORTFOLIO_PROJECT_NAMES.entries()) {
    const project = portfolio.results.find((row) => row.name === name);
    if (!project) {
      continue;
    }

    const startDate = now - (30 - index) * DAY;
    const deadline = now + (14 + index * 3) * DAY;

    await db
      .prepare(
        `UPDATE projects
         SET start_date = ?, deadline = ?, updated_at = ?
         WHERE id = ?`,
      )
      .bind(startDate, deadline, now, project.id)
      .run();
    updatedProjects += 1;
  }

  for (const ticket of tickets) {
    const dueDate = ticketDueById.get(ticket.id);
    if (dueDate == null) {
      throw new Error(`Missing planned due date for ticket ${ticket.id}`);
    }
    await db
      .prepare(
        `UPDATE tasks
         SET due_date = ?, updated_at = ?
         WHERE id = ?`,
      )
      .bind(dueDate, now, ticket.id)
      .run();
    updatedTickets += 1;
  }

  for (const task of tasks) {
    const dueDate = taskDueById.get(task.id);
    if (dueDate == null) {
      throw new Error(`Missing planned due date for task ${task.id}`);
    }
    await db
      .prepare(
        `UPDATE checklist_items
         SET due_date = ?, updated_at = ?
         WHERE id = ?`,
      )
      .bind(dueDate, now, task.id)
      .run();
    updatedTasks += 1;
  }

  const after = await db
    .prepare(
      `SELECT id, name, deadline
       FROM projects
       WHERE name IN (${placeholders})
       ORDER BY name`,
    )
    .bind(...PORTFOLIO_PROJECT_NAMES)
    .all<ProjectRow>();

  const personalAfter = await db
    .prepare(
      `SELECT COUNT(*) AS count
       FROM projects
       WHERE name NOT IN (${placeholders})`,
    )
    .bind(...PORTFOLIO_PROJECT_NAMES)
    .first<{ count: number }>();

  console.log(
    JSON.stringify(
      {
        updatedProjects,
        updatedTickets,
        updatedTasks,
        personalProjectsAfter: Number(personalAfter?.count ?? 0),
        portfolioAfter: after.results.map((row) => ({
          name: row.name,
          deadline: row.deadline
            ? new Date(row.deadline * 1000).toISOString()
            : null,
        })),
      },
      null,
      2,
    ),
  );
}

main().catch((error: unknown) => {
  console.error(error);
  process.exit(1);
});
