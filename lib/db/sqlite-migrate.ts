import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { migrate } from "drizzle-orm/better-sqlite3/migrator";
import { createSqliteDatabase, type SqliteAppDatabase } from "./sqlite";

interface JournalEntry {
  idx: number;
  when: number;
  tag: string;
}

interface JournalFile {
  entries: JournalEntry[];
}

function migrationsFolder(): string {
  return path.join(process.cwd(), "drizzle", "migrations");
}

function readJournal(): JournalFile {
  const journalPath = path.join(migrationsFolder(), "meta", "_journal.json");
  return JSON.parse(fs.readFileSync(journalPath, "utf8")) as JournalFile;
}

function migrationHash(tag: string): string {
  const query = fs.readFileSync(
    path.join(migrationsFolder(), `${tag}.sql`),
    "utf8",
  );
  return crypto.createHash("sha256").update(query).digest("hex");
}

function tableExists(sqlite: Database.Database, name: string): boolean {
  const row = sqlite
    .prepare(
      "SELECT 1 AS present FROM sqlite_master WHERE type = 'table' AND name = ? LIMIT 1",
    )
    .get(name) as { present: number } | undefined;
  return Boolean(row);
}

function columnExists(
  sqlite: Database.Database,
  table: string,
  column: string,
): boolean {
  const rows = sqlite.prepare(`PRAGMA table_info(${table})`).all() as Array<{
    name: string;
  }>;
  return rows.some((row) => row.name === column);
}

function drizzleMigrationCount(sqlite: Database.Database): number {
  if (!tableExists(sqlite, "__drizzle_migrations")) {
    return 0;
  }
  const row = sqlite
    .prepare("SELECT count(*) AS count FROM __drizzle_migrations")
    .get() as { count: number };
  return row.count;
}

function appliedTagsFromSchema(sqlite: Database.Database): string[] {
  if (!tableExists(sqlite, "activities")) {
    return [];
  }

  const tags = ["0000_init_phase2"];
  if (tableExists(sqlite, "accounts")) {
    tags.push("0001_auth_phase3");
  }
  if (columnExists(sqlite, "projects", "visibility")) {
    tags.push("0002_project_visibility");
  }
  if (columnExists(sqlite, "projects", "progress_weights")) {
    tags.push("0003_project_progress_weights");
  }
  if (
    columnExists(sqlite, "tasks", "status_before_done") &&
    columnExists(sqlite, "checklist_items", "due_date")
  ) {
    tags.push("0004_ticket_task_split");
  }
  return tags;
}

/**
 * Local SQLite files created by Wrangler keep `d1_migrations` and an empty
 * `__drizzle_migrations` table. Stamp already-applied schema so Drizzle
 * migrate can continue instead of replaying CREATE TABLE.
 */
export function baselineDrizzleJournalIfNeeded(databasePath: string): void {
  if (databasePath === ":memory:" || !fs.existsSync(databasePath)) {
    return;
  }

  const sqlite = new Database(databasePath);
  try {
    sqlite.pragma("foreign_keys = ON");
    if (drizzleMigrationCount(sqlite) > 0) {
      return;
    }

    const applied = new Set(appliedTagsFromSchema(sqlite));
    if (applied.size === 0) {
      return;
    }

    sqlite.exec(`
      CREATE TABLE IF NOT EXISTS __drizzle_migrations (
        id INTEGER PRIMARY KEY,
        hash text NOT NULL,
        created_at numeric
      )
    `);

    const insert = sqlite.prepare(
      "INSERT INTO __drizzle_migrations (hash, created_at) VALUES (?, ?)",
    );
    for (const entry of readJournal().entries) {
      if (!applied.has(entry.tag)) {
        continue;
      }
      insert.run(migrationHash(entry.tag), entry.when);
    }
  } finally {
    sqlite.close();
  }
}

export function migrateSqliteDatabase(databasePath: string): SqliteAppDatabase {
  baselineDrizzleJournalIfNeeded(databasePath);
  const db = createSqliteDatabase(databasePath);
  migrate(db, { migrationsFolder: migrationsFolder() });
  return db;
}
