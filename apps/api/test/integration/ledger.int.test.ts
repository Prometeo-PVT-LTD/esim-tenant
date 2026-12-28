import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDatabase, type TestDatabase } from "../support/database.js";

// The "adds up to 0" check runs at COMMIT, so these tests commit for real, in their own
// database.
const SUB_RESELLER = "00000000-0000-7000-8000-000000000002";
const WALLET = "00000000-0000-7000-8000-0000000000a1";
const SYSTEM = "00000000-0000-7000-8000-0000000000a2";

let db: TestDatabase;
let client: pg.Client;

beforeAll(async () => {
  db = await createTestDatabase();
  client = new pg.Client({ connectionString: db.url });
  await client.connect();
  await client.query(`
    INSERT INTO org (id, type, name, status)
      VALUES ('00000000-0000-7000-8000-000000000001', 'reseller', 'Reseller', 'active');
    INSERT INTO org (id, parent_org_id, type, name, status)
      VALUES ('${SUB_RESELLER}', '00000000-0000-7000-8000-000000000001', 'sub_reseller', 'Sub', 'active');
    INSERT INTO ledger_account (id, org_id, kind) VALUES ('${WALLET}', '${SUB_RESELLER}', 'org_wallet');
    INSERT INTO ledger_account (id, kind) VALUES ('${SYSTEM}', 'unattributed');
  `);
});

afterAll(async () => {
  await client?.end();
  await db?.drop();
});

/** Inserts the transaction and each entry as separate statements, then commits. */
async function post(id: string, amounts: number[]): Promise<void> {
  await client.query("BEGIN");
  try {
    await client.query(`INSERT INTO ledger_transaction (id, type) VALUES ($1, 'adjustment')`, [id]);
    for (const [index, amount] of amounts.entries()) {
      const account = index === 0 ? WALLET : SYSTEM;
      await client.query(
        `INSERT INTO ledger_entry (ledger_transaction_id, ledger_account_id, org_id, amount)
         VALUES ($1, $2, $3, $4)`,
        [id, account, account === WALLET ? SUB_RESELLER : null, amount],
      );
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  }
}

describe("ledger at commit", () => {
  it("commits a transaction whose entries add up to 0, written in separate statements", async () => {
    await post("00000000-0000-7000-8000-0000000000b1", [2.5, -1, -1.5]);
    const { rows } = await client.query(
      `SELECT sum(amount)::text AS total, count(*)::int AS n FROM ledger_entry
       WHERE ledger_transaction_id = '00000000-0000-7000-8000-0000000000b1'`,
    );
    expect(rows[0]).toEqual({ total: "0.000000", n: 3 });
  });

  it("refuses at commit a transaction that does not add up to 0", async () => {
    await expect(post("00000000-0000-7000-8000-0000000000b2", [2.5, -1])).rejects.toThrow(
      /entries must add up to 0/,
    );
    const { rows } = await client.query(
      `SELECT count(*)::int AS n FROM ledger_transaction
       WHERE id = '00000000-0000-7000-8000-0000000000b2'`,
    );
    expect(rows[0].n).toBe(0);
  });
});
