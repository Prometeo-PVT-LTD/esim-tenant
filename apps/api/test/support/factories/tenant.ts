import type { TenantBootstrapRequest } from "@esim-tenant/contracts";
import type { LedgerAccount, Org } from "../../../src/generated/prisma/client.js";
import { matchInternalRoute } from "../../../src/internal/internal-routes.js";
import { InternalService } from "../../../src/internal/internal.service.js";
import type { InternalRequestState } from "../../../src/internal/request-state.js";
import { bootstrapBody } from "../internal-fixtures.js";
import type { TestTenant } from "../test-tenant.js";
import { unique } from "./unique.js";

export interface BootstrapOptions {
  /** tenant_settings.max_sub_resellers. Default null: no limit. */
  readonly maxSubResellers?: number | null;
  /** Other fields of the bootstrap body (made-up values by default). */
  readonly body?: Partial<TenantBootstrapRequest>;
}

export interface BootstrappedTenant {
  readonly reseller: Org;
  readonly wallet: LedgerAccount;
  readonly salesIncome: LedgerAccount;
  readonly systemAccounts: {
    readonly yesimCost: LedgerAccount;
    readonly yesimBalance: LedgerAccount;
    readonly overrunLoss: LedgerAccount;
    readonly rounding: LedgerAccount;
    readonly unattributed: LedgerAccount;
  };
}

/**
 * Sets the tenant up through the real bootstrap service, exactly as
 * POST /internal/v1/bootstrap would (including its audit row): tenant settings, the
 * reseller org, its wallet and sales income, the system ledger accounts and the brand.
 * Calling it again returns what the first call created.
 */
export async function bootstrapTenant(
  t: TestTenant,
  options: BootstrapOptions = {},
): Promise<BootstrappedTenant> {
  const defaults = bootstrapBody();
  const body: TenantBootstrapRequest = {
    ...defaults,
    ...options.body,
    limits: {
      ...defaults.limits,
      ...options.body?.limits,
      maxSubResellers: options.maxSubResellers ?? null,
    },
  };
  const call: InternalRequestState = {
    requestId: `factory-bootstrap-${unique()}`,
    route: matchInternalRoute("POST", "/internal/v1/bootstrap"),
    authenticated: true,
  };
  await t.module.get(InternalService).bootstrap(body, call);
  const tenant = await findBootstrappedTenant(t);
  if (!tenant) throw new Error("bootstrapTenant: bootstrap finished but its rows are missing");
  return tenant;
}

/** What bootstrap created, read from the database, or null before bootstrap. */
export async function findBootstrappedTenant(t: TestTenant): Promise<BootstrappedTenant | null> {
  const reseller = await t.prisma.org.findFirst({ where: { type: "reseller" } });
  if (!reseller) return null;
  const accounts = await t.prisma.ledgerAccount.findMany({
    where: { OR: [{ orgId: reseller.id }, { orgId: null }] },
  });
  const kind = (name: LedgerAccount["kind"], orgId: string | null): LedgerAccount => {
    const found = accounts.find((a) => a.kind === name && a.orgId === orgId);
    if (!found) throw new Error(`Bootstrap ledger account ${name} is missing`);
    return found;
  };
  return {
    reseller,
    wallet: kind("org_wallet", reseller.id),
    salesIncome: kind("sales_income", reseller.id),
    systemAccounts: {
      yesimCost: kind("yesim_cost", null),
      yesimBalance: kind("yesim_balance", null),
      overrunLoss: kind("overrun_loss", null),
      rounding: kind("rounding", null),
      unattributed: kind("unattributed", null),
    },
  };
}
