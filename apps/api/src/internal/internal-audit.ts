import type { InternalApiRouteName } from "@esim-tenant/contracts";
import { Inject, Injectable } from "@nestjs/common";
import { z } from "zod";
import type { Prisma } from "../generated/prisma/client.js";
import { type AppendedAuditRow, AuditWriter } from "../core/audit/audit-writer.js";
import { TENANT_CONFIG, type TenantConfig } from "../core/config/config.js";
import type { MatchedRoute } from "./internal-routes.js";
import type { InternalRequestState } from "./request-state.js";

/** The audit action written for each route. */
export const INTERNAL_AUDIT_ACTIONS = {
  status: "internal.status.read",
  limits: "internal.limits.update",
  bootstrap: "internal.bootstrap",
  initialSync: "internal.initial_sync.request",
  goLive: "internal.go_live",
  supportSessionEnd: "internal.support_session.end",
} as const satisfies Record<InternalApiRouteName, string>;

/** For a refused call to a path that is not one of the routes. The path itself is not stored. */
export const UNKNOWN_ROUTE_ACTION = "internal.unknown_route";

const isUuid = (value: string | undefined): value is string =>
  value !== undefined && z.uuid().safeParse(value).success;

/**
 * Writes the audit row of an /internal call. org_id is always null (a platform action).
 * Only codes and ids are stored: never the key, headers or bodies.
 */
@Injectable()
export class InternalAudit {
  constructor(
    private readonly writer: AuditWriter,
    @Inject(TENANT_CONFIG) private readonly config: TenantConfig,
  ) {}

  /** The resource a route acts on. A path id is stored only if it is a UUID. */
  resourceOf(route: MatchedRoute | null): { resourceType: string; resourceId: string } {
    if (!route) return { resourceType: "internal_api", resourceId: "unknown" };
    if (route.name === "supportSessionEnd") {
      const id = route.params.id;
      return { resourceType: "support_session", resourceId: isUuid(id) ? id : "invalid" };
    }
    return { resourceType: "tenant", resourceId: this.config.TENANT_ID };
  }

  private event(state: InternalRequestState, decision: "allow" | "deny", reason: string | null) {
    return {
      orgId: null,
      action: state.route ? INTERNAL_AUDIT_ACTIONS[state.route.name] : UNKNOWN_ROUTE_ACTION,
      ...this.resourceOf(state.route),
      decision,
      reason,
      requestId: state.requestId,
    };
  }

  /**
   * A successful call, inside the transaction that made its change (if any). reason notes
   * an outcome worth seeing, e.g. "older_update_ignored"; usually there is none.
   */
  allowed(
    tx: Prisma.TransactionClient,
    state: InternalRequestState,
    reason: string | null = null,
  ): Promise<AppendedAuditRow> {
    return this.writer.append(tx, this.event(state, "allow", reason));
  }

  /** A successful call that changed nothing, in a transaction of its own. */
  allowedAlone(state: InternalRequestState): Promise<AppendedAuditRow> {
    return this.writer.appendAlone(this.event(state, "allow", null));
  }

  /** A call with a valid key that was refused (409, 422) or failed (500). */
  refused(state: InternalRequestState, reason: string): Promise<AppendedAuditRow> {
    return this.writer.appendAlone(this.event(state, "allow", reason));
  }

  /** A call without a valid key. */
  denied(state: InternalRequestState, reason: string): Promise<AppendedAuditRow> {
    return this.writer.appendAlone(this.event(state, "deny", reason));
  }
}
