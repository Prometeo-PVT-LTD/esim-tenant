import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { type AuditRow, computeAuditHash } from "../../src/core/audit/audit-hash.js";
import { type AuditEventInput, AuditWriter } from "../../src/core/audit/audit-writer.js";
import { PrismaService } from "../../src/core/database/prisma.service.js";
import { createTestDatabase, type TestDatabase } from "../support/database.js";

const TENANT = "019b4a3e-7c2a-7d1e-9f00-0000000000aa";

let db: TestDatabase;
let prisma: PrismaService;
let writer: AuditWriter;
let client: pg.Client;

beforeAll(async () => {
  db = await createTestDatabase();
  prisma = new PrismaService({ get: () => db.url });
  writer = new AuditWriter(prisma);
  client = new pg.Client({ connectionString: db.url });
  await client.connect();
});

afterAll(async () => {
  await client?.end();
  await prisma?.$disconnect();
  await db?.drop();
});

const event = (overrides: Partial<AuditEventInput> = {}): AuditEventInput => ({
  orgId: null,
  action: "internal.status.read",
  resourceType: "tenant",
  resourceId: TENANT,
  decision: "allow",
  ...overrides,
});

interface StoredRow extends AuditRow {
  prev_hash: string | null;
  hash: string;
}

/** Every row in chain order, read straight from the database. */
async function chain(): Promise<StoredRow[]> {
  const { rows } = await client.query<StoredRow>(
    `SELECT id::text, org_id::text, actor_user_id::text, platform_user_id::text,
            break_glass_session_id::text, action, resource_type, resource_id,
            decision::text, reason, request_id, created_at, prev_hash, hash
     FROM audit_event ORDER BY created_at, id`,
  );
  return rows;
}

/** Checks every link, every hash, and that the times strictly increase. */
function expectValidChain(rows: StoredRow[]): void {
  rows.forEach((row, index) => {
    const previous = index === 0 ? null : rows[index - 1];
    expect(row.prev_hash, `row ${index} links to the row before it`).toBe(previous?.hash ?? null);
    expect(row.hash, `row ${index} hash recomputes`).toBe(computeAuditHash(row.prev_hash, row));
    if (previous) expect(row.created_at.getTime()).toBeGreaterThan(previous.created_at.getTime());
  });
}

// The tests run in order and share one growing chain.
describe("audit writer", () => {
  it("starts the chain with no previous hash", async () => {
    const appended = await writer.appendAlone(event({ requestId: "req-first" }));
    expect(appended.prev_hash).toBeNull();
    expect(appended.hash).toMatch(/^[0-9a-f]{64}$/);

    const rows = await chain();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      id: appended.id,
      org_id: null,
      action: "internal.status.read",
      decision: "allow",
      request_id: "req-first",
      prev_hash: null,
      hash: appended.hash,
    });
    expectValidChain(rows);
  });

  it("links the next row to the previous one and stores every field", async () => {
    const before = await chain();
    const appended = await writer.appendAlone(
      event({
        action: "internal.bootstrap",
        decision: "deny",
        reason: "wrong_key",
        requestId: "req-second",
      }),
    );
    expect(appended.prev_hash).toBe(before.at(-1)?.hash);

    const rows = await chain();
    expect(rows.at(-1)).toMatchObject({
      action: "internal.bootstrap",
      decision: "deny",
      reason: "wrong_key",
      request_id: "req-second",
      prev_hash: before.at(-1)?.hash,
    });
    expectValidChain(rows);
  });

  it("saves nothing when the caller's transaction is rolled back", async () => {
    const before = await chain();
    await expect(
      prisma.$transaction(async (tx) => {
        await writer.append(tx, event({ action: "internal.go_live" }));
        throw new Error("the change failed");
      }),
    ).rejects.toThrow("the change failed");
    expect(await chain()).toEqual(before);
  });

  it("keeps one unbroken chain when 20 rows are written at the same time", async () => {
    const before = await chain();
    await Promise.all(
      Array.from({ length: 20 }, (_, i) => writer.appendAlone(event({ requestId: `par-${i}` }))),
    );
    const rows = await chain();
    expect(rows).toHaveLength(before.length + 20);
    expect(new Set(rows.map((row) => row.prev_hash)).size).toBe(rows.length);
    expect(new Set(rows.slice(before.length).map((row) => row.request_id)).size).toBe(20);
    expectValidChain(rows);
  });

  it("detects a changed row", async () => {
    const rows = await chain();
    const target = rows[1];
    if (!target) throw new Error("expected at least two rows");
    const tampered = { ...target, reason: "changed" };
    expect(computeAuditHash(tampered.prev_hash, tampered)).not.toBe(target.hash);
  });

  it("cannot be changed or deleted in the database", async () => {
    await expect(client.query(`UPDATE audit_event SET reason = 'x'`)).rejects.toThrow();
    await expect(client.query(`DELETE FROM audit_event`)).rejects.toThrow();
  });
});
