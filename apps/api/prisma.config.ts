import { existsSync, readFileSync } from "node:fs";
import { dirname, isAbsolute, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";
import { defineConfig } from "prisma/config";

// Used only by the Prisma command-line tool (generate, migrate). The app itself gets the
// database URL from the SecretStore.
//
// Where the URL comes from, in order:
// 1. DATABASE_URL, if already set in the environment. Only CI and the integration tests
//    do this, with a throwaway database.
// 2. The file named by DATABASE_URL_FILE: the same secret file the app reads, so the
//    password lives in one place only. Containers set it to /run/secrets/database_url;
//    on a developer machine it comes from the repo-root .env, relative to the repo root.

const rootEnv = fileURLToPath(new URL("../../.env", import.meta.url));

function databaseUrl(): string | undefined {
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL;

  let file = process.env.DATABASE_URL_FILE;
  if (!file && existsSync(rootEnv)) {
    file = parseEnv(readFileSync(rootEnv, "utf8")).DATABASE_URL_FILE;
    if (file && !isAbsolute(file)) file = resolve(dirname(rootEnv), file);
  }
  if (!file || !existsSync(file)) return undefined;
  return readFileSync(file, "utf8").replace(/\r?\n$/, "");
}

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  datasource: { url: databaseUrl() },
});
