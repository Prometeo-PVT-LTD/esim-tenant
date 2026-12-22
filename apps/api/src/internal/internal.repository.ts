import type { TenantBootstrapRequest } from "@esim-tenant/contracts";
import { Injectable } from "@nestjs/common";
import type { Prisma } from "../generated/prisma/client.js";
import { PrismaService } from "../core/database/prisma.service.js";

/** The ledger accounts bootstrap creates, by the names the contract uses. */
export interface BootstrapLedgerAccounts {
  readonly orgWallet: string;
  readonly salesIncome: string;
  readonly yesimCost: string;
  readonly yesimBalance: string;
  readonly overrunLoss: string;
  readonly rounding: string;
  readonly unattributed: string;
}

/** What bootstrap created, or found already there. */
export interface BootstrapRecord {
  readonly tenantId: string;
  readonly resellerOrgId: string;
  readonly ledgerAccounts: BootstrapLedgerAccounts;
  readonly firstAdminInvitedAt: Date | null;
}

const SYSTEM_KINDS = {
  yesimCost: "yesim_cost",
  yesimBalance: "yesim_balance",
  overrunLoss: "overrun_loss",
  rounding: "rounding",
  unattributed: "unattributed",
} as const;

/** All database access of the /internal endpoints. */
@Injectable()
export class InternalRepository {
  constructor(private readonly prisma: PrismaService) {}

  /** The one tenant_settings row, or null before bootstrap. */
  settings(tx: Prisma.TransactionClient = this.prisma) {
    return tx.tenantSettings.findFirst();
  }

  /**
   * The tenant_settings row, locked until the transaction ends so two calls cannot change
   * it at the same time. Null before bootstrap.
   */
  async lockSettings(tx: Prisma.TransactionClient) {
    await tx.$queryRaw`SELECT 1 FROM tenant_settings FOR UPDATE`;
    return tx.tenantSettings.findFirst();
  }

  updateSettings(
    tx: Prisma.TransactionClient,
    tenantId: string,
    data: Prisma.TenantSettingsUpdateInput,
  ) {
    return tx.tenantSettings.update({ where: { tenantId }, data });
  }

  /**
   * Records a support session as ended, once. A repeat changes nothing and returns the
   * first row.
   */
  async revokeSupportSession(
    tx: Prisma.TransactionClient,
    sessionId: string,
    expiresAt: Date,
  ): Promise<{ revokedAt: Date }> {
    await tx.$executeRaw`
      INSERT INTO revoked_support_session (session_id, expires_at)
      VALUES (${sessionId}::uuid, ${expiresAt})
      ON CONFLICT (session_id) DO NOTHING`;
    return tx.revokedSupportSession.findUniqueOrThrow({
      where: { sessionId },
      select: { revokedAt: true },
    });
  }

  async counts(): Promise<{ orgs: number; users: number; esims: number }> {
    const [orgs, users, esims] = await Promise.all([
      this.prisma.org.count(),
      this.prisma.user.count(),
      this.prisma.esim.count(),
    ]);
    return { orgs, users, esims };
  }

  async firstWebhookAt(): Promise<Date | null> {
    const result = await this.prisma.webhookEvent.aggregate({ _min: { receivedAt: true } });
    return result._min.receivedAt;
  }

  async firstCdrAt(): Promise<Date | null> {
    const result = await this.prisma.cdrFile.aggregate({ _min: { downloadedAt: true } });
    return result._min.downloadedAt;
  }

  /**
   * Creates everything bootstrap sets up, inside the caller's transaction. Fails with a
   * unique-constraint error if tenant_settings or the reseller org already exists.
   */
  async createBootstrap(
    tx: Prisma.TransactionClient,
    body: TenantBootstrapRequest,
    now: Date,
  ): Promise<BootstrapRecord> {
    const { limits } = body;
    await tx.tenantSettings.create({
      data: {
        tenantId: body.tenantId,
        tenantName: body.tenantName,
        planCode: body.planCode,
        maxSubResellers: limits.maxSubResellers,
        maxEsims: limits.maxEsims,
        maxUsers: limits.maxUsers,
        maxPackageTemplates: limits.maxPackageTemplates,
        customBranding: limits.customBranding,
        customDomain: limits.customDomain,
        apiAccess: limits.apiAccess,
        defaultSafetyBufferEur: body.defaultSafetyBufferEur,
        yesimBalanceAlertEur: null,
        limitsSyncedAt: now,
        limitsPlatformUpdatedAt: new Date(limits.platformUpdatedAt),
        bootstrappedAt: now,
        firstAdminEmail: body.firstAdmin.email,
      },
    });

    const reseller = await tx.org.create({
      data: { type: "reseller", name: body.tenantName, status: "active", parentOrgId: null },
    });

    const orgAccount = (kind: "org_wallet" | "sales_income") =>
      tx.ledgerAccount.create({ data: { orgId: reseller.id, kind, currency: "EUR" } });
    const systemAccount = (kind: (typeof SYSTEM_KINDS)[keyof typeof SYSTEM_KINDS]) =>
      tx.ledgerAccount.create({ data: { orgId: null, kind, currency: "EUR" } });

    const orgWallet = await orgAccount("org_wallet");
    const salesIncome = await orgAccount("sales_income");
    const yesimCost = await systemAccount("yesim_cost");
    const yesimBalance = await systemAccount("yesim_balance");
    const overrunLoss = await systemAccount("overrun_loss");
    const rounding = await systemAccount("rounding");
    const unattributed = await systemAccount("unattributed");

    // The default look: only the names are set; logos, colours and contacts stay empty.
    await tx.brandProfile.create({
      data: {
        orgId: reseller.id,
        displayName: body.brand.displayName,
        emailSenderName: body.brand.displayName,
      },
    });

    return {
      tenantId: body.tenantId,
      resellerOrgId: reseller.id,
      ledgerAccounts: {
        orgWallet: orgWallet.id,
        salesIncome: salesIncome.id,
        yesimCost: yesimCost.id,
        yesimBalance: yesimBalance.id,
        overrunLoss: overrunLoss.id,
        rounding: rounding.id,
        unattributed: unattributed.id,
      },
      firstAdminInvitedAt: null,
    };
  }

  /**
   * What an earlier bootstrap created, or null if anything is missing (no settings, no
   * reseller org, or a missing ledger account).
   */
  async existingBootstrap(): Promise<BootstrapRecord | null> {
    const settings = await this.prisma.tenantSettings.findFirst();
    const reseller = await this.prisma.org.findFirst({ where: { type: "reseller" } });
    if (!settings || !reseller) return null;

    const accounts = await this.prisma.ledgerAccount.findMany({
      where: { OR: [{ orgId: reseller.id }, { orgId: null }] },
      select: { id: true, orgId: true, kind: true },
    });
    const find = (kind: string, orgId: string | null) =>
      accounts.find((account) => account.kind === kind && account.orgId === orgId)?.id;

    const ids = {
      orgWallet: find("org_wallet", reseller.id),
      salesIncome: find("sales_income", reseller.id),
      yesimCost: find(SYSTEM_KINDS.yesimCost, null),
      yesimBalance: find(SYSTEM_KINDS.yesimBalance, null),
      overrunLoss: find(SYSTEM_KINDS.overrunLoss, null),
      rounding: find(SYSTEM_KINDS.rounding, null),
      unattributed: find(SYSTEM_KINDS.unattributed, null),
    };
    if (Object.values(ids).some((id) => id === undefined)) return null;

    return {
      tenantId: settings.tenantId,
      resellerOrgId: reseller.id,
      ledgerAccounts: ids as BootstrapLedgerAccounts,
      firstAdminInvitedAt: settings.firstAdminInvitedAt,
    };
  }
}
