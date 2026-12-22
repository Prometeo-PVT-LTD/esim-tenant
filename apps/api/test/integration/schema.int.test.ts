import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDatabase, type TestDatabase } from "./test-database.js";

/** The 48 tenant tables of the ER model (Part 2). */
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
  it("has exactly the 48 tables of the ER model, plus the migrations table", async () => {
    const { rows } = await client.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables
       WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY table_name`,
    );
    const names = rows.map((row) => row.table_name);
    expect(names.filter((name) => name !== "_prisma_migrations")).toEqual(
      [...TENANT_TABLES].sort(),
    );
    expect(TENANT_TABLES).toHaveLength(48);
  });

  it("has 26 enums, all in snake_case", async () => {
    const { rows } = await client.query<{ typname: string }>(
      `SELECT t.typname FROM pg_type t JOIN pg_namespace n ON n.oid = t.typnamespace
       WHERE n.nspname = 'public' AND t.typtype = 'e'`,
    );
    expect(rows).toHaveLength(26);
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
});
