import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pg from "pg";
import { loadLocalEnvFile } from "../../src/core/config/local-env.js";
import { migrateFromUrlFile } from "../../src/core/database/migrate-command.js";
import { readSecretFile } from "../../src/core/secrets/file-secret-store.js";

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
  /** The throwaway database's URL. */
  readonly url: string;
  /** A file holding that URL, as DATABASE_URL_FILE would name it. */
  readonly urlFile: string;
  /** Runs the real migrate command against this database and collects its output. */
  migrate(): Promise<MigrateResult>;
  drop(): Promise<void>;
}

/**
 * Creates an empty database with a random name next to the admin one. The real database
 * is never touched. Call drop() when done.
 */
export async function createEmptyTestDatabase(): Promise<TestDatabase> {
  const admin = adminUrl();
  const name = `esim_tenant_test_${randomBytes(6).toString("hex")}`;

  const adminClient = new pg.Client({ connectionString: admin });
  await adminClient.connect();
  await adminClient.query(`CREATE DATABASE "${name}"`);
  await adminClient.end();

  const url = new URL(admin);
  url.pathname = `/${name}`;
  const dir = mkdtempSync(join(tmpdir(), "tenant-test-db-"));
  const urlFile = join(dir, "database_url");
  writeFileSync(urlFile, `${url.toString()}\n`, { mode: 0o600 });

  return {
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
    async drop() {
      rmSync(dir, { recursive: true, force: true });
      const client = new pg.Client({ connectionString: admin });
      await client.connect();
      await client.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
      await client.end();
    },
  };
}

/** An empty database with every migration applied, using the real migrate command. */
export async function createTestDatabase(): Promise<TestDatabase> {
  const db = await createEmptyTestDatabase();
  const result = await db.migrate();
  if (result.exitCode !== 0) {
    await db.drop();
    throw new Error(`Migrations failed:\n${result.lines.join("\n")}`);
  }
  return db;
}
