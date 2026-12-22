import { describe, expect, it } from "vitest";
import { evaluateSchema, oneLineError } from "../src/core/database/schema-check.js";

const INIT = "20261222000000_init";
const NEXT = "20270105000000_next";
const DIR = "/app/prisma/migrations";

describe("evaluateSchema", () => {
  it("allows start-up when every migration is applied", () => {
    const result = evaluateSchema(
      { version: NEXT, code: [INIT, NEXT], missing: [], unknown: [] },
      DIR,
    );
    expect(result).toEqual({ ok: true, lines: [`Schema version: ${NEXT}`] });
  });

  it("stops start-up and lists the missing migrations", () => {
    const result = evaluateSchema(
      { version: INIT, code: [INIT, NEXT], missing: [NEXT], unknown: [] },
      DIR,
    );
    expect(result.ok).toBe(false);
    expect(result.lines).toEqual([
      "The database schema is behind this version of the app. Missing migrations:",
      `  - ${NEXT}`,
      "Run the migrate command first (node dist/migrate.js), then start the app again.",
    ]);
  });

  it("stops start-up on an empty database", () => {
    const result = evaluateSchema(
      { version: null, code: [INIT], missing: [INIT], unknown: [] },
      DIR,
    );
    expect(result.ok).toBe(false);
    expect(result.lines).toContain(`  - ${INIT}`);
  });

  it("allows start-up with a warning when a newer version migrated the database", () => {
    const result = evaluateSchema(
      { version: NEXT, code: [INIT], missing: [], unknown: [NEXT] },
      DIR,
    );
    expect(result.ok).toBe(true);
    expect(result.lines[0]).toBe(`Schema version: ${NEXT}`);
    expect(result.lines).toContain(`  - ${NEXT}`);
  });

  it("stops start-up when the code ships no migrations", () => {
    const result = evaluateSchema({ version: INIT, code: [], missing: [], unknown: [INIT] }, DIR);
    expect(result).toEqual({
      ok: false,
      lines: [`No migrations found in ${DIR}. The build is incomplete.`],
    });
  });
});

describe("oneLineError", () => {
  it("keeps the database's message and drops Prisma's wrapper", () => {
    const message =
      '\nInvalid `prisma.$queryRawUnsafe()` invocation:\n\n\nRaw query failed. Code: `28P01`. Message: `password authentication failed for user "app"`';
    expect(oneLineError(message)).toBe(
      'Raw query failed. Code: `28P01`. Message: `password authentication failed for user "app"`',
    );
  });

  it("joins a plain multi-line message", () => {
    expect(oneLineError("connect ECONNREFUSED\n  127.0.0.1:5434")).toBe(
      "connect ECONNREFUSED 127.0.0.1:5434",
    );
  });
});
