import { describe, expect, it } from "vitest";
import { type MigrateDeps, runMigrations } from "../src/core/database/migrate-runner.js";
import type { QueryRows } from "../src/core/database/schema-version.js";

// Made-up connection details, never real ones.
const PASSWORD = "made-up-secret-pw";
const DATABASE_URL = `postgresql://test-user:${PASSWORD}@db.example:5432/test`;

/** A fake database whose migrations table holds these names (none: no table yet). */
const applied =
  (...names: string[]): QueryRows =>
  async (sql) =>
    sql.includes("to_regclass")
      ? { rows: [{ present: names.length > 0 }] }
      : { rows: names.map((migration_name) => ({ migration_name })) };

function harness(overrides: Partial<MigrateDeps>) {
  const out: string[] = [];
  const err: string[] = [];
  const deps: MigrateDeps = {
    databaseUrl: DATABASE_URL,
    runPrisma: async () => 0,
    query: applied("20261222000000_init"),
    out: (line) => out.push(line),
    err: (line) => err.push(line),
    ...overrides,
  };
  return { deps, out, err, all: () => [...out, ...err].join("\n") };
}

describe("runMigrations", () => {
  it("prints the schema version as the last line and exits with 0", async () => {
    const h = harness({
      runPrisma: async (onOutput) => {
        onOutput("stdout", "1 migration found in prisma/migrations\n");
        onOutput("stdout", "All migrations have been successfully applied.\n");
        return 0;
      },
    });
    expect(await runMigrations(h.deps)).toBe(0);
    expect(h.out.at(-1)).toBe("Schema version: 20261222000000_init");
    expect(h.err).toEqual([]);
  });

  it("never shows the URL or password in the tool's output", async () => {
    const h = harness({
      runPrisma: async (onOutput) => {
        onOutput("stderr", `Error: cannot reach ${DATABASE_URL.slice(0, 30)}`);
        onOutput("stderr", `${DATABASE_URL.slice(30)}\npassword ${PASSWORD.slice(0, 5)}`);
        onOutput("stderr", `${PASSWORD.slice(5)} rejected`);
        return 1;
      },
    });
    expect(await runMigrations(h.deps)).toBe(1);
    expect(h.all()).not.toContain(PASSWORD);
    expect(h.err).toContain("Error: cannot reach [hidden]");
    expect(h.err).toContain("password [hidden] rejected");
  });

  it("fails when the tool exits with an error, without reading the version", async () => {
    let queried = false;
    const h = harness({
      runPrisma: async () => 1,
      query: async () => {
        queried = true;
        return { rows: [] };
      },
    });
    expect(await runMigrations(h.deps)).toBe(1);
    expect(queried).toBe(false);
    expect(h.err.at(-1)).toBe("Migration failed: the migration tool exited with code 1.");
  });

  it("fails when the tool cannot be started, hiding the URL in the message", async () => {
    const h = harness({
      runPrisma: async () => {
        throw new Error(`spawn failed for ${DATABASE_URL}`);
      },
    });
    expect(await runMigrations(h.deps)).toBe(1);
    expect(h.all()).not.toContain(PASSWORD);
    expect(h.err.at(-1)).toBe("Migration failed: spawn failed for [hidden]");
  });

  it("fails when the version cannot be read, hiding the URL in the message", async () => {
    const h = harness({
      query: async () => {
        throw new Error(`connection to ${DATABASE_URL} lost`);
      },
    });
    expect(await runMigrations(h.deps)).toBe(1);
    expect(h.all()).not.toContain(PASSWORD);
    expect(h.err.at(-1)).toBe(
      "Migrations ran, but the schema version cannot be read: connection to [hidden] lost",
    );
  });

  it("fails when no migration is recorded", async () => {
    const h = harness({ query: applied() });
    expect(await runMigrations(h.deps)).toBe(1);
    expect(h.err.at(-1)).toBe("Migration failed: no migration is recorded in the database.");
  });
});
