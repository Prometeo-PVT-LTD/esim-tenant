import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  type AuditRow,
  computeAuditHash,
  serializeAuditRow,
} from "../src/core/audit/audit-hash.js";

const ROW: AuditRow = {
  id: "019b4a3e-7c2a-7d1e-9f00-000000000001",
  org_id: null,
  actor_user_id: null,
  platform_user_id: null,
  break_glass_session_id: null,
  action: "internal.limits.update",
  resource_type: "tenant",
  resource_id: "019b4a3e-7c2a-7d1e-9f00-0000000000aa",
  decision: "allow",
  reason: null,
  request_id: "req-1",
  created_at: new Date("2026-12-22T10:00:00.123Z"),
};

const PREV = "a".repeat(64);

describe("serializeAuditRow", () => {
  it("writes every column in a fixed order, with nulls kept and dates in UTC milliseconds", () => {
    expect(serializeAuditRow(ROW)).toBe(
      '{"id":"019b4a3e-7c2a-7d1e-9f00-000000000001","org_id":null,"actor_user_id":null,' +
        '"platform_user_id":null,"break_glass_session_id":null,' +
        '"action":"internal.limits.update","resource_type":"tenant",' +
        '"resource_id":"019b4a3e-7c2a-7d1e-9f00-0000000000aa","decision":"allow",' +
        '"reason":null,"request_id":"req-1","created_at":"2026-12-22T10:00:00.123Z"}',
    );
  });

  it("does not depend on the order the object was built in", () => {
    const reordered = Object.fromEntries(Object.entries(ROW).reverse()) as unknown as AuditRow;
    expect(serializeAuditRow(reordered)).toBe(serializeAuditRow(ROW));
  });

  it("ignores fields that are not columns", () => {
    const extra = { ...ROW, body: { secret: "x" } } as AuditRow;
    expect(serializeAuditRow(extra)).toBe(serializeAuditRow(ROW));
  });
});

describe("computeAuditHash", () => {
  it("is SHA-256 hex of the previous hash, a newline and the serialized row", () => {
    const expected = createHash("sha256")
      .update(`${PREV}\n${serializeAuditRow(ROW)}`)
      .digest("hex");
    expect(computeAuditHash(PREV, ROW)).toBe(expected);
    expect(computeAuditHash(PREV, ROW)).toMatch(/^[0-9a-f]{64}$/);
  });

  it("uses an empty previous hash for the first row", () => {
    const expected = createHash("sha256")
      .update(`\n${serializeAuditRow(ROW)}`)
      .digest("hex");
    expect(computeAuditHash(null, ROW)).toBe(expected);
  });

  it("gives the same hash for the same row", () => {
    expect(computeAuditHash(PREV, { ...ROW })).toBe(computeAuditHash(PREV, ROW));
  });

  it("changes when the previous hash changes", () => {
    expect(computeAuditHash("b".repeat(64), ROW)).not.toBe(computeAuditHash(PREV, ROW));
  });

  const changes: [keyof AuditRow, unknown][] = [
    ["id", "019b4a3e-7c2a-7d1e-9f00-000000000002"],
    ["org_id", "019b4a3e-7c2a-7d1e-9f00-0000000000bb"],
    ["actor_user_id", "019b4a3e-7c2a-7d1e-9f00-0000000000cc"],
    ["platform_user_id", "019b4a3e-7c2a-7d1e-9f00-0000000000dd"],
    ["break_glass_session_id", "019b4a3e-7c2a-7d1e-9f00-0000000000ee"],
    ["action", "internal.go_live"],
    ["resource_type", "support_session"],
    ["resource_id", "other"],
    ["decision", "deny"],
    ["reason", "conflict"],
    ["request_id", "req-2"],
    ["created_at", new Date("2026-12-22T10:00:00.124Z")],
  ];

  it.each(changes)("changes when %s changes", (column, value) => {
    const changed = { ...ROW, [column]: value } as AuditRow;
    expect(computeAuditHash(PREV, changed)).not.toBe(computeAuditHash(PREV, ROW));
  });

  it("tells an empty string apart from null", () => {
    expect(computeAuditHash(PREV, { ...ROW, reason: "" })).not.toBe(computeAuditHash(PREV, ROW));
  });
});
