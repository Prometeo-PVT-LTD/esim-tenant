import {
  REQUEST_ID_HEADER,
  type TenantBootstrapRequest,
  type TenantBootstrapResponse,
  type TenantGoLiveResponse,
  type TenantInitialSyncResponse,
  type TenantLimitsRequest,
  type TenantLimitsResponse,
  type TenantStatusResponse,
  type TenantSupportSessionEndParams,
  type TenantSupportSessionEndRequest,
  type TenantSupportSessionEndResponse,
  tenantBootstrapRequestSchema,
  tenantGoLiveRequestSchema,
  tenantInitialSyncRequestSchema,
  tenantLimitsRequestSchema,
  tenantSupportSessionEndParamsSchema,
  tenantSupportSessionEndRequestSchema,
} from "@esim-tenant/contracts";
import { Body, Controller, Get, HttpCode, Param, Post, Put } from "@nestjs/common";
import { ApiHeader, ApiSecurity, ApiTags } from "@nestjs/swagger";
import { InternalCall } from "./internal-call.decorator.js";
import { InternalRoute, SERVICE_KEY_SECURITY } from "./internal-openapi.js";
import { InternalService } from "./internal.service.js";
import type { InternalRequestState } from "./request-state.js";
import { ZodBodyPipe } from "./zod-body.pipe.js";

/**
 * The /internal/v1 endpoints. The service key was checked by the middleware before any of
 * these run. Thin: checks the input, then hands over to InternalService.
 */
@ApiTags("internal")
@ApiSecurity(SERVICE_KEY_SECURITY)
@ApiHeader({
  name: REQUEST_ID_HEADER,
  required: false,
  description:
    "Written into the audit log and sent back. 1 to 200 visible ASCII characters; " +
    "otherwise a new id is made.",
})
@Controller("internal/v1")
export class InternalController {
  constructor(private readonly service: InternalService) {}

  @Get("status")
  @InternalRoute("status", {
    summary: "Read the tenant's state",
    description:
      "Version, schema, bootstrap, go-live and suspension times, initial sync progress, " +
      "row counts and the first webhook and CDR times. Works before bootstrap.",
  })
  status(@InternalCall() call: InternalRequestState): Promise<TenantStatusResponse> {
    return this.service.status(call);
  }

  @Post("bootstrap")
  @HttpCode(200)
  @InternalRoute("bootstrap", {
    summary: "Set up a new tenant",
    description:
      "Creates the settings, the reseller org, its ledger accounts and the default brand, " +
      "in one transaction. A repeat returns the same ids with result already_done.",
    conflict: "tenantId is not this deployment's tenant, or the data is only partly there.",
  })
  bootstrap(
    @Body(new ZodBodyPipe(tenantBootstrapRequestSchema)) body: TenantBootstrapRequest,
    @InternalCall() call: InternalRequestState,
  ): Promise<TenantBootstrapResponse> {
    return this.service.bootstrap(body, call);
  }

  @Put("limits")
  @InternalRoute("limits", {
    summary: "Store the plan limits; suspend or resume",
    description:
      "An update older than the stored platformUpdatedAt changes nothing and returns the " +
      "stored values. suspended true sets suspendedAt (the first time is kept); false clears it.",
    conflict: "The tenant is not bootstrapped yet.",
  })
  limits(
    @Body(new ZodBodyPipe(tenantLimitsRequestSchema)) body: TenantLimitsRequest,
    @InternalCall() call: InternalRequestState,
  ): Promise<TenantLimitsResponse> {
    return this.service.limits(body, call);
  }

  @Post("initial-sync")
  @HttpCode(202)
  @InternalRoute("initialSync", {
    summary: "Ask for the first sync",
    description:
      "Records the request: status becomes waiting. Repeats change nothing. " +
      "Progress is read through status.",
    conflict: "The tenant is not bootstrapped yet.",
    bodyOptional: true,
  })
  initialSync(
    // The contract's body is an empty object; extra fields are ignored, anything else is 422.
    @Body(new ZodBodyPipe(tenantInitialSyncRequestSchema)) _body: unknown,
    @InternalCall() call: InternalRequestState,
  ): Promise<TenantInitialSyncResponse> {
    return this.service.initialSync(call);
  }

  @Post("go-live")
  @HttpCode(200)
  @InternalRoute("goLive", {
    summary: "Mark the tenant as live",
    description: "Sets liveAt once. Repeats return the first liveAt.",
    conflict: "The tenant is not bootstrapped yet.",
    bodyOptional: true,
  })
  goLive(
    @Body(new ZodBodyPipe(tenantGoLiveRequestSchema)) _body: unknown,
    @InternalCall() call: InternalRequestState,
  ): Promise<TenantGoLiveResponse> {
    return this.service.goLive(call);
  }

  @Post("support-sessions/:id/end")
  @HttpCode(200)
  @InternalRoute("supportSessionEnd", {
    summary: "End a support session",
    description:
      "Adds the session to the revoked list, so its token stops working at once. " +
      "A repeat returns the first endedAt.",
  })
  endSupportSession(
    @Param(new ZodBodyPipe(tenantSupportSessionEndParamsSchema))
    params: TenantSupportSessionEndParams,
    @Body(new ZodBodyPipe(tenantSupportSessionEndRequestSchema))
    body: TenantSupportSessionEndRequest,
    @InternalCall() call: InternalRequestState,
  ): Promise<TenantSupportSessionEndResponse> {
    return this.service.endSupportSession(params.id, body, call);
  }
}
