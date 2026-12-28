import { describe, expect, it } from "vitest";
import {
  isLeftoverTestDatabase,
  LEFTOVER_AGE_SECONDS,
  newTestDatabaseName,
} from "./support/database.js";

const NOW = 1_798_000_000;

describe("test database names", () => {
  it("puts the creation time in the name", () => {
    expect(newTestDatabaseName(NOW)).toMatch(/^esim_tenant_test_1798000000_[0-9a-f]{12}$/);
    expect(newTestDatabaseName(NOW)).not.toBe(newTestDatabaseName(NOW));
  });

  it("keeps databases younger than 2 hours, which a running test run may still use", () => {
    expect(isLeftoverTestDatabase(newTestDatabaseName(NOW), NOW)).toBe(false);
    const edge = newTestDatabaseName(NOW - LEFTOVER_AGE_SECONDS);
    expect(isLeftoverTestDatabase(edge, NOW)).toBe(false);
  });

  it("drops databases older than 2 hours", () => {
    const old = newTestDatabaseName(NOW - LEFTOVER_AGE_SECONDS - 1);
    expect(isLeftoverTestDatabase(old, NOW)).toBe(true);
  });

  it("drops test databases named without a creation time (older runs)", () => {
    expect(isLeftoverTestDatabase("esim_tenant_test_3f9a0c1b2d4e", NOW)).toBe(true);
  });

  it("never touches a database without the test prefix", () => {
    for (const name of [
      "esim_tenant",
      "esim_tenant_test",
      "postgres",
      "ci",
      "esim_platform_test_1798000000_abcdef",
      "xesim_tenant_test_1_ab",
      "ESIM_TENANT_TEST_1_ab",
    ]) {
      expect(isLeftoverTestDatabase(name, NOW), name).toBe(false);
    }
  });
});
