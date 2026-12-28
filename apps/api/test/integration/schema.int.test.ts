import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDatabase, type TestDatabase } from "../support/database.js";

/** The 49 tenant tables of the ER model (Part 2). */
const TENANT_TABLES = [
  "alert_notification",
  "audit_event",
  "brand_profile",
  "cdr_file",
  "cdr_record",
  "cdr_record_package",
  "credit_alert_rule",
  "discount",
  "esim",
  "esim_assignment",
  "esim_package",
  "esim_tag",
  "ledger_account",
  "ledger_entry",
  "ledger_transaction",
  "location_zone",
  "network",
  "org",
  "org_entitlement",
  "org_markup",
  "outbox",
  "package_template",
  "passkey",
  "pdf_watermark_setting",
  "permission",
  "reconciliation_run",
  "refresh_token",
  "revoked_support_session",
  "role_permission",
  "role_template",
  "sale",
  "tag",
  "tariff_rate",
  "tenant_settings",
  "top_up",
  "usage_event",
  "usage_snapshot",
  "user",
  "user_permission_override",
  "user_role",
  "webhook_event",
  "yesim_account",
  "yesim_account_request",
  "yesim_account_request_event",
  "yesim_balance_snapshot",
  "yesim_template",
  "yesim_top_up",
  "yesim_zone",
  "yesim_zone_network",
];

/** The tables marked [RLS] in the ER model. Each must have org_id. */
const RLS_TABLES = [
  "audit_event",
  "brand_profile",
  "credit_alert_rule",
  "discount",
  "esim",
  "esim_assignment",
  "esim_package",
  "ledger_entry",
  "location_zone",
  "package_template",
  "role_template",
  "sale",
  "top_up",
  "usage_event",
  "user",
  "yesim_account",
  "yesim_account_request",
];

let db: TestDatabase;
let client: pg.Client;

beforeAll(async () => {
  db = await createTestDatabase();
  client = new pg.Client({ connectionString: db.url });
  await client.connect();
});

afterAll(async () => {
  await client?.end();
  await db?.drop();
});

async function column(table: string, name: string) {
  const { rows } = await client.query<{
    udt_name: string;
    is_nullable: string;
    column_default: string | null;
  }>(
    `SELECT udt_name, is_nullable, column_default FROM information_schema.columns
     WHERE table_schema = 'public' AND table_name = $1 AND column_name = $2`,
    [table, name],
  );
  return rows[0];
}

describe("tenant schema", () => {
  it("has exactly the 49 tables of the ER model, plus the migrations table", async () => {
    const { rows } = await client.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables
       WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY table_name`,
    );
    const names = rows.map((row) => row.table_name);
    expect(names.filter((name) => name !== "_prisma_migrations")).toEqual(
      [...TENANT_TABLES].sort(),
    );
    expect(TENANT_TABLES).toHaveLength(49);
  });

  it("has 27 enums, all in snake_case", async () => {
    const { rows } = await client.query<{ typname: string }>(
      `SELECT t.typname FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
       WHERE n.nspname = 'public' AND t.typtype = 'e'`,
    );
    expect(rows).toHaveLength(27);
    for (const { typname } of rows) expect(typname).toMatch(/^[a-z][a-z0-9_]*$/);
    expect(rows.map((row) => row.typname)).toContain("org_type");
  });

  it("keeps the hierarchy names", async () => {
    const { rows } = await client.query<{ value: string }>(
      `SELECT unnest(enum_range(NULL::org_type))::text AS value`,
    );
    expect(rows.map((row) => row.value)).toEqual(["reseller", "sub_reseller", "agent"]);
  });

  it.each(RLS_TABLES)("has org_id on the [RLS] table %s", async (table) => {
    expect((await column(table, "org_id"))?.udt_name).toBe("uuid");
  });

  it("uses case-insensitive text for usernames and emails", async () => {
    const { rows } = await client.query(`SELECT 1 FROM pg_extension WHERE extname = 'citext'`);
    expect(rows).toHaveLength(1);
    expect((await column("user", "username"))?.udt_name).toBe("citext");
    expect((await column("user", "email"))?.udt_name).toBe("citext");
  });

  it.each([
    ["tenant_settings", "yesim_balance_alert_emails"],
    ["yesim_account", "low_stock_alert_emails"],
    ["credit_alert_rule", "emails"],
  ])("never stores a null email list (%s.%s)", async (table, name) => {
    const info = await column(table, name);
    expect(info?.udt_name).toBe("_text");
    expect(info?.is_nullable).toBe("NO");
    expect(info?.column_default).toBe("ARRAY[]::text[]");
  });

  it("stores money as numeric(18,6) and the tariff rate as numeric(18,8)", async () => {
    const { rows } = await client.query<{ numeric_precision: number; numeric_scale: number }>(
      `SELECT numeric_precision, numeric_scale FROM information_schema.columns
       WHERE table_name IN ('top_up', 'tariff_rate') AND column_name IN ('amount', 'eur_per_mb')
       ORDER BY table_name DESC`,
    );
    expect(rows).toEqual([
      { numeric_precision: 18, numeric_scale: 6 },
      { numeric_precision: 18, numeric_scale: 8 },
    ]);
  });

  it.each([
    // [column, type, nullable, default]
    ["limits_platform_updated_at", "timestamptz", "NO", null],
    ["bootstrapped_at", "timestamptz", "YES", null],
    ["first_admin_email", "citext", "NO", null],
    ["first_admin_invited_at", "timestamptz", "YES", null],
    ["suspended_at", "timestamptz", "YES", null],
    ["initial_sync_status", "initial_sync_status", "NO", "'not_requested'::initial_sync_status"],
    ["initial_sync_requested_at", "timestamptz", "YES", null],
    ["initial_sync_finished_at", "timestamptz", "YES", null],
    ["initial_sync_error", "text", "YES", null],
    ["live_at", "timestamptz", "YES", null],
    ["yesim_balance_alert_eur", "numeric", "YES", null],
  ])("has tenant_settings.%s (%s, nullable %s)", async (name, type, nullable, defaultValue) => {
    expect(await column("tenant_settings", name)).toEqual({
      udt_name: type,
      is_nullable: nullable,
      column_default: defaultValue,
    });
  });

  it("lists the initial sync statuses in order", async () => {
    const { rows } = await client.query<{ value: string }>(
      `SELECT unnest(enum_range(NULL::initial_sync_status))::text AS value`,
    );
    expect(rows.map((row) => row.value)).toEqual([
      "not_requested",
      "waiting",
      "running",
      "done",
      "failed",
    ]);
  });

  it("allows a null org_id on audit_event, for system and platform actions", async () => {
    expect((await column("audit_event", "org_id"))?.is_nullable).toBe("YES");
  });

  it("keys revoked_support_session by the platform's session id, with no default", async () => {
    expect(await column("revoked_support_session", "session_id")).toEqual({
      udt_name: "uuid",
      is_nullable: "NO",
      column_default: null,
    });
    expect(await column("revoked_support_session", "revoked_at")).toEqual({
      udt_name: "timestamptz",
      is_nullable: "NO",
      column_default: "CURRENT_TIMESTAMP",
    });
    expect(await column("revoked_support_session", "expires_at")).toEqual({
      udt_name: "timestamptz",
      is_nullable: "NO",
      column_default: null,
    });
    const { rows } = await client.query(
      `SELECT 1 FROM information_schema.table_constraints
       WHERE table_name = 'revoked_support_session' AND constraint_type = 'FOREIGN KEY'`,
    );
    expect(rows).toHaveLength(0);
  });
});
