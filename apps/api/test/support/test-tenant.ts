import { Test, type TestingModule } from "@nestjs/testing";
import pg from "pg";
import { ApiModule } from "../../src/api.module.js";
import { PrismaService } from "../../src/core/database/prisma.service.js";
import { loadSettings } from "../../src/core/startup.js";
import { createTestDatabase, type TestDatabase } from "./database.js";
import { TempSecretFolder, TEST_VALUES } from "./settings.js";

/** A throwaway tenant: its own database copy plus the real app services, without HTTP. */
export interface TestTenant {
  readonly db: TestDatabase;
  /** The app's own Prisma client, connected to this tenant's database. */
  readonly prisma: PrismaService;
  /** A plain connection, for checking rows with SQL. */
  readonly client: pg.Client;
  /** The app's services, e.g. module.get(InternalService). */
  readonly module: TestingModule;
  close(): Promise<void>;
}

/**
 * Starts the real API module (no HTTP server) on a copy of the run's template database,
 * with made-up settings and secrets. Call close() in afterAll.
 */
export async function startTestTenant(): Promise<TestTenant> {
  const db = await createTestDatabase();
  const folder = new TempSecretFolder();
  const client = new pg.Client({ connectionString: db.url });
  let module: TestingModule | undefined;
  try {
    const env = folder.writeAll();
    env.DATABASE_URL_FILE = folder.write("database_url_test", db.url);
    const settings = loadSettings({ ...TEST_VALUES, ...env });
    module = await Test.createTestingModule({ imports: [ApiModule.forRoot(settings)] }).compile();
    await module.init();
    await client.connect();
  } catch (error) {
    await module?.close();
    folder.remove();
    await db.drop();
    throw error;
  }
  const started = module;

  return {
    db,
    prisma: started.get(PrismaService),
    client,
    module: started,
    async close() {
      await client.end();
      await started.close();
      folder.remove();
      await db.drop();
    },
  };
}
