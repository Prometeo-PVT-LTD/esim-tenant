/**
 * Removes a database URL, and the password inside it, from a piece of text.
 * Used on every error message and every line of tool output that could contain it.
 */
export function redactDatabaseUrl(text: string, databaseUrl: string): string {
  const secrets = new Set<string>([databaseUrl]);
  try {
    const password = new URL(databaseUrl).password;
    if (password) {
      secrets.add(password);
      secrets.add(decodeURIComponent(password));
    }
  } catch {
    // not a parseable URL: only the whole string is removed
  }
  let result = text;
  // longest first, so the whole URL is replaced before its password alone
  for (const secret of [...secrets].sort((a, b) => b.length - a.length)) {
    if (secret) result = result.split(secret).join("[hidden]");
  }
  return result;
}

/** Thrown in place of a database error whose message could contain the URL or password. */
export class DatabaseError extends Error {
  override readonly name = "DatabaseError";
}

/** A copy of an error with the URL and password removed from its message and stack. */
export function redactError(error: unknown, databaseUrl: string): DatabaseError {
  const message = error instanceof Error ? error.message : String(error);
  const safe = new DatabaseError(redactDatabaseUrl(message, databaseUrl));
  if (error instanceof Error && error.stack) {
    safe.stack = redactDatabaseUrl(error.stack, databaseUrl);
  }
  return safe;
}

/**
 * Redacts a stream of output line by line. Output arrives in chunks that can split a
 * line (and a password) in two, so text is held back until its line is complete.
 */
export class LineRedactor {
  #pending = "";

  constructor(private readonly databaseUrl: string) {}

  /** Adds a chunk and returns the complete lines it finishes, redacted. */
  push(chunk: string): string[] {
    const parts = (this.#pending + chunk).split(/\r?\n/);
    this.#pending = parts.pop() ?? "";
    return parts.map((line) => redactDatabaseUrl(line, this.databaseUrl));
  }

  /** Returns the last unfinished line, redacted (or nothing). */
  flush(): string[] {
    const rest = this.#pending;
    this.#pending = "";
    return rest === "" ? [] : [redactDatabaseUrl(rest, this.databaseUrl)];
  }
}
