import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  balanceOf,
  type BootstrappedTenant,
  bootstrapTenant,
  createAgent,
  createEsim,
  createSubReseller,
  createUser,
  createYesimAccount,
  MAX_AGENTS_PER_SUB_RESELLER,
  orgTree,
  postLedgerTransaction,
  TEST_PASSWORD_HASH,
} from "../support/factories/index.js";
import { auditRows } from "../support/internal-app.js";
import { startTestTenant, type TestTenant } from "../support/test-tenant.js";

let t: TestTenant;
let tenant: BootstrappedTenant;

beforeAll(async () => {
  t = await startTestTenant();
  tenant = await bootstrapTenant(t);
});

afterAll(async () => {
  await t?.close();
});

const count = async (sql: string, params: unknown[] = []) =>
  (await t.client.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${sql}`, params)).rows[0]?.n;

describe("bootstrapTenant", () => {
  it("sets the tenant up through the real bootstrap, with its audit row", async () => {
    expect(tenant.reseller).toMatchObject({
      type: "reseller",
      parentOrgId: null,
      status: "active",
    });
    expect(tenant.wallet).toMatchObject({ orgId: tenant.reseller.id, kind: "org_wallet" });
    expect(tenant.salesIncome).toMatchObject({ orgId: tenant.reseller.id, kind: "sales_income" });
    for (const account of Object.values(tenant.systemAccounts)) {
      expect(account.orgId).toBeNull();
    }
    const audit = await auditRows(t.client);
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ action: "internal.bootstrap", decision: "allow" });
  });

  it("sets no sub-reseller limit unless a test asks for one", async () => {
    const settings = await t.prisma.tenantSettings.findFirstOrThrow();
    expect(settings.maxSubResellers).toBeNull();
  });
});

describe("org factories", () => {
  it("builds an org tree that passes the parent-type trigger", async () => {
    const tree = await orgTree(t, { subResellers: 2, agentsPerSubReseller: 3 });
    expect(tree.tenant.reseller.id).toBe(tenant.reseller.id);
    expect(tree.subResellers).toHaveLength(2);
    for (const sub of tree.subResellers) {
      expect(sub.org).toMatchObject({ type: "sub_reseller", parentOrgId: tenant.reseller.id });
      expect(sub.wallet).toMatchObject({ orgId: sub.org.id, kind: "org_wallet" });
      expect(sub.salesIncome).toMatchObject({ orgId: sub.org.id, kind: "sales_income" });
      expect(sub.agents).toHaveLength(3);
      for (const agent of sub.agents) {
        expect(agent.org).toMatchObject({ type: "agent", parentOrgId: sub.org.id });
        expect(agent.wallet).toMatchObject({ orgId: agent.org.id, kind: "org_wallet" });
      }
    }
  });

  it("leaves the parent-type trigger on (the factories do not get around it)", async () => {
    await expect(
      t.prisma.org.create({
        data: { type: "agent", parentOrgId: tenant.reseller.id, name: "Wrong", status: "active" },
      }),
    ).rejects.toThrow(/the parent of an agent must be a sub_reseller/);
  });

  it("refuses a 6th agent under one sub-reseller (BR-302)", async () => {
    const sub = await createSubReseller(t);
    for (let i = 0; i < MAX_AGENTS_PER_SUB_RESELLER; i += 1) {
      await createAgent(t, { subReseller: sub.org });
    }
    await expect(createAgent(t, { subReseller: sub.org })).rejects.toThrow(
      "BR-302: a sub_reseller has at most 5 agents",
    );
    expect(await count("org WHERE parent_org_id = $1", [sub.org.id])).toBe(5);
  });

  it("orgTree refuses more than 5 agents per sub-reseller before creating anything", async () => {
    const before = await count("org");
    await expect(orgTree(t, { agentsPerSubReseller: 6 })).rejects.toThrow(/BR-302/);
    expect(await count("org")).toBe(before);
  });

  it("refuses a sub-reseller over tenant_settings.max_sub_resellers", async () => {
    const limited = await startTestTenant();
    try {
      await expect(createSubReseller(limited)).rejects.toThrow(/call bootstrapTenant\(\) first/);
      await bootstrapTenant(limited, { maxSubResellers: 2 });
      await createSubReseller(limited);
      await createSubReseller(limited);
      await expect(createSubReseller(limited)).rejects.toThrow(
        "createSubReseller: max_sub_resellers (2) reached",
      );
    } finally {
      await limited.close();
    }
  });
});

describe("createUser", () => {
  it("makes an active, non-admin user with the fake password hash by default", async () => {
    const user = await createUser(t, { org: tenant.reseller });
    expect(user).toMatchObject({
      orgId: tenant.reseller.id,
      status: "active",
      isOrgAdmin: false,
      passwordHash: TEST_PASSWORD_HASH,
    });
    expect(TEST_PASSWORD_HASH).toBe("test-only-not-a-real-hash");
  });

  it("takes the org, status and admin flag; an invited user has no password yet", async () => {
    const { org } = await createSubReseller(t);
    const admin = await createUser(t, { org, isOrgAdmin: true, status: "invited" });
    expect(admin).toMatchObject({
      orgId: org.id,
      isOrgAdmin: true,
      status: "invited",
      passwordHash: null,
    });
    const other = await createUser(t, { org });
    expect(other.username).not.toBe(admin.username);
    expect(other.email).not.toBe(admin.email);
  });
});

describe("createYesimAccount and createEsim", () => {
  it("makes an active account for an org, and an unassigned one without", async () => {
    const { org } = await createSubReseller(t);
    expect(await createYesimAccount(t, { org })).toMatchObject({
      orgId: org.id,
      status: "active",
      accountType: "package_only",
    });
    expect(await createYesimAccount(t)).toMatchObject({ orgId: null, status: "unassigned" });
  });

  it("leaves the account check on: an unassigned account cannot have an org", async () => {
    await expect(
      createYesimAccount(t, { org: tenant.reseller, status: "unassigned" }),
    ).rejects.toThrow(/yesim_account_org_check/);
  });

  it("writes the matching esim_assignment with the eSIM", async () => {
    const { org } = await createSubReseller(t);
    const account = await createYesimAccount(t, { org });
    const { esim, assignment } = await createEsim(t, { account });
    expect(esim).toMatchObject({ orgId: org.id, yesimAccountId: account.id, status: "free" });
    expect(assignment).toMatchObject({
      esimId: esim.id,
      orgId: org.id,
      validTo: null,
      reason: "import",
      assignedById: null,
    });
    expect(await count("esim_assignment WHERE esim_id = $1 AND valid_to IS NULL", [esim.id])).toBe(
      1,
    );
  });

  it("takes a different owner and reason", async () => {
    const tree = await orgTree(t);
    const sub = tree.subResellers[0];
    const agent = sub?.agents[0];
    if (!sub || !agent) throw new Error("tree is missing its orgs");
    const account = await createYesimAccount(t, { org: sub.org });
    const seller = await createUser(t, { org: sub.org });
    const { esim, assignment } = await createEsim(t, {
      account,
      org: agent.org,
      reason: "sale",
      assignedById: seller.id,
    });
    expect(esim.orgId).toBe(agent.org.id);
    expect(assignment).toMatchObject({
      orgId: agent.org.id,
      reason: "sale",
      assignedById: seller.id,
    });
  });

  it("refuses an account that is not active", async () => {
    const account = await createYesimAccount(t);
    await expect(createEsim(t, { account, org: tenant.reseller })).rejects.toThrow(
      /only active accounts hold eSIMs/,
    );
  });
});

describe("ledger factories", () => {
  it("has the database reject an unbalanced transaction, and keeps nothing", async () => {
    const before = await count("ledger_transaction");
    await expect(
      postLedgerTransaction(t, {
        entries: [
          { account: tenant.wallet, amount: "2.5" },
          { account: tenant.systemAccounts.unattributed, amount: "-1" },
        ],
      }),
    ).rejects.toThrow(/entries must add up to 0/);
    expect(await count("ledger_transaction")).toBe(before);
  });

  it("balanceOf matches the entries", async () => {
    const { wallet } = await createSubReseller(t);
    const system = tenant.systemAccounts.unattributed;
    const systemBefore = await balanceOf(t, system);
    expect(await balanceOf(t, wallet)).toBe("0.000000");

    const posted = await postLedgerTransaction(t, {
      entries: [
        { account: wallet, amount: "10" },
        { account: system, amount: "-10" },
      ],
    });
    expect(posted.transaction.type).toBe("adjustment");
    expect(posted.entries.map((e) => e.orgId)).toEqual([wallet.orgId, null]);
    await postLedgerTransaction(t, {
      entries: [
        { account: wallet, amount: "-2.5" },
        { account: system, amount: 1.25 },
        { account: system, amount: "1.25" },
      ],
    });

    expect(await balanceOf(t, wallet)).toBe("7.500000");
    expect(Number(await balanceOf(t, system)) - Number(systemBefore)).toBe(-7.5);
  });
});
