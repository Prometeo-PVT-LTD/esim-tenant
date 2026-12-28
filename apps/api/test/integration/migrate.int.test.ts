import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { migrateFromUrlFile } from "../../src/core/database/migrate-command.js";
import { PrismaService } from "../../src/core/database/prisma.service.js";
import { evaluateSchema } from "../../src/core/database/schema-check.js";
import {
  MIGRATIONS_DIR,
  SchemaVersionService,
} from "../../src/core/database/schema-version.service.js";
import type { SecretStore } from "../../src/core/secrets/secret-store.js";
import { createEmptyTestDatabase, type TestDatabase } from "../support/database.js";

const INIT = "20261222000000_init";

let db: TestDatabase;
let prisma: PrismaService;
let schema: SchemaVersionService;

beforeAll(async () => {
  db = await createEmptyTestDatabase();
  const secrets: SecretStore = { get: () => db.url };
  prisma = new PrismaService(secrets);
  schema = new SchemaVersionService(prisma, secrets, MIGRATIONS_DIR);
});

afterAll(async () => {
  await prisma?.$disconnect();
  await db?.drop();
});

/** Every way the URL's password could appear in output. */
function passwordForms(url: string): string[] {
  const password = new URL(url).password;
  return password ? [password, decodeURIComponent(password), url] : [url];
}

// The tests run in order: empty database → migrate → migrate again.
describe("migrate command and startup check", () => {
  it("stops startup on an empty database, listing the missing migrations", async () => {
    const status = await schema.status();
    expect(status).toMatchObject({ version: null, missing: expect.arrayContaining([INIT]) });
    const result = evaluateSchema(status, MIGRATIONS_DIR);
    expect(result.ok).toBe(false);
    expect(result.lines).toContain(`  - ${INIT}`);
  });

  it("applies every migration and prints the schema version last", async () => {
    const { exitCode, lines } = await db.migrate();
    expect(exitCode).toBe(0);
    expect(lines).toContain("All migrations have been successfully applied.");
    expect(lines.at(-1)).toMatch(/^Schema version: \d{14}_/);
    for (const secret of passwordForms(db.url)) expect(lines.join("\n")).not.toContain(secret);
  });

  it("applies nothing the second time", async () => {
    const { exitCode, lines } = await db.migrate();
    expect(exitCode).toBe(0);
    expect(lines).toContain("No pending migrations to apply.");
    expect(lines.at(-1)).toMatch(/^Schema version: /);
  });

  it("allows startup once the database is up to date", async () => {
    const status = await schema.status();
    expect(status.missing).toEqual([]);
    expect(status.version).toBe(status.code.at(-1));
    expect(evaluateSchema(status, MIGRATIONS_DIR).ok).toBe(true);
  });

  it("upgrades a database that has only the init migration", async () => {
    const old = await createEmptyTestDatabase();
    const oldPrisma = new PrismaService({ get: () => old.url });
    try {
      old.applyOnly([INIT]);
      const oldSchema = new SchemaVersionService(oldPrisma, { get: () => old.url }, MIGRATIONS_DIR);

      // the app refuses to start and names the migrations that are missing
      const before = await oldSchema.status();
      const later = before.code.filter((name) => name !== INIT);
      expect(later.length).toBeGreaterThan(0);
      expect(before).toMatchObject({ version: INIT, missing: later });
      expect(evaluateSchema(before, MIGRATIONS_DIR).ok).toBe(false);

      // the migrate command applies only the missing ones
      const { exitCode, lines } = await old.migrate();
      expect(exitCode).toBe(0);
      for (const name of later) expect(lines.join("\n")).toContain(name);
      expect(lines.join("\n")).not.toContain(`Applying migration \`${INIT}\``);

      const after = await oldSchema.status();
      expect(after).toMatchObject({ version: later.at(-1), missing: [] });
      expect(evaluateSchema(after, MIGRATIONS_DIR).ok).toBe(true);
    } finally {
      await oldPrisma.$disconnect();
      await old.drop();
    }
  });

  it("fails on a wrong password without showing it", async () => {
    const wrong = new URL(db.url);
    wrong.password = "made-up-wrong-password";
    const dir = mkdtempSync(join(tmpdir(), "tenant-test-url-"));
    const file = join(dir, "database_url");
    writeFileSync(file, `${wrong.toString()}\n`, { mode: 0o600 });
    const lines: string[] = [];
    try {
      const exitCode = await migrateFromUrlFile(file, {
        out: (line) => lines.push(line),
        err: (line) => lines.push(line),
      });
      expect(exitCode).toBe(1);
      expect(lines.at(-1)).toBe("Migration failed: the migration tool exited with code 1.");
      expect(lines.join("\n")).not.toContain("made-up-wrong-password");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
