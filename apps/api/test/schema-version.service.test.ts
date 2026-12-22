import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { PrismaService } from "../src/core/database/prisma.service.js";
import { DatabaseError } from "../src/core/database/redact.js";
import { SchemaVersionService } from "../src/core/database/schema-version.service.js";
import type { SecretStore } from "../src/core/secrets/secret-store.js";

// Made-up connection details, never real ones.
const PASSWORD = "made-up-db-password";
const DATABASE_URL = `postgresql://test-user:${PASSWORD}@localhost:5432/test`;
const secrets: SecretStore = { get: () => DATABASE_URL };

let dir: string | undefined;
afterEach(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
  dir = undefined;
});

function migrationsFolder(...names: string[]): string {
  dir = mkdtempSync(join(tmpdir(), "migrations-"));
  for (const name of names) {
    mkdirSync(join(dir, name));
    writeFileSync(join(dir, name, "migration.sql"), "SELECT 1;\n");
  }
  return dir;
}

function fakePrisma(query: (sql: string) => Promise<unknown>): PrismaService {
  return { $queryRawUnsafe: query } as unknown as PrismaService;
}

describe("SchemaVersionService", () => {
  it("reports the version and the missing migrations", async () => {
    const prisma = fakePrisma(async (sql) =>
      sql.includes("to_regclass")
        ? [{ present: true }]
        : [{ migration_name: "20261222000000_init" }],
    );
    const service = new SchemaVersionService(
      prisma,
      secrets,
      migrationsFolder("20261222000000_init", "20270105000000_next"),
    );
    expect(await service.status()).toEqual({
      version: "20261222000000_init",
      code: ["20261222000000_init", "20270105000000_next"],
      missing: ["20270105000000_next"],
      unknown: [],
    });
  });

  it("hides the database URL and password in errors", async () => {
    const prisma = fakePrisma(async () => {
      throw new Error(`cannot connect to ${DATABASE_URL} (password ${PASSWORD})`);
    });
    const service = new SchemaVersionService(prisma, secrets, migrationsFolder());
    const error = await service.status().catch((e: unknown) => e);
    expect(error).toBeInstanceOf(DatabaseError);
    expect(String((error as Error).message)).not.toContain(PASSWORD);
    expect(String((error as Error).stack)).not.toContain(PASSWORD);
  });
});
