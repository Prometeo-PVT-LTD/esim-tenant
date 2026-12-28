import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { inject } from "vitest";
import { loadLocalEnvFile } from "../../src/core/config/local-env.js";
import { migrateFromUrlFile } from "../../src/core/database/migrate-command.js";
import { MIGRATIONS_DIR } from "../../src/core/database/schema-version.service.js";
import { readSecretFile } from "../../src/core/secrets/file-secret-store.js";

const SCHEMA_FILE = fileURLToPath(new URL("../../prisma/schema.prisma", import.meta.url));
const PRISMA_CLI = createRequire(import.meta.url).resolve("prisma/build/index.js");

/**
 * The URL of a Postgres user that may create databases: DATABASE_URL in CI, or the file
 * named by DATABASE_URL_FILE (environment, or the repo root .env) on a developer machine.
 */
function adminUrl(): string {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;
  loadLocalEnvFile();
  const file = process.env.DATABASE_URL_FILE;
  if (!file) {
    throw new Error("Set DATABASE_URL (CI) or DATABASE_URL_FILE in the repo root .env.");
  }
  const secret = readSecretFile("DATABASE_URL_FILE", file);
  if ("problem" in secret) throw new Error(secret.problem);
  return secret.value;
}

export interface MigrateResult {
  readonly exitCode: number;
  readonly lines: string[];
}

export interface TestDatabase {
  readonly name: string;
  /** The throwaway database's URL. */
  readonly url: string;
  /** A file holding that URL, as DATABASE_URL_FILE would name it. */
  readonly urlFile: string;
  /** Runs the real migrate command against this database and collects its output. */
  migrate(): Promise<MigrateResult>;
  /**
   * Applies only the named migrations, as an older app version would have, using the
   * migration tool with a temporary folder that holds copies of just those migrations.
   */
  applyOnly(migrationNames: readonly string[]): void;
  drop(): Promise<void>;
}

/** Every test database name starts with this; nothing else is ever created or dropped. */
export const TEST_DATABASE_PREFIX = "esim_tenant_test_";

/** Leftovers younger than this may belong to a run that is still going, so they are kept. */
export const LEFTOVER_AGE_SECONDS = 2 * 60 * 60;

const TIMED_NAME = /^esim_tenant_test_(\d+)_[0-9a-f]+$/;

/** esim_tenant_test_<unix seconds>_<random>: the creation time is part of the name. */
export function newTestDatabaseName(nowSeconds = Math.floor(Date.now() / 1000)): string {
  return `${TEST_DATABASE_PREFIX}${nowSeconds}_${randomBytes(6).toString("hex")}`;
}

/**
 * True for a test database that no running test run can still be using: older than
 * LEFTOVER_AGE_SECONDS, or named by an older version without a creation time. False for
 * every name without the test prefix.
 */
export function isLeftoverTestDatabase(name: string, nowSeconds: number): boolean {
  if (!name.startsWith(TEST_DATABASE_PREFIX)) return false;
  const timed = TIMED_NAME.exec(name);
  if (!timed) return true;
  return nowSeconds - Number(timed[1]) > LEFTOVER_AGE_SECONDS;
}

/** Runs one statement on the admin connection, then disconnects. */
async function onAdmin(admin: string, run: (client: pg.Client) => Promise<unknown>): Promise<void> {
  const client = new pg.Client({ connectionString: admin });
  await client.connect();
  try {
    await run(client);
  } finally {
    await client.end();
  }
}

/** Key of the advisory lock that lets only one copy of the template be made at a time. */
const TEMPLATE_COPY_LOCK = 4_208_808;

/**
 * Creates an empty database with a random name next to the admin one. The real database
 * is never touched. Call drop() when done.
 */
export async function createEmptyTestDatabase(): Promise<TestDatabase> {
  const admin = adminUrl();
  const name = newTestDatabaseName();
  await onAdmin(admin, (client) => client.query(`CREATE DATABASE "${name}"`));
  return testDatabase(admin, name);
}

/**
 * Creates a database as a copy of the run's template (made by the global setup, with every
 * migration applied). Much faster than migrating from scratch.
 */
async function copyTemplate(template: string): Promise<TestDatabase> {
  const admin = adminUrl();
  const name = newTestDatabaseName();
  await onAdmin(admin, async (client) => {
    // Postgres refuses a copy while another one is reading the same template.
    await client.query("SELECT pg_advisory_lock($1)", [TEMPLATE_COPY_LOCK]);
    try {
      await client.query(`CREATE DATABASE "${name}" TEMPLATE "${template}"`);
    } finally {
      await client.query("SELECT pg_advisory_unlock($1)", [TEMPLATE_COPY_LOCK]);
    }
  });
  return testDatabase(admin, name);
}

function testDatabase(admin: string, name: string): TestDatabase {
  const url = new URL(admin);
  url.pathname = `/${name}`;
  const dir = mkdtempSync(join(tmpdir(), "tenant-test-db-"));
  const urlFile = join(dir, "database_url");
  writeFileSync(urlFile, `${url.toString()}\n`, { mode: 0o600 });

  return {
    name,
    url: url.toString(),
    urlFile,
    async migrate() {
      const lines: string[] = [];
      const exitCode = await migrateFromUrlFile(urlFile, {
        out: (line) => lines.push(line),
        err: (line) => lines.push(line),
      });
      return { exitCode, lines };
    },
    applyOnly(migrationNames) {
      const work = mkdtempSync(join(tmpdir(), "tenant-test-migrations-"));
      try {
        const folder = join(work, "migrations");
        mkdirSync(folder);
        cpSync(join(MIGRATIONS_DIR, "migration_lock.toml"), join(folder, "migration_lock.toml"));
        for (const name of migrationNames) {
          cpSync(join(MIGRATIONS_DIR, name), join(folder, name), { recursive: true });
        }
        const config = join(work, "prisma.config.mjs");
        // The URL comes from the environment of this one call; it is never written to disk.
        writeFileSync(
          config,
          [
            "export default {",
            `  schema: ${JSON.stringify(SCHEMA_FILE)},`,
            `  migrations: { path: ${JSON.stringify(folder)} },`,
            "  datasource: { url: process.env.DATABASE_URL },",
            "};",
            "",
          ].join("\n"),
        );
        const result = spawnSync(
          process.execPath,
          [PRISMA_CLI, "migrate", "deploy", "--config", config],
          {
            env: {
              ...process.env,
              DATABASE_URL: url.toString(),
              PRISMA_HIDE_UPDATE_MESSAGE: "1",
              CHECKPOINT_DISABLE: "1",
            },
            encoding: "utf8",
          },
        );
        if (result.status !== 0) throw new Error(`Applying ${migrationNames.join(", ")} failed.`);
      } finally {
        rmSync(work, { recursive: true, force: true });
      }
    },
    async drop() {
      rmSync(dir, { recursive: true, force: true });
      await onAdmin(admin, (client) =>
        client.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`),
      );
    },
  };
}

/** An empty database with every migration applied by the real migrate command. */
export async function createMigratedTestDatabase(): Promise<TestDatabase> {
  const db = await createEmptyTestDatabase();
  const result = await db.migrate();
  if (result.exitCode !== 0) {
    await db.drop();
    throw new Error(`Migrations failed:\n${result.lines.join("\n")}`);
  }
  return db;
}

/**
 * A database with every migration applied: a copy of the run's template when the global
 * setup made one (the normal case), otherwise migrated from scratch.
 */
export async function createTestDatabase(): Promise<TestDatabase> {
  const template = inject("templateDatabase");
  return template ? copyTemplate(template) : createMigratedTestDatabase();
}

/** Drops the leftovers of earlier runs (see isLeftoverTestDatabase). Returns their names. */
export async function dropLeftoverTestDatabases(): Promise<string[]> {
  const admin = adminUrl();
  const now = Math.floor(Date.now() / 1000);
  const dropped: string[] = [];
  await onAdmin(admin, async (client) => {
    // "_" matches any character in LIKE, so the prefix is escaped; the name is checked again
    // by isLeftoverTestDatabase before anything is dropped.
    const { rows } = await client.query<{ datname: string }>(
      `SELECT datname FROM pg_database WHERE datname LIKE 'esim\\_tenant\\_test\\_%'`,
    );
    for (const { datname } of rows) {
      if (!isLeftoverTestDatabase(datname, now)) continue;
      await client.query(`DROP DATABASE IF EXISTS "${datname}" WITH (FORCE)`);
      dropped.push(datname);
    }
  });
  return dropped;
}

/**
 * Closes every connection to the template and blocks new ones, so copies can always be
 * made. Copying does not need a connection to the template.
 */
export async function sealTemplate(name: string): Promise<void> {
  await onAdmin(adminUrl(), async (client) => {
    await client.query(`ALTER DATABASE "${name}" WITH ALLOW_CONNECTIONS false`);
    await client.query(
      "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1",
      [name],
    );
  });
}
