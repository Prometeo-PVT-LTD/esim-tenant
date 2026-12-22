import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";

/** Runs one SQL query and returns its rows. */
export type QueryRows = (sql: string) => Promise<{ rows: Record<string, unknown>[] }>;

/** A migration folder name: a 14-digit date and time, then a name, e.g. 20261222000000_init. */
const MIGRATION_NAME = /^\d{14}_[a-z0-9_]+$/;

/**
 * The names of the migrations applied to the database, oldest first. A migration counts
 * once it has finished and was not rolled back. An empty list means none were applied
 * (the migrations table does not exist yet).
 */
export async function readAppliedMigrations(query: QueryRows): Promise<string[]> {
  const table = await query(`SELECT to_regclass('"_prisma_migrations"') IS NOT NULL AS present`);
  if (table.rows[0]?.present !== true) return [];
  const { rows } = await query(
    `SELECT migration_name FROM "_prisma_migrations"
     WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL
     ORDER BY migration_name`,
  );
  return rows.map((row) => String(row.migration_name));
}

/**
 * The migrations shipped with this version of the code: the folders in prisma/migrations
 * that hold a migration.sql, oldest first.
 */
export function readCodeMigrations(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && MIGRATION_NAME.test(entry.name))
    .filter((entry) => existsSync(join(dir, entry.name, "migration.sql")))
    .map((entry) => entry.name)
    .sort();
}

/**
 * The database's schema version: the name of the newest applied migration, or null when
 * none was applied. Migration names start with their date, so the newest sorts last.
 */
export function schemaVersion(applied: readonly string[]): string | null {
  return applied.at(-1) ?? null;
}

export interface SchemaComparison {
  /** In the code but not applied: the database is behind, the app must not start. */
  readonly missing: string[];
  /** Applied but not in the code: a newer version migrated the database (allowed). */
  readonly unknown: string[];
}

export function compareMigrations(
  code: readonly string[],
  applied: readonly string[],
): SchemaComparison {
  const appliedSet = new Set(applied);
  const codeSet = new Set(code);
  return {
    missing: code.filter((name) => !appliedSet.has(name)),
    unknown: applied.filter((name) => !codeSet.has(name)),
  };
}
