import { createHash } from "node:crypto";

/** One audit_event row, as it is hashed. Keys are the database column names. */
export interface AuditRow {
  readonly id: string;
  readonly org_id: string | null;
  readonly actor_user_id: string | null;
  readonly platform_user_id: string | null;
  readonly break_glass_session_id: string | null;
  readonly action: string;
  readonly resource_type: string;
  readonly resource_id: string;
  readonly decision: "allow" | "deny";
  readonly reason: string | null;
  readonly request_id: string | null;
  /** Millisecond precision: the writer stores it truncated to milliseconds. */
  readonly created_at: Date;
}

/** The order the columns are written in. Changing it changes every hash. */
const HASHED_COLUMNS = [
  "id",
  "org_id",
  "actor_user_id",
  "platform_user_id",
  "break_glass_session_id",
  "action",
  "resource_type",
  "resource_id",
  "decision",
  "reason",
  "request_id",
  "created_at",
] as const satisfies readonly (keyof AuditRow)[];

/**
 * The row as JSON with a fixed key order. Dates are ISO 8601 in UTC with milliseconds,
 * e.g. "2026-12-22T10:00:00.000Z". An empty value is null, never left out.
 */
export function serializeAuditRow(row: AuditRow): string {
  const ordered: Record<string, string | null> = {};
  for (const column of HASHED_COLUMNS) {
    const value = row[column];
    ordered[column] = value instanceof Date ? value.toISOString() : value;
  }
  return JSON.stringify(ordered);
}

/**
 * The row's hash: SHA-256, as lowercase hex, of the previous row's hash (an empty string
 * for the first row), a newline, and the serialized row. Any change to a row, or to the
 * order of rows, breaks every hash after it.
 */
export function computeAuditHash(prevHash: string | null, row: AuditRow): string {
  return createHash("sha256")
    .update(`${prevHash ?? ""}\n${serializeAuditRow(row)}`)
    .digest("hex");
}
