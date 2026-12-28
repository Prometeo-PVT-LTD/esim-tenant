import pg from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createTestDatabase, type TestDatabase } from "../support/database.js";

// Fixed ids for the fixtures, so the statements below can refer to them.
const RESELLER = "00000000-0000-7000-8000-000000000001";
const SUB = "00000000-0000-7000-8000-000000000002";
const AGENT = "00000000-0000-7000-8000-000000000003";
const USER = "00000000-0000-7000-8000-000000000101";
const WALLET = "00000000-0000-7000-8000-0000000000a1";
const SYSTEM = "00000000-0000-7000-8000-0000000000a2";
const NETWORK = "00000000-0000-7000-8000-0000000000c1";
const CDR_FILE = "00000000-0000-7000-8000-0000000000e1";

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

// Every test runs in a transaction that is rolled back, on top of the same fixtures.
beforeEach(async () => {
  await client.query("BEGIN");
  await client.query(`
    INSERT INTO org (id, type, name, status) VALUES ('${RESELLER}', 'reseller', 'Reseller', 'active');
    INSERT INTO org (id, parent_org_id, type, name, status)
      VALUES ('${SUB}', '${RESELLER}', 'sub_reseller', 'Sub-reseller', 'active');
    INSERT INTO org (id, parent_org_id, type, name, status)
      VALUES ('${AGENT}', '${SUB}', 'agent', 'Agent', 'active');
    INSERT INTO "user" (id, org_id, username, email) VALUES ('${USER}', '${RESELLER}', 'Admin', 'admin@example.com');
    INSERT INTO ledger_account (id, org_id, kind) VALUES ('${WALLET}', '${SUB}', 'org_wallet');
    INSERT INTO ledger_account (id, kind) VALUES ('${SYSTEM}', 'unattributed');
    INSERT INTO network (id, tadig, operator_name, country, mcc_mnc) VALUES ('${NETWORK}', 'TEST1', 'Operator', 'LK', '41302');
    INSERT INTO cdr_file (id, file_name, file_time_utc, file_suffix, checksum, downloaded_at)
      VALUES ('${CDR_FILE}', 'test.csv', now(), '001', 'checksum-1', now());
  `);
});

afterEach(async () => {
  await client.query("ROLLBACK");
});

/** Runs one statement, with deferred checks run straight away. Returns the error, or null. */
async function attempt(sql: string): Promise<Error | null> {
  await client.query("SAVEPOINT attempt");
  try {
    await client.query(sql);
    await client.query("SET CONSTRAINTS ALL IMMEDIATE");
    await client.query("RELEASE SAVEPOINT attempt");
    return null;
  } catch (error) {
    await client.query("ROLLBACK TO SAVEPOINT attempt");
    return error as Error;
  } finally {
    await client.query("SET CONSTRAINTS ALL DEFERRED");
  }
}

async function allowed(sql: string): Promise<void> {
  expect(await attempt(sql)).toBeNull();
}

async function blocked(sql: string, message: string | RegExp): Promise<void> {
  const error = await attempt(sql);
  expect(error, "expected the database to refuse this").not.toBeNull();
  expect(error?.message).toMatch(message);
}

const settingsRow = (tenantId: string) =>
  `INSERT INTO tenant_settings (tenant_id, tenant_name, plan_code, custom_branding, custom_domain,
     api_access, yesim_balance_alert_eur, limits_synced_at, limits_platform_updated_at,
     first_admin_email)
   VALUES ('${tenantId}', 'Tenant', 'INTERNAL', true, true, true, 100, now(), now(),
     'admin@example.com')`;

const ledgerTransaction = (id: string, amounts: [number, number]) => `
  WITH t AS (INSERT INTO ledger_transaction (id, type) VALUES ('${id}', 'adjustment') RETURNING id)
  INSERT INTO ledger_entry (ledger_transaction_id, ledger_account_id, org_id, amount) VALUES
    ('${id}', '${WALLET}', '${SUB}', ${amounts[0]}),
    ('${id}', '${SYSTEM}', NULL, ${amounts[1]})`;

const cdrRow = (rowNumber: number, rowHash: string) => `
  INSERT INTO cdr_record (cdr_file_id, row_number, row_hash, usage_type_id, session_id,
    usage_date_utc, mcc, mnc, total_qty, custo_account_id, custo_charge, currency, raw)
  VALUES ('${CDR_FILE}', ${rowNumber}, '${rowHash}', 33, 's', now(), 413, 2, 100, 'c', 0.1, 'EUR', 'raw')`;

describe("tenant_settings", () => {
  it("holds exactly one row, with an empty email list by default", async () => {
    await allowed(settingsRow("0190a000-0000-7000-8000-000000000001"));
    await blocked(
      settingsRow("0190a000-0000-7000-8000-000000000002"),
      /tenant_settings_one_row_key/,
    );
    const { rows } = await client.query(`SELECT yesim_balance_alert_emails FROM tenant_settings`);
    expect(rows[0].yesim_balance_alert_emails).toEqual([]);
  });
});

describe("org hierarchy", () => {
  it("accepts reseller → sub_reseller → agent", async () => {
    await allowed(
      `INSERT INTO org (parent_org_id, type, name, status) VALUES ('${SUB}', 'agent', 'A2', 'active')`,
    );
  });

  it("refuses an agent under the reseller", async () => {
    await blocked(
      `INSERT INTO org (parent_org_id, type, name, status) VALUES ('${RESELLER}', 'agent', 'A2', 'active')`,
      /parent of an agent must be a sub_reseller/,
    );
  });

  it("refuses a child of an agent", async () => {
    await blocked(
      `INSERT INTO org (parent_org_id, type, name, status) VALUES ('${AGENT}', 'agent', 'A3', 'active')`,
      /parent of an agent must be a sub_reseller/,
    );
  });

  it("refuses a second reseller", async () => {
    await blocked(
      `INSERT INTO org (type, name, status) VALUES ('reseller', 'R2', 'active')`,
      /org_one_reseller_key/,
    );
  });

  it("refuses a sub_reseller without a parent", async () => {
    await blocked(
      `INSERT INTO org (type, name, status) VALUES ('sub_reseller', 'S2', 'active')`,
      /parent of a sub_reseller must be the reseller/,
    );
  });

  it("refuses a reseller with a parent", async () => {
    await client.query(`DROP INDEX org_one_reseller_key`); // rolled back after the test
    await blocked(
      `INSERT INTO org (parent_org_id, type, name, status) VALUES ('${SUB}', 'reseller', 'R2', 'active')`,
      /org_parent_check/,
    );
  });

  it("never changes an org's type", async () => {
    await blocked(`UPDATE org SET type = 'agent' WHERE id = '${SUB}'`, /type cannot change/);
  });

  it("has no default status: a missing status fails", async () => {
    await blocked(
      `INSERT INTO org (parent_org_id, type, name) VALUES ('${SUB}', 'agent', 'A4')`,
      /null value in column "status"/,
    );
  });
});

describe("users", () => {
  it("refuses a username or email that differs only in case", async () => {
    await blocked(
      `INSERT INTO "user" (org_id, username, email) VALUES ('${RESELLER}', 'admin', 'other@example.com')`,
      /user_username_key/,
    );
    await blocked(
      `INSERT INTO "user" (org_id, username, email) VALUES ('${RESELLER}', 'other', 'ADMIN@EXAMPLE.COM')`,
      /user_email_key/,
    );
  });
});

describe("ledger", () => {
  it("accepts a transaction whose entries add up to 0", async () => {
    await allowed(ledgerTransaction("00000000-0000-7000-8000-0000000000b1", [5, -5]));
  });

  it("refuses a transaction whose entries do not add up to 0", async () => {
    await blocked(
      ledgerTransaction("00000000-0000-7000-8000-0000000000b2", [5, -4]),
      /entries must add up to 0/,
    );
  });

  it("refuses a transaction with no entries", async () => {
    await blocked(
      `INSERT INTO ledger_transaction (type) VALUES ('adjustment')`,
      /entries must add up to 0/,
    );
  });

  it("refuses an entry whose org_id differs from its account's", async () => {
    await blocked(
      `WITH t AS (INSERT INTO ledger_transaction (id, type)
         VALUES ('00000000-0000-7000-8000-0000000000b3', 'adjustment') RETURNING id)
       INSERT INTO ledger_entry (ledger_transaction_id, ledger_account_id, org_id, amount) VALUES
         ('00000000-0000-7000-8000-0000000000b3', '${SYSTEM}', '${SUB}', 1),
         ('00000000-0000-7000-8000-0000000000b3', '${WALLET}', '${SUB}', -1)`,
      /org_id must equal the ledger account's org_id/,
    );
  });

  it("refuses a usage_charge without a usage event", async () => {
    await blocked(
      `INSERT INTO ledger_transaction (type) VALUES ('usage_charge')`,
      /ledger_transaction_links_check/,
    );
  });

  it("refuses an org wallet without an org", async () => {
    await blocked(
      `INSERT INTO ledger_account (kind) VALUES ('org_wallet')`,
      /ledger_account_org_check/,
    );
  });

  it("is append-only: no UPDATE, DELETE or TRUNCATE", async () => {
    await allowed(ledgerTransaction("00000000-0000-7000-8000-0000000000b4", [5, -5]));
    await blocked(`UPDATE ledger_entry SET amount = 6`, /UPDATE is not allowed/);
    await blocked(`DELETE FROM ledger_entry`, /DELETE is not allowed/);
    await blocked(`TRUNCATE ledger_entry CASCADE`, /TRUNCATE is not allowed/);
    await blocked(`UPDATE ledger_transaction SET created_at = now()`, /UPDATE is not allowed/);
  });
});

describe("yesim_zone", () => {
  it("allows only status to change, and is never deleted", async () => {
    await allowed(
      `INSERT INTO yesim_zone (yesim_zone_id, code_name, network_set_hash) VALUES ('z1', 'Z-1', 'h1')`,
    );
    await allowed(`UPDATE yesim_zone SET status = 'retired'`);
    await blocked(`UPDATE yesim_zone SET code_name = 'X'`, /only status may change/);
    await blocked(`DELETE FROM yesim_zone`, /DELETE is not allowed/);
  });
});

describe("cdr_file", () => {
  it("moves downloaded → failed → parsed, then never changes", async () => {
    await allowed(`UPDATE cdr_file SET status = 'failed', error = 'bad row'`);
    await allowed(`UPDATE cdr_file SET status = 'parsed', row_count = 1`);
    await blocked(`UPDATE cdr_file SET error = 'x'`, /a parsed file cannot change/);
  });
});

describe("cdr_record", () => {
  it("skips a duplicate row_hash with ON CONFLICT DO NOTHING", async () => {
    await allowed(cdrRow(1, "hash-1"));
    await allowed(`${cdrRow(2, "hash-1")} ON CONFLICT DO NOTHING`);
    const { rows } = await client.query(`SELECT count(*)::int AS n FROM cdr_record`);
    expect(rows[0].n).toBe(1);
  });

  it("needs a flag_reason when flagged, and keeps it when charged later", async () => {
    await allowed(cdrRow(1, "hash-1"));
    await blocked(`UPDATE cdr_record SET status = 'flagged'`, /cdr_record_flag_reason_check/);
    await allowed(`UPDATE cdr_record SET status = 'flagged', flag_reason = 'unknown_network'`);
    await allowed(`UPDATE cdr_record SET status = 'charged', network_id = '${NETWORK}'`);
    await blocked(`UPDATE cdr_record SET flag_reason = 'no_package'`, /filled once/);
  });

  it("moves status forward only; ignored needs a reason and is final", async () => {
    await allowed(cdrRow(1, "hash-1"));
    await allowed(`UPDATE cdr_record SET status = 'unmatched'`);
    await blocked(`UPDATE cdr_record SET status = 'ignored'`, /cdr_record_ignore_reason_check/);
    await allowed(`UPDATE cdr_record SET status = 'ignored', ignore_reason = 'test SIM'`);
    await blocked(
      `UPDATE cdr_record SET status = 'charged'`,
      /cannot move from ignored to charged/,
    );
  });

  it("refuses a move back to pending", async () => {
    await allowed(cdrRow(1, "hash-1"));
    await allowed(`UPDATE cdr_record SET status = 'charged'`);
    await blocked(
      `UPDATE cdr_record SET status = 'pending'`,
      /cannot move from charged to pending/,
    );
  });

  it("never changes the received data", async () => {
    await allowed(cdrRow(1, "hash-1"));
    await blocked(`UPDATE cdr_record SET raw = 'changed'`, /only status, esim_id, network_id/);
    await blocked(`DELETE FROM cdr_record`, /DELETE is not allowed/);
  });
});

describe("yesim_top_up", () => {
  it("can be corrected but never deleted, and the amount stays above 0", async () => {
    await allowed(
      `INSERT INTO yesim_top_up (amount, paid_on, reference, entered_by)
       VALUES (100, current_date, 'ref-1', '${USER}')`,
    );
    await allowed(`UPDATE yesim_top_up SET amount = 110`);
    await blocked(`UPDATE yesim_top_up SET amount = 0`, /yesim_top_up_amount_check/);
    await blocked(`DELETE FROM yesim_top_up`, /DELETE is not allowed/);
    await blocked(`TRUNCATE yesim_top_up`, /TRUNCATE is not allowed/);
  });
});
