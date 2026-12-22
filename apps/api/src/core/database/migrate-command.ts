import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import pg from "pg";
import { readSecretFile } from "../secrets/file-secret-store.js";
import { runMigrations } from "./migrate-runner.js";

/** The api folder: it holds prisma.config.ts and prisma/ (from src/ or dist/). */
const APP_DIR = fileURLToPath(new URL("../../..", import.meta.url));
const PRISMA_CLI = createRequire(import.meta.url).resolve("prisma/build/index.js");

export interface CommandOutput {
  out(line: string): void;
  err(line: string): void;
}

const CONSOLE: CommandOutput = {
  out: (line) => console.log(line),
  err: (line) => console.error(line),
};

/**
 * The migrate command: applies the pending migrations to the database whose URL is in
 * urlFile, then prints the schema version. Resolves with the process exit code.
 * The URL is never put in an environment variable and never appears in the output.
 */
export async function migrateFromUrlFile(
  urlFile: string | undefined,
  output: CommandOutput = CONSOLE,
): Promise<number> {
  const path = urlFile?.trim();
  if (!path) {
    output.err("Invalid secrets. Fix these settings:\n  - DATABASE_URL_FILE: missing");
    return 1;
  }
  const secret = readSecretFile("DATABASE_URL_FILE", path);
  if ("problem" in secret) {
    output.err(`Invalid secrets. Fix these settings:\n  - ${secret.problem}`);
    return 1;
  }
  const databaseUrl = secret.value;

  // The tool reads the URL from the file (prisma.config.ts). A DATABASE_URL left in the
  // environment would win over the file, so it is never passed on.
  const childEnv: NodeJS.ProcessEnv = {
    ...process.env,
    DATABASE_URL_FILE: path,
    PRISMA_HIDE_UPDATE_MESSAGE: "1",
    CHECKPOINT_DISABLE: "1",
  };
  delete childEnv.DATABASE_URL;

  return runMigrations({
    databaseUrl,
    runPrisma: (onOutput) =>
      new Promise((resolve, reject) => {
        const child = spawn(process.execPath, [PRISMA_CLI, "migrate", "deploy"], {
          cwd: APP_DIR,
          env: childEnv,
          stdio: ["ignore", "pipe", "pipe"],
        });
        child.stdout.setEncoding("utf8").on("data", (chunk: string) => onOutput("stdout", chunk));
        child.stderr.setEncoding("utf8").on("data", (chunk: string) => onOutput("stderr", chunk));
        child.on("error", reject);
        child.on("close", (code) => resolve(code ?? 1));
      }),
    query: async (sql) => {
      const client = new pg.Client({ connectionString: databaseUrl });
      await client.connect();
      try {
        return await client.query(sql);
      } finally {
        await client.end();
      }
    },
    out: (line) => output.out(line),
    err: (line) => output.err(line),
  });
}
