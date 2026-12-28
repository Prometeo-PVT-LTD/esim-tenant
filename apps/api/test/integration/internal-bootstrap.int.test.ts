import {
  internalApiErrorSchema,
  type TenantBootstrapResponse,
  tenantBootstrapResponseSchema,
} from "@esim-tenant/contracts";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { computeAuditHash } from "../../src/core/audit/audit-hash.js";
import { TEST_VALUES } from "../support/settings.js";
import { bootstrapBody } from "../support/internal-fixtures.js";
import { auditRows, type InternalApp, startInternalApp } from "../support/internal-app.js";

const OTHER_TENANT = "0190a000-0000-7000-8000-00000000ffff";

let app: InternalApp;
let rowsBefore = 0;

beforeAll(async () => {
  app = await startInternalApp();
});

afterAll(async () => {
  await app?.close();
});

beforeEach(async () => {
  rowsBefore = (await auditRows(app.client)).length;
});

async function newRows() {
  return (await auditRows(app.client)).slice(rowsBefore);
}

/** How many rows bootstrap's tables hold. */
async function tableCounts() {
  const { rows } = await app.client.query<Record<string, string>>(`
    SELECT (SELECT count(*) FROM tenant_settings) AS settings,
           (SELECT count(*) FROM org) AS orgs,
           (SELECT count(*) FROM ledger_account) AS ledger_accounts,
           (SELECT count(*) FROM brand_profile) AS brands`);
  return Object.fromEntries(Object.entries(rows[0] ?? {}).map(([k, v]) => [k, Number(v)]));
}

const NOTHING = { settings: 0, orgs: 0, ledger_accounts: 0, brands: 0 };
const ONE_SET = { settings: 1, orgs: 1, ledger_accounts: 7, brands: 1 };

let firstResponse: TenantBootstrapResponse;

// The tests run in order on one database: refusals first, then the first bootstrap, repeats.
describe("POST /internal/v1/bootstrap", () => {
  it("refuses another tenant's id with 409 and creates nothing", async () => {
    const result = await app.call("POST", "/internal/v1/bootstrap", {
      body: bootstrapBody({ tenantId: OTHER_TENANT }),
      requestId: "req-other-tenant",
    });
    expect(result.status).toBe(409);
    expect(internalApiErrorSchema.parse(result.body).error.code).toBe("conflict");
    expect(await tableCounts()).toEqual(NOTHING);
    expect(await newRows()).toMatchObject([
      {
        action: "internal.bootstrap",
        decision: "allow",
        reason: "conflict",
        request_id: "req-other-tenant",
      },
    ]);
  });

  it("refuses an invalid body with 422, naming the fields", async () => {
    const body = { ...bootstrapBody(), defaultSafetyBufferEur: 2, firstAdmin: { email: "nope" } };
    const result = await app.call("POST", "/internal/v1/bootstrap", { body });
    expect(result.status).toBe(422);
    const error = internalApiErrorSchema.parse(result.body).error;
    const paths = (error.details as { issues: { path: string }[] }).issues.map((i) => i.path);
    expect(paths.sort()).toEqual(["defaultSafetyBufferEur", "firstAdmin.email"]);
    expect(await tableCounts()).toEqual(NOTHING);
  });

  it("creates nothing when it fails halfway (one transaction)", async () => {
    // Make the brand_profile insert, the last step, fail in this throwaway database only.
    await app.client.query(`
      CREATE FUNCTION test_fail_brand() RETURNS trigger LANGUAGE plpgsql AS
        $$ BEGIN RAISE EXCEPTION 'test: brand_profile insert fails'; END $$;
      CREATE TRIGGER test_fail_brand BEFORE INSERT ON brand_profile
        FOR EACH ROW EXECUTE FUNCTION test_fail_brand();`);
    try {
      const result = await app.call("POST", "/internal/v1/bootstrap", {
        body: bootstrapBody(),
        requestId: "req-halfway",
      });
      expect(result.status).toBe(500);
      expect(result.body).toEqual({ error: { code: "internal_error", message: "Internal error" } });
      expect(internalApiErrorSchema.parse(result.body)).toEqual(result.body);
      expect(await tableCounts()).toEqual(NOTHING);
      expect(await newRows()).toMatchObject([
        { action: "internal.bootstrap", reason: "internal_error", request_id: "req-halfway" },
      ]);
    } finally {
      await app.client.query(`
        DROP TRIGGER test_fail_brand ON brand_profile;
        DROP FUNCTION test_fail_brand();`);
    }
  });

  it("two calls at the same moment create exactly one set", async () => {
    const results = await Promise.all([
      app.call("POST", "/internal/v1/bootstrap", { body: bootstrapBody(), requestId: "req-a" }),
      app.call("POST", "/internal/v1/bootstrap", { body: bootstrapBody(), requestId: "req-b" }),
    ]);
    for (const result of results) expect(result.status).toBe(200);
    const bodies = results.map((result) => tenantBootstrapResponseSchema.parse(result.body));
    expect(bodies.map((body) => body.result).sort()).toEqual(["already_done", "created"]);
    expect(bodies[0]).toEqual({ ...bodies[1], result: bodies[0]?.result });
    expect(await tableCounts()).toEqual(ONE_SET);
    expect((await newRows()).map((row) => row.reason)).toEqual([null, null]);
    firstResponse = bodies.find((body) => body.result === "created") as TenantBootstrapResponse;
  });

  it("stored exactly what was sent, with the defaults for the rest", async () => {
    const settings = (await app.client.query(`SELECT * FROM tenant_settings`)).rows[0];
    expect(settings).toMatchObject({
      tenant_id: TEST_VALUES.TENANT_ID,
      tenant_name: "Test Tenant",
      plan_code: "INTERNAL",
      max_sub_resellers: 10,
      max_esims: null,
      max_users: 50,
      max_package_templates: null,
      custom_branding: true,
      custom_domain: false,
      api_access: false,
      default_safety_buffer_eur: "2.000000",
      yesim_balance_alert_eur: null,
      yesim_balance_alert_emails: [],
      limits_platform_updated_at: new Date("2026-12-22T10:00:00Z"),
      first_admin_email: "first.admin@example.com",
      first_admin_invited_at: null,
      suspended_at: null,
      initial_sync_status: "not_requested",
      live_at: null,
    });
    expect(settings.bootstrapped_at).toBeInstanceOf(Date);
    expect(settings.limits_synced_at).toEqual(settings.bootstrapped_at);

    const org = (await app.client.query(`SELECT * FROM org`)).rows[0];
    expect(org).toMatchObject({
      id: firstResponse.resellerOrgId,
      type: "reseller",
      name: "Test Tenant",
      status: "active",
      parent_org_id: null,
      created_by: null,
    });

    const accounts = (
      await app.client.query(
        `SELECT id::text, org_id::text, kind::text, currency, status::text FROM ledger_account`,
      )
    ).rows;
    const byKind = Object.fromEntries(accounts.map((a) => [a.kind, a]));
    const { ledgerAccounts: ids } = firstResponse;
    expect(byKind).toEqual({
      org_wallet: {
        id: ids.orgWallet,
        org_id: org.id,
        kind: "org_wallet",
        currency: "EUR",
        status: "active",
      },
      sales_income: {
        id: ids.salesIncome,
        org_id: org.id,
        kind: "sales_income",
        currency: "EUR",
        status: "active",
      },
      yesim_cost: {
        id: ids.yesimCost,
        org_id: null,
        kind: "yesim_cost",
        currency: "EUR",
        status: "active",
      },
      yesim_balance: {
        id: ids.yesimBalance,
        org_id: null,
        kind: "yesim_balance",
        currency: "EUR",
        status: "active",
      },
      overrun_loss: {
        id: ids.overrunLoss,
        org_id: null,
        kind: "overrun_loss",
        currency: "EUR",
        status: "active",
      },
      rounding: {
        id: ids.rounding,
        org_id: null,
        kind: "rounding",
        currency: "EUR",
        status: "active",
      },
      unattributed: {
        id: ids.unattributed,
        org_id: null,
        kind: "unattributed",
        currency: "EUR",
        status: "active",
      },
    });

    const brand = (await app.client.query(`SELECT * FROM brand_profile`)).rows[0];
    expect(brand).toMatchObject({
      org_id: org.id,
      display_name: "Test Brand",
      email_sender_name: "Test Brand",
      logo_path: null,
      logo_dark_path: null,
      favicon_path: null,
      primary_colour: null,
      accent_colour: null,
      login_background_path: null,
      support_email: null,
      support_phone: null,
      email_sender_address: null,
      updated_by: null,
    });
    expect(firstResponse.firstAdminInvite).toBe("pending");
  });

  it("a repeat returns already_done with the same IDs and creates nothing", async () => {
    const result = await app.call("POST", "/internal/v1/bootstrap", {
      body: bootstrapBody({ tenantName: "A different name is ignored" }),
      requestId: "req-repeat",
    });
    expect(result.status).toBe(200);
    expect(tenantBootstrapResponseSchema.parse(result.body)).toEqual({
      ...firstResponse,
      result: "already_done",
    });
    expect(await tableCounts()).toEqual(ONE_SET);
    expect(await newRows()).toMatchObject([
      { action: "internal.bootstrap", decision: "allow", reason: null, request_id: "req-repeat" },
    ]);
  });

  it("still refuses another tenant's id after bootstrap", async () => {
    const result = await app.call("POST", "/internal/v1/bootstrap", {
      body: bootstrapBody({ tenantId: OTHER_TENANT }),
    });
    expect(result.status).toBe(409);
  });

  it("reports invited once the first admin's invite is sent", async () => {
    await app.client.query(`UPDATE tenant_settings SET first_admin_invited_at = now()`);
    const result = await app.call("POST", "/internal/v1/bootstrap", { body: bootstrapBody() });
    expect(tenantBootstrapResponseSchema.parse(result.body).firstAdminInvite).toBe("invited");
  });

  it("left one valid audit chain behind", async () => {
    const { rows } = await app.client.query(
      `SELECT id::text, org_id::text, actor_user_id::text, platform_user_id::text,
              break_glass_session_id::text, action, resource_type, resource_id,
              decision::text, reason, request_id, created_at, prev_hash, hash
       FROM audit_event ORDER BY created_at, id`,
    );
    expect(rows.length).toBeGreaterThan(5);
    rows.forEach((row, index) => {
      expect(row.prev_hash).toBe(index === 0 ? null : rows[index - 1].hash);
      expect(row.hash).toBe(computeAuditHash(row.prev_hash, row));
    });
  });
});

describe("POST /internal/v1/bootstrap on a database with partial setup data", () => {
  let partial: InternalApp;

  beforeAll(async () => {
    partial = await startInternalApp();
    // Settings without a reseller org: never left by bootstrap itself (one transaction),
    // but possible after a manual change.
    await partial.client.query(`
      INSERT INTO tenant_settings (tenant_id, tenant_name, plan_code, limits_synced_at,
        limits_platform_updated_at, first_admin_email)
      VALUES ('${TEST_VALUES.TENANT_ID}', 'Manual', 'INTERNAL', now(), now(), 'a@example.com')`);
  });

  afterAll(async () => {
    await partial?.close();
  });

  it("answers 409 for a manual check, through the unique-constraint path, and adds nothing", async () => {
    const result = await partial.call("POST", "/internal/v1/bootstrap", {
      body: bootstrapBody(),
      requestId: "req-partial",
    });
    expect(result.status).toBe(409);
    expect(internalApiErrorSchema.parse(result.body).error.message).toMatch(/manual check/);
    const { rows } = await partial.client.query(
      `SELECT (SELECT count(*) FROM org)::int AS orgs,
              (SELECT count(*) FROM ledger_account)::int AS accounts,
              (SELECT tenant_name FROM tenant_settings) AS name`,
    );
    expect(rows[0]).toEqual({ orgs: 0, accounts: 0, name: "Manual" });
    expect((await auditRows(partial.client)).at(-1)).toMatchObject({
      action: "internal.bootstrap",
      reason: "conflict",
      request_id: "req-partial",
    });
  });
});
