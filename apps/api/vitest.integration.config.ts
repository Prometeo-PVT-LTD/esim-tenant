import { defineConfig } from "vitest/config";

// Database tests. They need a Postgres user that may create databases: DATABASE_URL in CI,
// or the file named by DATABASE_URL_FILE in the repo root .env on a developer machine.
// The global setup migrates one template database per run; each test file works on its own
// copy and drops it after. Files run in parallel, at most 4 at a time, to stay well inside
// Postgres's connection limit.
export default defineConfig({
  test: {
    include: ["test/integration/**/*.int.test.ts"],
    globalSetup: ["test/support/global-setup.ts"],
    testTimeout: 30_000,
    hookTimeout: 120_000,
    fileParallelism: true,
    maxWorkers: 4,
  },
});
