/**
 * Calls the platform makes to one tenant's internal API.
 * Every route is under INTERNAL_API_PREFIX and is called with that tenant's own
 * service key, sent as "Authorization: ServiceKey <key>".
 *
 * This file is identical in esim-tenant and esim-platform. Plain-language
 * description: internal-api.md in this package. Any shape change goes to the
 * tenant repo first, and the old shape is kept until every tenant has upgraded.
 *
 * Unknown fields are ignored (stripped) in both directions, so the current and
 * the previous tenant version can work side by side.
 */
import { z } from "zod";

export const INTERNAL_API_PREFIX = "/internal/v1";

/** Scheme used in the Authorization header: "Authorization: ServiceKey <key>". */
export const SERVICE_KEY_SCHEME = "ServiceKey";

/**
 * Format of the per-tenant service key. Description only; no hashing code here.
 * - The key is 32 random bytes, encoded as base64url (43 characters, no padding).
 * - The tenant never stores the key. Its SERVICE_KEY_HASH_FILE holds the SHA-256
 *   of the key, as lowercase hex (64 characters).
 */
export const SERVICE_KEY_FORMAT = {
  randomBytes: 32,
  encoding: "base64url",
  storedHash: "sha256",
  storedHashEncoding: "hex-lowercase",
} as const;

/** Header the platform sends on every call; the tenant writes it into its audit log. */
export const REQUEST_ID_HEADER = "X-Request-Id";

export const INTERNAL_API_ROUTES = {
  status: { method: "GET", path: "/status" },
  limits: { method: "PUT", path: "/limits" },
  bootstrap: { method: "POST", path: "/bootstrap" },
  initialSync: { method: "POST", path: "/initial-sync" },
  goLive: { method: "POST", path: "/go-live" },
  supportSessionEnd: { method: "POST", path: "/support-sessions/{id}/end" },
} as const;

export type InternalApiRouteName = keyof typeof INTERNAL_API_ROUTES;

// ---------------------------------------------------------------------------
// Building blocks
// ---------------------------------------------------------------------------

/** ISO 8601 date-time in UTC, ending in "Z", e.g. "2026-12-22T10:00:00Z". */
export const isoDateTimeSchema = z.iso.datetime();

/** The same, or null. The field is always present; it is never left out. */
export const nullableDateTimeSchema = isoDateTimeSchema.nullable();

export const uuidSchema = z.uuid();

/**
 * Money in EUR, matching numeric(18,6): a string, never a JSON number.
 * No sign, no exponent, 1 to 12 digits before the point and 0 to 6 after.
 * Zero is allowed. The tenant always answers with exactly 6 decimals.
 */
export const moneyEurSchema = z.string().regex(/^\d{1,12}(\.\d{1,6})?$/);

/** A count limit: a whole number of 0 or more, or null for unlimited. */
export const limitCountSchema = z.int().min(0).nullable();

/** The tenant's limits and features, copied from the platform's tenant_limit row. */
export const tenantLimitsSchema = z.object({
  maxSubResellers: limitCountSchema,
  maxEsims: limitCountSchema,
  maxUsers: limitCountSchema,
  maxPackageTemplates: limitCountSchema,
  customBranding: z.boolean(),
  customDomain: z.boolean(),
  apiAccess: z.boolean(),
  /** tenant_limit.updated_at on the platform. A call older than the stored one is ignored. */
  platformUpdatedAt: isoDateTimeSchema,
});
export type TenantLimits = z.infer<typeof tenantLimitsSchema>;

export const initialSyncStatusSchema = z.enum([
  "not_requested",
  "waiting",
  "running",
  "done",
  "failed",
]);
export type InitialSyncStatus = z.infer<typeof initialSyncStatusSchema>;

export const initialSyncSchema = z.object({
  status: initialSyncStatusSchema,
  requestedAt: nullableDateTimeSchema,
  finishedAt: nullableDateTimeSchema,
  error: z.string().nullable(),
});
export type InitialSync = z.infer<typeof initialSyncSchema>;

const emptyBodySchema = z.object({});

// ---------------------------------------------------------------------------
// Errors: every non-2xx response has this body
// ---------------------------------------------------------------------------

/** One invalid field. path uses dots, e.g. "firstAdmin.email"; never the submitted value. */
export const invalidInputIssueSchema = z.object({
  path: z.string(),
  message: z.string().min(1),
});

/** details for 422: which fields are wrong. Never secrets or submitted values. */
export const invalidInputDetailsSchema = z.object({
  issues: z.array(invalidInputIssueSchema).min(1),
});

export const internalApiErrorCodeSchema = z.enum([
  "unauthorized", // 401
  "not_found", // 404
  "conflict", // 409
  "invalid_input", // 422
  "internal_error", // 500
]);
export type InternalApiErrorCode = z.infer<typeof internalApiErrorCodeSchema>;

export const INTERNAL_API_ERROR_HTTP_STATUS = {
  unauthorized: 401,
  not_found: 404,
  conflict: 409,
  invalid_input: 422,
  internal_error: 500,
} as const satisfies Record<InternalApiErrorCode, number>;

export const internalApiErrorSchema = z.object({
  error: z.union([
    z.object({
      code: z.literal("invalid_input"),
      message: z.string().min(1),
      details: invalidInputDetailsSchema,
    }),
    z.object({
      code: z.enum(["unauthorized", "not_found", "conflict", "internal_error"]),
      message: z.string().min(1),
      /** Optional; a JSON object. Never secrets or submitted values. */
      details: z.record(z.string(), z.unknown()).optional(),
    }),
  ]),
});
export type InternalApiError = z.infer<typeof internalApiErrorSchema>;

// ---------------------------------------------------------------------------
// GET /internal/v1/status
// ---------------------------------------------------------------------------

export const tenantStatusResponseSchema = z.object({
  /** From the container's TENANT_ID value; known before bootstrap. */
  tenantId: uuidSchema,
  appVersion: z.string().min(1),
  /** Name of the newest migration applied to the tenant database. */
  schemaVersion: z.string().min(1),
  bootstrappedAt: nullableDateTimeSchema,
  liveAt: nullableDateTimeSchema,
  suspendedAt: nullableDateTimeSchema,
  initialSync: initialSyncSchema,
  counts: z.object({
    orgs: z.int().min(0),
    users: z.int().min(0),
    esims: z.int().min(0),
  }),
  firstWebhookAt: nullableDateTimeSchema,
  firstCdrAt: nullableDateTimeSchema,
});
export type TenantStatusResponse = z.infer<typeof tenantStatusResponseSchema>;

// ---------------------------------------------------------------------------
// PUT /internal/v1/limits (also used to suspend or resume the tenant)
// ---------------------------------------------------------------------------

export const tenantLimitsRequestSchema = tenantLimitsSchema.extend({
  suspended: z.boolean(),
});
export type TenantLimitsRequest = z.infer<typeof tenantLimitsRequestSchema>;

/** The values now stored, which are older ones if the call was ignored as out of date. */
export const tenantLimitsResponseSchema = tenantLimitsSchema.extend({
  suspendedAt: nullableDateTimeSchema,
  limitsSyncedAt: isoDateTimeSchema,
});
export type TenantLimitsResponse = z.infer<typeof tenantLimitsResponseSchema>;

// ---------------------------------------------------------------------------
// POST /internal/v1/bootstrap (seeds data only, starts no jobs)
// ---------------------------------------------------------------------------

export const tenantBootstrapRequestSchema = z.object({
  /** Must equal the container's TENANT_ID value (409 if not). */
  tenantId: uuidSchema,
  tenantName: z.string().min(1),
  planCode: z.string().min(1),
  limits: tenantLimitsSchema,
  defaultSafetyBufferEur: moneyEurSchema,
  firstAdmin: z.object({
    email: z.email(),
  }),
  brand: z.object({
    displayName: z.string().min(1),
  }),
});
export type TenantBootstrapRequest = z.infer<typeof tenantBootstrapRequestSchema>;

/** pending until the users task sends the invite; then invited. */
export const firstAdminInviteSchema = z.enum(["pending", "invited"]);

export const tenantBootstrapResponseSchema = z.object({
  result: z.enum(["created", "already_done"]),
  resellerOrgId: uuidSchema,
  ledgerAccounts: z.object({
    orgWallet: uuidSchema,
    salesIncome: uuidSchema,
    yesimCost: uuidSchema,
    yesimBalance: uuidSchema,
    overrunLoss: uuidSchema,
    rounding: uuidSchema,
    unattributed: uuidSchema,
  }),
  firstAdminInvite: firstAdminInviteSchema,
});
export type TenantBootstrapResponse = z.infer<typeof tenantBootstrapResponseSchema>;

// ---------------------------------------------------------------------------
// POST /internal/v1/initial-sync (first tariff and account sync, run as jobs)
// ---------------------------------------------------------------------------

export const tenantInitialSyncRequestSchema = emptyBodySchema;
export type TenantInitialSyncRequest = z.infer<typeof tenantInitialSyncRequestSchema>;

/** Returned with 202, on the first call and on repeats. Progress is read through status. */
export const tenantInitialSyncResponseSchema = z.object({
  initialSync: initialSyncSchema,
});
export type TenantInitialSyncResponse = z.infer<typeof tenantInitialSyncResponseSchema>;

// ---------------------------------------------------------------------------
// POST /internal/v1/go-live (recurring jobs start here)
// ---------------------------------------------------------------------------

export const tenantGoLiveRequestSchema = emptyBodySchema;
export type TenantGoLiveRequest = z.infer<typeof tenantGoLiveRequestSchema>;

/** Always the first liveAt, also on repeats. */
export const tenantGoLiveResponseSchema = z.object({
  liveAt: isoDateTimeSchema,
});
export type TenantGoLiveResponse = z.infer<typeof tenantGoLiveResponseSchema>;

// ---------------------------------------------------------------------------
// POST /internal/v1/support-sessions/{id}/end
// ---------------------------------------------------------------------------

/** {id} in the path: the platform's break_glass_session id. */
export const tenantSupportSessionEndParamsSchema = z.object({
  id: uuidSchema,
});
export type TenantSupportSessionEndParams = z.infer<typeof tenantSupportSessionEndParamsSchema>;

export const tenantSupportSessionEndRequestSchema = z.object({
  /** The session's original end. */
  expiresAt: isoDateTimeSchema,
});
export type TenantSupportSessionEndRequest = z.infer<typeof tenantSupportSessionEndRequestSchema>;

/** Always the first endedAt, also on repeats. */
export const tenantSupportSessionEndResponseSchema = z.object({
  endedAt: isoDateTimeSchema,
});
export type TenantSupportSessionEndResponse = z.infer<typeof tenantSupportSessionEndResponseSchema>;

// ---------------------------------------------------------------------------
// All routes together
// ---------------------------------------------------------------------------

/** Schemas and success status for each route. null = no path params or no body. */
export const INTERNAL_API_SCHEMAS = {
  status: {
    params: null,
    request: null,
    response: tenantStatusResponseSchema,
    successStatus: 200,
  },
  limits: {
    params: null,
    request: tenantLimitsRequestSchema,
    response: tenantLimitsResponseSchema,
    successStatus: 200,
  },
  bootstrap: {
    params: null,
    request: tenantBootstrapRequestSchema,
    response: tenantBootstrapResponseSchema,
    successStatus: 200,
  },
  initialSync: {
    params: null,
    request: tenantInitialSyncRequestSchema,
    response: tenantInitialSyncResponseSchema,
    successStatus: 202,
  },
  goLive: {
    params: null,
    request: tenantGoLiveRequestSchema,
    response: tenantGoLiveResponseSchema,
    successStatus: 200,
  },
  supportSessionEnd: {
    params: tenantSupportSessionEndParamsSchema,
    request: tenantSupportSessionEndRequestSchema,
    response: tenantSupportSessionEndResponseSchema,
    successStatus: 200,
  },
} as const satisfies Record<InternalApiRouteName, unknown>;
