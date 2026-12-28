import type { LedgerAccount, Org, OrgStatus } from "../../../src/generated/prisma/client.js";
import type { TestTenant } from "../test-tenant.js";
import { type BootstrappedTenant, bootstrapTenant, findBootstrappedTenant } from "./tenant.js";
import { unique } from "./unique.js";

/** BR-302 (ER model T2): a sub_reseller has at most 5 agents. */
export const MAX_AGENTS_PER_SUB_RESELLER = 5;

export interface OrgOptions {
  readonly name?: string;
  /** Default active. */
  readonly status?: OrgStatus;
  readonly safetyBufferEur?: string | null;
  /** The user who created the org. Default null (system). */
  readonly createdById?: string | null;
}

export interface CreatedSubReseller {
  readonly org: Org;
  readonly wallet: LedgerAccount;
  readonly salesIncome: LedgerAccount;
}

export interface CreatedAgent {
  readonly org: Org;
  readonly wallet: LedgerAccount;
}

/**
 * A sub-reseller under the reseller, with its org_wallet and sales_income (ER model T35).
 * Refused when tenant_settings.max_sub_resellers is reached (null = no limit). Needs
 * bootstrapTenant() first.
 */
export async function createSubReseller(
  t: TestTenant,
  options: OrgOptions = {},
): Promise<CreatedSubReseller> {
  return t.prisma.$transaction(async (tx) => {
    const reseller = await tx.org.findFirst({ where: { type: "reseller" } });
    const settings = await tx.tenantSettings.findFirst();
    if (!reseller || !settings) {
      throw new Error("createSubReseller: call bootstrapTenant() first");
    }
    const limit = settings.maxSubResellers;
    if (limit !== null && (await tx.org.count({ where: { type: "sub_reseller" } })) >= limit) {
      throw new Error(`createSubReseller: max_sub_resellers (${limit}) reached`);
    }
    const org = await tx.org.create({
      data: {
        type: "sub_reseller",
        parentOrgId: reseller.id,
        name: options.name ?? `Sub-reseller ${unique()}`,
        status: options.status ?? "active",
        safetyBufferEur: options.safetyBufferEur ?? null,
        createdById: options.createdById ?? null,
      },
    });
    const wallet = await tx.ledgerAccount.create({ data: { orgId: org.id, kind: "org_wallet" } });
    const salesIncome = await tx.ledgerAccount.create({
      data: { orgId: org.id, kind: "sales_income" },
    });
    return { org, wallet, salesIncome };
  });
}

/**
 * An agent under the given sub-reseller, with its org_wallet (ER model T35). A 6th agent
 * under one sub-reseller is refused (BR-302).
 */
export async function createAgent(
  t: TestTenant,
  options: OrgOptions & { readonly subReseller: Pick<Org, "id"> },
): Promise<CreatedAgent> {
  return t.prisma.$transaction(async (tx) => {
    const agents = await tx.org.count({
      where: { type: "agent", parentOrgId: options.subReseller.id },
    });
    if (agents >= MAX_AGENTS_PER_SUB_RESELLER) {
      throw new Error(`BR-302: a sub_reseller has at most ${MAX_AGENTS_PER_SUB_RESELLER} agents`);
    }
    const org = await tx.org.create({
      data: {
        type: "agent",
        parentOrgId: options.subReseller.id,
        name: options.name ?? `Agent ${unique()}`,
        status: options.status ?? "active",
        safetyBufferEur: options.safetyBufferEur ?? null,
        createdById: options.createdById ?? null,
      },
    });
    const wallet = await tx.ledgerAccount.create({ data: { orgId: org.id, kind: "org_wallet" } });
    return { org, wallet };
  });
}

export interface OrgTreeOptions {
  /** Default 1. */
  readonly subResellers?: number;
  /** Default 1, at most 5 (BR-302). */
  readonly agentsPerSubReseller?: number;
}

export interface OrgTree {
  readonly tenant: BootstrappedTenant;
  readonly subResellers: readonly (CreatedSubReseller & { readonly agents: CreatedAgent[] })[];
}

/**
 * The reseller with sub-resellers and their agents. Uses the existing setup, or bootstraps
 * one first (with no sub-reseller limit). More than 5 agents per sub-reseller is refused
 * before anything is created.
 */
export async function orgTree(t: TestTenant, options: OrgTreeOptions = {}): Promise<OrgTree> {
  const subCount = options.subResellers ?? 1;
  const agentCount = options.agentsPerSubReseller ?? 1;
  for (const [name, value] of [
    ["subResellers", subCount],
    ["agentsPerSubReseller", agentCount],
  ] as const) {
    if (!Number.isInteger(value) || value < 0) {
      throw new Error(`orgTree: ${name} must be a whole number of 0 or more`);
    }
  }
  if (agentCount > MAX_AGENTS_PER_SUB_RESELLER) {
    throw new Error(`BR-302: a sub_reseller has at most ${MAX_AGENTS_PER_SUB_RESELLER} agents`);
  }

  const tenant = (await findBootstrappedTenant(t)) ?? (await bootstrapTenant(t));
  const subResellers = [];
  for (let s = 0; s < subCount; s += 1) {
    const sub = await createSubReseller(t);
    const agents: CreatedAgent[] = [];
    for (let a = 0; a < agentCount; a += 1) {
      agents.push(await createAgent(t, { subReseller: sub.org }));
    }
    subResellers.push({ ...sub, agents });
  }
  return { tenant, subResellers };
}
