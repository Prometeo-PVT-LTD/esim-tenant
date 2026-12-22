import type { INestApplication, LoggerService, Type } from "@nestjs/common";
import { Test } from "@nestjs/testing";
import pg from "pg";
import { ApiModule } from "../../src/api.module.js";
import { loadSettings } from "../../src/core/startup.js";
import { TempSecretFolder, TEST_SERVICE_KEY, TEST_VALUES } from "../test-settings.js";
import { createTestDatabase, type TestDatabase } from "./test-database.js";

/** Collects every line the app logs, so tests can check what was (not) written. */
class CapturingLogger implements LoggerService {
  readonly lines: string[] = [];
  private add(level: string, args: unknown[]): void {
    this.lines.push(
      `${level} ${args.map((a) => (a instanceof Error ? a.stack : String(a))).join(" ")}`,
    );
  }
  log(...args: unknown[]): void {
    this.add("log", args);
  }
  error(...args: unknown[]): void {
    this.add("error", args);
  }
  warn(...args: unknown[]): void {
    this.add("warn", args);
  }
  debug(...args: unknown[]): void {
    this.add("debug", args);
  }
  verbose(...args: unknown[]): void {
    this.add("verbose", args);
  }
  fatal(...args: unknown[]): void {
    this.add("fatal", args);
  }
}

export interface CallOptions {
  /** The service key to send; null sends no Authorization header. Default: the test key. */
  readonly key?: string | null;
  /** A whole Authorization header, instead of key. */
  readonly authorization?: string;
  readonly body?: unknown;
  /** A body sent exactly as given (e.g. broken JSON). */
  readonly rawBody?: string;
  readonly requestId?: string;
}

export interface CallResult {
  readonly status: number;
  readonly body: unknown;
  readonly text: string;
  readonly requestId: string | null;
}

export interface InternalApp {
  readonly db: TestDatabase;
  /** A direct database connection, for checking rows. */
  readonly client: pg.Client;
  readonly logs: string[];
  call(method: string, path: string, options?: CallOptions): Promise<CallResult>;
  close(): Promise<void>;
}

/**
 * Starts the real API (ApiModule) on a throwaway database, with the made-up test key and
 * TENANT_ID, on a random local port. Extra controllers can be added for tests.
 */
export async function startInternalApp(controllers: Type[] = []): Promise<InternalApp> {
  const db = await createTestDatabase();
  const folder = new TempSecretFolder();
  const logger = new CapturingLogger();
  let app: INestApplication | undefined;
  const client = new pg.Client({ connectionString: db.url });
  try {
    const env = folder.writeAll();
    env.DATABASE_URL_FILE = folder.write("database_url_test", db.url);
    const settings = loadSettings({ ...TEST_VALUES, ...env });
    const module = await Test.createTestingModule({
      imports: [ApiModule.forRoot(settings)],
      controllers,
    }).compile();
    app = module.createNestApplication({ logger });
    await app.listen(0, "127.0.0.1");
    await client.connect();
  } catch (error) {
    await app?.close();
    folder.remove();
    await db.drop();
    throw error;
  }
  const url = await app.getUrl();
  const started = app;

  return {
    db,
    client,
    logs: logger.lines,
    async call(method, path, options = {}) {
      const headers: Record<string, string> = {};
      const key = options.key === undefined ? TEST_SERVICE_KEY : options.key;
      if (options.authorization !== undefined) headers.authorization = options.authorization;
      else if (key !== null) headers.authorization = `ServiceKey ${key}`;
      if (options.requestId !== undefined) headers["x-request-id"] = options.requestId;
      let body: string | undefined;
      if (options.rawBody !== undefined) body = options.rawBody;
      else if (options.body !== undefined) body = JSON.stringify(options.body);
      if (body !== undefined) headers["content-type"] = "application/json";

      const response = await fetch(`${url}${path}`, { method, headers, body });
      const text = await response.text();
      let parsed: unknown = text;
      try {
        parsed = JSON.parse(text);
      } catch {
        // not JSON: keep the text
      }
      return {
        status: response.status,
        body: parsed,
        text,
        requestId: response.headers.get("x-request-id"),
      };
    },
    async close() {
      await client.end();
      await started.close();
      folder.remove();
      await db.drop();
    },
  };
}

/** Every audit row in chain order. */
export async function auditRows(client: pg.Client) {
  const { rows } = await client.query<{
    action: string;
    resource_type: string;
    resource_id: string;
    decision: string;
    reason: string | null;
    request_id: string | null;
    org_id: string | null;
    actor_user_id: string | null;
    platform_user_id: string | null;
  }>(
    `SELECT action, resource_type, resource_id, decision::text, reason, request_id,
            org_id::text, actor_user_id::text, platform_user_id::text
     FROM audit_event ORDER BY created_at, id`,
  );
  return rows;
}
