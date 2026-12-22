import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  compareMigrations,
  readAppliedMigrations,
  readCodeMigrations,
  schemaVersion,
} from "../src/core/database/schema-version.js";

describe("readAppliedMigrations", () => {
  it("returns the applied migration names, oldest first", async () => {
    const sent: string[] = [];
    const names = await readAppliedMigrations(async (sql) => {
      sent.push(sql);
      return sql.includes("to_regclass")
        ? { rows: [{ present: true }] }
        : {
            rows: [
              { migration_name: "20261222000000_init" },
              { migration_name: "20270105000000_next" },
            ],
          };
    });
    expect(names).toEqual(["20261222000000_init", "20270105000000_next"]);
    expect(sent[1]).toContain("finished_at IS NOT NULL");
    expect(sent[1]).toContain("rolled_back_at IS NULL");
    expect(sent[1]).toContain("ORDER BY migration_name");
  });

  it("returns an empty list, without querying it, when the migrations table does not exist", async () => {
    const sent: string[] = [];
    const names = await readAppliedMigrations(async (sql) => {
      sent.push(sql);
      return { rows: [{ present: false }] };
    });
    expect(names).toEqual([]);
    expect(sent).toHaveLength(1);
  });

  it("passes errors on", async () => {
    await expect(
      readAppliedMigrations(async () => {
        throw new Error("connection refused");
      }),
    ).rejects.toThrow("connection refused");
  });
});

describe("readCodeMigrations", () => {
  let dir: string | undefined;
  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
    dir = undefined;
  });

  function folder(entries: Record<string, boolean>): string {
    dir = mkdtempSync(join(tmpdir(), "migrations-"));
    for (const [name, withSql] of Object.entries(entries)) {
      mkdirSync(join(dir, name));
      if (withSql) writeFileSync(join(dir, name, "migration.sql"), "SELECT 1;\n");
    }
    writeFileSync(join(dir, "migration_lock.toml"), 'provider = "postgresql"\n');
    return dir;
  }

  it("lists migration folders with a migration.sql, oldest first", () => {
    const path = folder({
      "20270105000000_next": true,
      "20261222000000_init": true,
      "20270201000000_empty": false,
      not_a_migration: true,
    });
    expect(readCodeMigrations(path)).toEqual(["20261222000000_init", "20270105000000_next"]);
  });

  it("returns an empty list when the folder does not exist", () => {
    expect(readCodeMigrations(join(tmpdir(), "does-not-exist-migrations"))).toEqual([]);
  });

  it("finds this repo's init migration", () => {
    const repoMigrations = join(import.meta.dirname, "..", "prisma", "migrations");
    expect(readCodeMigrations(repoMigrations)).toContain("20261222000000_init");
  });
});

describe("schemaVersion", () => {
  it("is the newest applied migration", () => {
    expect(schemaVersion(["20261222000000_init", "20270105000000_next"])).toBe(
      "20270105000000_next",
    );
  });

  it("is null when nothing was applied", () => {
    expect(schemaVersion([])).toBeNull();
  });
});

describe("compareMigrations", () => {
  const INIT = "20261222000000_init";
  const NEXT = "20270105000000_next";

  it("finds nothing when the database matches the code", () => {
    expect(compareMigrations([INIT, NEXT], [INIT, NEXT])).toEqual({ missing: [], unknown: [] });
  });

  it("lists migrations the database is missing", () => {
    expect(compareMigrations([INIT, NEXT], [INIT])).toEqual({ missing: [NEXT], unknown: [] });
    expect(compareMigrations([INIT], [])).toEqual({ missing: [INIT], unknown: [] });
  });

  it("lists migrations the code does not know (a newer version migrated the database)", () => {
    expect(compareMigrations([INIT], [INIT, NEXT])).toEqual({ missing: [], unknown: [NEXT] });
  });
});
