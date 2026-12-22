import { LineRedactor, redactError } from "./redact.js";
import { readAppliedMigrations, schemaVersion, type QueryRows } from "./schema-version.js";

export type OutputStream = "stdout" | "stderr";

export interface MigrateDeps {
  /** Used only to hide the URL and its password in the output. */
  readonly databaseUrl: string;
  /** Runs "prisma migrate deploy", passing its output on, and resolves with its exit code. */
  readonly runPrisma: (onOutput: (stream: OutputStream, chunk: string) => void) => Promise<number>;
  /** Runs a query against the database, for reading the schema version afterwards. */
  readonly query: QueryRows;
  readonly out: (line: string) => void;
  readonly err: (line: string) => void;
}

/**
 * Applies the pending migrations, then prints the schema version.
 * Every line of output has the database URL and password removed.
 * Resolves with the exit code for the process: 0 on success, 1 on failure.
 */
export async function runMigrations(deps: MigrateDeps): Promise<number> {
  const redactors = {
    stdout: new LineRedactor(deps.databaseUrl),
    stderr: new LineRedactor(deps.databaseUrl),
  };
  const write = (stream: OutputStream, lines: string[]) => {
    for (const line of lines) (stream === "stdout" ? deps.out : deps.err)(line);
  };

  let exitCode: number;
  try {
    exitCode = await deps.runPrisma((stream, chunk) => {
      write(stream, redactors[stream].push(chunk));
    });
  } catch (error) {
    deps.err(`Migration failed: ${redactError(error, deps.databaseUrl).message}`);
    return 1;
  } finally {
    write("stdout", redactors.stdout.flush());
    write("stderr", redactors.stderr.flush());
  }

  if (exitCode !== 0) {
    deps.err(`Migration failed: the migration tool exited with code ${exitCode}.`);
    return 1;
  }

  try {
    const version = schemaVersion(await readAppliedMigrations(deps.query));
    if (version === null) {
      deps.err("Migration failed: no migration is recorded in the database.");
      return 1;
    }
    deps.out(`Schema version: ${version}`);
    return 0;
  } catch (error) {
    deps.err(
      `Migrations ran, but the schema version cannot be read: ${redactError(error, deps.databaseUrl).message}`,
    );
    return 1;
  }
}
