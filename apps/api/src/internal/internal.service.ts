import type {
  InitialSync,
  TenantBootstrapRequest,
  TenantBootstrapResponse,
  TenantGoLiveResponse,
  TenantInitialSyncResponse,
  TenantLimitsRequest,
  TenantLimitsResponse,
  TenantStatusResponse,
  TenantSupportSessionEndRequest,
  TenantSupportSessionEndResponse,
} from "@esim-tenant/contracts";
import { Inject, Injectable } from "@nestjs/common";
import { Prisma } from "../generated/prisma/client.js";
import { TENANT_CONFIG, type TenantConfig } from "../core/config/config.js";
import { PrismaService } from "../core/database/prisma.service.js";
import { SchemaVersionService } from "../core/database/schema-version.service.js";
import { appVersion } from "./app-version.js";
import { InternalAudit } from "./internal-audit.js";
import { InternalApiException } from "./internal-errors.js";
import { type BootstrapRecord, InternalRepository } from "./internal.repository.js";
import type { InternalRequestState } from "./request-state.js";

const iso = (date: Date | null): string | null => (date ? date.toISOString() : null);

type SettingsRow = NonNullable<Awaited<ReturnType<InternalRepository["settings"]>>>;

const NOT_BOOTSTRAPPED = "The tenant is not bootstrapped yet";

function initialSyncOf(settings: SettingsRow | null): InitialSync {
  return {
    status: settings?.initialSyncStatus ?? "not_requested",
    requestedAt: iso(settings?.initialSyncRequestedAt ?? null),
    finishedAt: iso(settings?.initialSyncFinishedAt ?? null),
    error: settings?.initialSyncError ?? null,
  };
}

function limitsResponseOf(settings: SettingsRow): TenantLimitsResponse {
  return {
    maxSubResellers: settings.maxSubResellers,
    maxEsims: settings.maxEsims,
    maxUsers: settings.maxUsers,
    maxPackageTemplates: settings.maxPackageTemplates,
    customBranding: settings.customBranding,
    customDomain: settings.customDomain,
    apiAccess: settings.apiAccess,
    platformUpdatedAt: settings.limitsPlatformUpdatedAt.toISOString(),
    suspendedAt: iso(settings.suspendedAt),
    limitsSyncedAt: settings.limitsSyncedAt.toISOString(),
  };
}

/** A unique-constraint error: the row already exists (or another call is creating it). */
function isUniqueViolation(error: unknown): boolean {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

/** The rules of the /internal/v1 endpoints. */
@Injectable()
export class InternalService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly repository: InternalRepository,
    private readonly audit: InternalAudit,
    private readonly schema: SchemaVersionService,
    @Inject(TENANT_CONFIG) private readonly config: TenantConfig,
  ) {}

  /** GET status. Works before bootstrap: empty dates, zero counts, the configured tenant id. */
  async status(call: InternalRequestState): Promise<TenantStatusResponse> {
    const [settings, counts, firstWebhookAt, firstCdrAt, schema] = await Promise.all([
      this.repository.settings(),
      this.repository.counts(),
      this.repository.firstWebhookAt(),
      this.repository.firstCdrAt(),
      this.schema.status(),
    ]);
    if (!schema.version) throw new Error("status: the database has no migrations applied");

    const response: TenantStatusResponse = {
      tenantId: this.config.TENANT_ID,
      appVersion: appVersion(),
      schemaVersion: schema.version,
      bootstrappedAt: iso(settings?.bootstrappedAt ?? null),
      liveAt: iso(settings?.liveAt ?? null),
      suspendedAt: iso(settings?.suspendedAt ?? null),
      initialSync: initialSyncOf(settings),
      counts,
      firstWebhookAt: iso(firstWebhookAt),
      firstCdrAt: iso(firstCdrAt),
    };
    await this.audit.allowedAlone(call);
    return response;
  }

  /**
   * POST bootstrap. Everything is created in one transaction with its audit row. If it was
   * done before (or another call is doing it right now), the existing IDs are returned.
   */
  async bootstrap(
    body: TenantBootstrapRequest,
    call: InternalRequestState,
  ): Promise<TenantBootstrapResponse> {
    if (body.tenantId !== this.config.TENANT_ID) {
      throw InternalApiException.conflict("tenantId is not this deployment's tenant");
    }

    const existing = await this.repository.existingBootstrap();
    if (existing) return this.alreadyDone(existing, call);

    try {
      const created = await this.prisma.$transaction(async (tx) => {
        const record = await this.repository.createBootstrap(tx, body, new Date());
        await this.audit.allowed(tx, call);
        return record;
      });
      return this.response("created", created);
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      // Created in the meantime by another call, or partly present already.
      const found = await this.repository.existingBootstrap();
      if (!found) {
        throw InternalApiException.conflict(
          "The database already holds some setup data but not all of it; it needs a manual check",
        );
      }
      return this.alreadyDone(found, call);
    }
  }

  /**
   * PUT limits. An update older than the stored one changes nothing. suspended: true sets
   * suspended_at once (the first time is kept); false clears it.
   */
  limits(body: TenantLimitsRequest, call: InternalRequestState): Promise<TenantLimitsResponse> {
    return this.prisma.$transaction(async (tx) => {
      const settings = await this.repository.lockSettings(tx);
      if (!settings) throw InternalApiException.conflict(NOT_BOOTSTRAPPED);

      const platformUpdatedAt = new Date(body.platformUpdatedAt);
      if (platformUpdatedAt < settings.limitsPlatformUpdatedAt) {
        await this.audit.allowed(tx, call, "older_update_ignored");
        return limitsResponseOf(settings);
      }

      const updated = await this.repository.updateSettings(tx, settings.tenantId, {
        maxSubResellers: body.maxSubResellers,
        maxEsims: body.maxEsims,
        maxUsers: body.maxUsers,
        maxPackageTemplates: body.maxPackageTemplates,
        customBranding: body.customBranding,
        customDomain: body.customDomain,
        apiAccess: body.apiAccess,
        limitsPlatformUpdatedAt: platformUpdatedAt,
        limitsSyncedAt: new Date(),
        suspendedAt: body.suspended ? (settings.suspendedAt ?? new Date()) : null,
      });
      await this.audit.allowed(tx, call);
      return limitsResponseOf(updated);
    });
  }

  /**
   * POST initial-sync. The first call records the request (status waiting); repeats change
   * nothing. The sync itself runs once the job queue and the Yesim gateway exist.
   */
  initialSync(call: InternalRequestState): Promise<TenantInitialSyncResponse> {
    return this.prisma.$transaction(async (tx) => {
      let settings = await this.repository.lockSettings(tx);
      if (!settings) throw InternalApiException.conflict(NOT_BOOTSTRAPPED);
      if (settings.initialSyncStatus === "not_requested") {
        settings = await this.repository.updateSettings(tx, settings.tenantId, {
          initialSyncStatus: "waiting",
          initialSyncRequestedAt: new Date(),
        });
      }
      await this.audit.allowed(tx, call);
      return { initialSync: initialSyncOf(settings) };
    });
  }

  /** POST go-live. Sets live_at once; repeats return the first one. */
  goLive(call: InternalRequestState): Promise<TenantGoLiveResponse> {
    return this.prisma.$transaction(async (tx) => {
      let settings = await this.repository.lockSettings(tx);
      if (!settings) throw InternalApiException.conflict(NOT_BOOTSTRAPPED);
      if (!settings.liveAt) {
        settings = await this.repository.updateSettings(tx, settings.tenantId, {
          liveAt: new Date(),
        });
      }
      await this.audit.allowed(tx, call);
      return { liveAt: (settings.liveAt as Date).toISOString() };
    });
  }

  /**
   * POST support-sessions/{id}/end. Adds the session to the revoked list; a repeat returns
   * the first endedAt. Checking the list on support-token requests comes with support mode.
   */
  endSupportSession(
    sessionId: string,
    body: TenantSupportSessionEndRequest,
    call: InternalRequestState,
  ): Promise<TenantSupportSessionEndResponse> {
    return this.prisma.$transaction(async (tx) => {
      const row = await this.repository.revokeSupportSession(
        tx,
        sessionId,
        new Date(body.expiresAt),
      );
      await this.audit.allowed(tx, call);
      return { endedAt: row.revokedAt.toISOString() };
    });
  }

  private async alreadyDone(
    record: BootstrapRecord,
    call: InternalRequestState,
  ): Promise<TenantBootstrapResponse> {
    if (record.tenantId !== this.config.TENANT_ID) {
      throw InternalApiException.conflict("This database was set up for another tenant");
    }
    await this.audit.allowedAlone(call);
    return this.response("already_done", record);
  }

  private response(
    result: "created" | "already_done",
    record: BootstrapRecord,
  ): TenantBootstrapResponse {
    return {
      result,
      resellerOrgId: record.resellerOrgId,
      ledgerAccounts: record.ledgerAccounts,
      firstAdminInvite: record.firstAdminInvitedAt ? "invited" : "pending",
    };
  }
}
