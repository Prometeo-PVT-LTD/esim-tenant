import type { SchemaStatus } from "./schema-version.service.js";

export interface SchemaCheckResult {
  readonly ok: boolean;
  /** Errors when not ok; otherwise information and warnings. */
  readonly lines: string[];
}

/**
 * Decides whether the app may start with this database. It may not when the code ships
 * no migrations (a broken build) or when any of them is not applied yet.
 */
export function evaluateSchema(status: SchemaStatus, migrationsDir: string): SchemaCheckResult {
  if (status.code.length === 0) {
    return {
      ok: false,
      lines: [`No migrations found in ${migrationsDir}. The build is incomplete.`],
    };
  }
  if (status.missing.length > 0) {
    return {
      ok: false,
      lines: [
        "The database schema is behind this version of the app. Missing migrations:",
        ...status.missing.map((name) => `  - ${name}`),
        "Run the migrate command first (node dist/migrate.js), then start the app again.",
      ],
    };
  }
  const lines = [`Schema version: ${status.version}`];
  if (status.unknown.length > 0) {
    lines.push(
      "The database has migrations this version does not know (a newer version migrated it):",
      ...status.unknown.map((name) => `  - ${name}`),
    );
  }
  return { ok: true, lines };
}

/**
 * Shortens a database error to one line: drops Prisma's "Invalid `prisma…()` invocation"
 * wrapper and the blank lines, keeping the database's own message.
 */
export function oneLineError(message: string): string {
  const lines = message
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "" && !/^Invalid `prisma\..*` invocation:?$/.test(line));
  return lines.join(" ") || "unknown error";
}
