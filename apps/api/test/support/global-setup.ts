import type { TestProject } from "vitest/node";
import { createMigratedTestDatabase, dropLeftoverTestDatabases, sealTemplate } from "./database.js";

declare module "vitest" {
  export interface ProvidedContext {
    /** The run's template database: every migration applied, copied by each test file. */
    templateDatabase: string;
  }
}

/**
 * Runs once per integration run, before any test file:
 * 1. drops test databases left behind by earlier runs (only esim_tenant_test_* names, and
 *    only those older than 2 hours or without a creation time in the name);
 * 2. migrates one template database with the real migrate command.
 * The template is dropped when the run ends.
 */
export default async function setup(project: TestProject): Promise<() => Promise<void>> {
  const dropped = await dropLeftoverTestDatabases().catch((error: unknown) => {
    const { code, address, port } = error as { code?: string; address?: string; port?: number };
    if (code !== "ECONNREFUSED") throw error;
    throw new Error(
      `No Postgres is running at ${address}:${port}. On a developer machine start the local ` +
        "one from the repo root: podman compose --env-file .env -f infra/compose.yaml up -d postgres",
    );
  });
  if (dropped.length > 0) {
    console.log(`Dropped ${dropped.length} leftover test database(s).`);
  }

  const template = await createMigratedTestDatabase();
  await sealTemplate(template.name);
  project.provide("templateDatabase", template.name);

  return async () => {
    await template.drop();
  };
}
