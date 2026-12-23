import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Database from "better-sqlite3";
import { afterEach, describe, expect, it } from "vitest";
import { migrateSqliteDatabase } from "@/lib/db/sqlite-migrate";
import type { SqliteAppDatabase } from "@/lib/db/sqlite";

function closeDatabase(db: SqliteAppDatabase) {
  (db as SqliteAppDatabase & { $client: Database.Database }).$client.close();
}

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
  tempDirs.length = 0;
});

describe("migrateSqliteDatabase", () => {
  it("does not replay CREATE TABLE when the Drizzle journal is empty", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sqlite-migrate-"));
    tempDirs.push(dir);
    const databasePath = path.join(dir, "local.sqlite");

    const first = migrateSqliteDatabase(databasePath);
    closeDatabase(first);

    const sqlite = new Database(databasePath);
    sqlite.exec("DELETE FROM __drizzle_migrations");
    sqlite.close();

    const second = migrateSqliteDatabase(databasePath);
    closeDatabase(second);

    const migrated = new Database(databasePath);
    const journalCount = migrated
      .prepare("SELECT count(*) AS count FROM __drizzle_migrations")
      .get() as { count: number };
    const taskColumns = migrated
      .prepare("PRAGMA table_info(tasks)")
      .all() as Array<{ name: string }>;
    migrated.close();

    expect(journalCount.count).toBeGreaterThan(0);
    expect(
      taskColumns.some((column) => column.name === "status_before_done"),
    ).toBe(true);
  });
});
