import { defineConfig } from "vitest/config";

// Database tests. They need a Postgres user that may create databases: DATABASE_URL in CI,
// or the file named by DATABASE_URL_FILE in the repo root .env on a developer machine.
// Each test file builds its own throwaway database from all migrations and drops it after.
export default defineConfig({
  test: {
    include: ["test/integration/**/*.int.test.ts"],
    testTimeout: 30_000,
    hookTimeout: 120_000,
    fileParallelism: false,
  },
});
