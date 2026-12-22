import { describe, expect, it } from "vitest";
import { z } from "zod";
import {
  INTERNAL_API_ERROR_HTTP_STATUS,
  INTERNAL_API_ROUTES,
  INTERNAL_API_SCHEMAS,
  REQUEST_ID_HEADER,
  SERVICE_KEY_FORMAT,
  internalApiErrorSchema,
  moneyEurSchema,
  tenantBootstrapRequestSchema,
  tenantBootstrapResponseSchema,
  tenantGoLiveRequestSchema,
  tenantGoLiveResponseSchema,
  tenantInitialSyncRequestSchema,
  tenantInitialSyncResponseSchema,
  tenantLimitsRequestSchema,
  tenantLimitsResponseSchema,
  tenantStatusResponseSchema,
  tenantSupportSessionEndParamsSchema,
  tenantSupportSessionEndRequestSchema,
  tenantSupportSessionEndResponseSchema,
} from "../src/index.js";

const ID_1 = "019b4a3e-7c2a-7d1e-9f00-000000000001";
const ID_2 = "019b4a3e-7c2a-7d1e-9f00-000000000002";
const ID_3 = "019b4a3e-7c2a-7d1e-9f00-000000000003";
const AT = "2026-12-22T10:00:00Z";

const limits = {
  maxSubResellers: 10,
  maxEsims: null,
  maxUsers: 50,
  maxPackageTemplates: null,
  customBranding: true,
  customDomain: false,
  apiAccess: false,
  platformUpdatedAt: AT,
};

const initialSync = {
  status: "waiting",
  requestedAt: AT,
  finishedAt: null,
  error: null,
};

const valid = {
  statusResponse: {
    tenantId: ID_1,
    appVersion: "0.1.0",
    schemaVersion: "20261222000000_init",
    bootstrappedAt: AT,
    liveAt: null,
    suspendedAt: null,
    initialSync,
    counts: { orgs: 1, users: 0, esims: 0 },
    firstWebhookAt: null,
    firstCdrAt: null,
  },
  limitsRequest: { ...limits, suspended: false },
  limitsResponse: { ...limits, suspendedAt: null, limitsSyncedAt: AT },
  bootstrapRequest: {
    tenantId: ID_1,
    tenantName: "Test tenant",
    planCode: "INTERNAL",
    limits,
    defaultSafetyBufferEur: "2.000000",
    firstAdmin: { email: "admin@example.com" },
    brand: { displayName: "Test tenant" },
  },
  bootstrapResponse: {
    result: "created",
    resellerOrgId: ID_2,
    ledgerAccounts: {
      orgWallet: ID_1,
      salesIncome: ID_2,
      yesimCost: ID_3,
      yesimBalance: ID_1,
      overrunLoss: ID_2,
      rounding: ID_3,
      unattributed: ID_1,
    },
    firstAdminInvite: "pending",
  },
  initialSyncResponse: { initialSync },
  goLiveResponse: { liveAt: AT },
  supportSessionEndParams: { id: ID_1 },
  supportSessionEndRequest: { expiresAt: AT },
  supportSessionEndResponse: { endedAt: AT },
};

/** Each schema with a valid example, a field to remove, and a date field to break (if any). */
const cases: {
  name: string;
  schema: z.ZodType;
  example: Record<string, unknown>;
  requiredField: string;
  dateField?: string;
}[] = [
  {
    name: "status response",
    schema: tenantStatusResponseSchema,
    example: valid.statusResponse,
    requiredField: "tenantId",
    dateField: "bootstrappedAt",
  },
  {
    name: "limits request",
    schema: tenantLimitsRequestSchema,
    example: valid.limitsRequest,
    requiredField: "suspended",
    dateField: "platformUpdatedAt",
  },
  {
    name: "limits response",
    schema: tenantLimitsResponseSchema,
    example: valid.limitsResponse,
    requiredField: "suspendedAt",
    dateField: "limitsSyncedAt",
  },
  {
    name: "bootstrap request",
    schema: tenantBootstrapRequestSchema,
    example: valid.bootstrapRequest,
    requiredField: "defaultSafetyBufferEur",
  },
  {
    name: "bootstrap response",
    schema: tenantBootstrapResponseSchema,
    example: valid.bootstrapResponse,
    requiredField: "ledgerAccounts",
  },
  {
    name: "initial-sync response",
    schema: tenantInitialSyncResponseSchema,
    example: valid.initialSyncResponse,
    requiredField: "initialSync",
  },
  {
    name: "go-live response",
    schema: tenantGoLiveResponseSchema,
    example: valid.goLiveResponse,
    requiredField: "liveAt",
    dateField: "liveAt",
  },
  {
    name: "support-session end params",
    schema: tenantSupportSessionEndParamsSchema,
    example: valid.supportSessionEndParams,
    requiredField: "id",
  },
  {
    name: "support-session end request",
    schema: tenantSupportSessionEndRequestSchema,
    example: valid.supportSessionEndRequest,
    requiredField: "expiresAt",
    dateField: "expiresAt",
  },
  {
    name: "support-session end response",
    schema: tenantSupportSessionEndResponseSchema,
    example: valid.supportSessionEndResponse,
    requiredField: "endedAt",
    dateField: "endedAt",
  },
];

function without(obj: Record<string, unknown>, key: string): Record<string, unknown> {
  const copy = { ...obj };
  delete copy[key];
  return copy;
}

describe.each(cases)("$name", ({ schema, example, requiredField }) => {
  it("accepts a valid example", () => {
    expect(schema.safeParse(example).success).toBe(true);
  });

  it("rejects a missing required field", () => {
    expect(schema.safeParse(without(example, requiredField)).success).toBe(false);
  });

  it("ignores unknown fields", () => {
    const parsed = schema.parse({ ...example, addedInALaterVersion: true });
    expect(parsed).toEqual(example);
  });
});

describe.each(cases.filter((c) => c.dateField !== undefined))(
  "$name date field",
  ({ schema, example, dateField }) => {
    it.each(["22/12/2026", "2026-12-22", "2026-12-22T15:30:00+05:30"])("rejects %j", (bad) => {
      expect(schema.safeParse({ ...example, [dateField as string]: bad }).success).toBe(false);
    });
  },
);

describe("nullable dates", () => {
  it("accept null but not a missing field", () => {
    const status = valid.statusResponse;
    expect(tenantStatusResponseSchema.safeParse({ ...status, liveAt: null }).success).toBe(true);
    expect(tenantStatusResponseSchema.safeParse(without(status, "liveAt")).success).toBe(false);
  });
});

describe("status", () => {
  it("never has a null tenantId", () => {
    const status = { ...valid.statusResponse, tenantId: null };
    expect(tenantStatusResponseSchema.safeParse(status).success).toBe(false);
  });

  it("rejects an unknown initial sync status", () => {
    const status = {
      ...valid.statusResponse,
      initialSync: { ...initialSync, status: "paused" },
    };
    expect(tenantStatusResponseSchema.safeParse(status).success).toBe(false);
  });
});

describe("money", () => {
  it.each(["0", "2", "2.5", "2.000000", "999999999999.999999"])("accepts %s", (value) => {
    expect(moneyEurSchema.safeParse(value).success).toBe(true);
  });

  it.each(["-2.00", "+2", "2.0000001", "1e3", "1000000000000", ".5", "2.", "", " 2"])(
    "rejects %j",
    (value) => {
      expect(moneyEurSchema.safeParse(value).success).toBe(false);
    },
  );

  it("rejects a JSON number in the bootstrap request", () => {
    const body = { ...valid.bootstrapRequest, defaultSafetyBufferEur: 2 };
    expect(tenantBootstrapRequestSchema.safeParse(body).success).toBe(false);
  });
});

describe("limits", () => {
  it("rejects a negative or fractional count", () => {
    for (const bad of [-1, 1.5]) {
      const body = { ...valid.limitsRequest, maxEsims: bad };
      expect(tenantLimitsRequestSchema.safeParse(body).success).toBe(false);
    }
  });

  it("does not carry suspended inside bootstrap limits", () => {
    const body = {
      ...valid.bootstrapRequest,
      limits: { ...limits, suspended: true },
    };
    expect(tenantBootstrapRequestSchema.parse(body).limits).toEqual(limits);
  });
});

describe("bootstrap", () => {
  it("rejects a bad email and a tenantId that is not a UUID", () => {
    const badEmail = { ...valid.bootstrapRequest, firstAdmin: { email: "not-an-email" } };
    const badId = { ...valid.bootstrapRequest, tenantId: "tenant-1" };
    expect(tenantBootstrapRequestSchema.safeParse(badEmail).success).toBe(false);
    expect(tenantBootstrapRequestSchema.safeParse(badId).success).toBe(false);
  });

  it("accepts only pending or invited for firstAdminInvite", () => {
    for (const ok of ["pending", "invited"]) {
      const body = { ...valid.bootstrapResponse, firstAdminInvite: ok };
      expect(tenantBootstrapResponseSchema.safeParse(body).success).toBe(true);
    }
    const sent = { ...valid.bootstrapResponse, firstAdminInvite: "sent" };
    expect(tenantBootstrapResponseSchema.safeParse(sent).success).toBe(false);
  });
});

describe("empty request bodies", () => {
  it.each([
    ["initial-sync", tenantInitialSyncRequestSchema],
    ["go-live", tenantGoLiveRequestSchema],
  ])("%s accepts an empty object and ignores extra fields", (_name, schema) => {
    expect(schema.parse({})).toEqual({});
    expect(schema.parse({ extra: 1 })).toEqual({});
  });
});

describe("error body", () => {
  it("accepts each error code", () => {
    for (const code of ["unauthorized", "not_found", "conflict", "internal_error"]) {
      const body = { error: { code, message: "Something is wrong" } };
      expect(internalApiErrorSchema.safeParse(body).success).toBe(true);
    }
  });

  it("accepts the fixed 500 body", () => {
    const body = { error: { code: "internal_error", message: "Internal error" } };
    expect(internalApiErrorSchema.parse(body)).toEqual(body);
  });

  it("requires the issues list for invalid_input", () => {
    const withIssues = {
      error: {
        code: "invalid_input",
        message: "Invalid input",
        details: { issues: [{ path: "firstAdmin.email", message: "Invalid email" }] },
      },
    };
    const withoutDetails = { error: { code: "invalid_input", message: "Invalid input" } };
    expect(internalApiErrorSchema.safeParse(withIssues).success).toBe(true);
    expect(internalApiErrorSchema.safeParse(withoutDetails).success).toBe(false);
  });

  it("rejects an unknown code and a missing message", () => {
    const unknownCode = { error: { code: "forbidden", message: "No" } };
    const noMessage = { error: { code: "conflict" } };
    expect(internalApiErrorSchema.safeParse(unknownCode).success).toBe(false);
    expect(internalApiErrorSchema.safeParse(noMessage).success).toBe(false);
  });

  it("maps each code to its HTTP status", () => {
    expect(INTERNAL_API_ERROR_HTTP_STATUS).toEqual({
      unauthorized: 401,
      not_found: 404,
      conflict: 409,
      invalid_input: 422,
      internal_error: 500,
    });
  });
});

describe("constants", () => {
  it("names the request id header and the service key format", () => {
    expect(REQUEST_ID_HEADER).toBe("X-Request-Id");
    expect(SERVICE_KEY_FORMAT).toEqual({
      randomBytes: 32,
      encoding: "base64url",
      storedHash: "sha256",
      storedHashEncoding: "hex-lowercase",
    });
  });

  it("has schemas for every route, with the agreed success status", () => {
    expect(Object.keys(INTERNAL_API_SCHEMAS)).toEqual(Object.keys(INTERNAL_API_ROUTES));
    const statuses = Object.fromEntries(
      Object.entries(INTERNAL_API_SCHEMAS).map(([name, s]) => [name, s.successStatus]),
    );
    expect(statuses).toEqual({
      status: 200,
      limits: 200,
      bootstrap: 200,
      initialSync: 202,
      goLive: 200,
      supportSessionEnd: 200,
    });
  });
});

describe("contract snapshot", () => {
  it("matches the committed JSON Schema of every request and response", async () => {
    const toJson = (schema: z.ZodType | null) =>
      schema === null ? null : z.toJSONSchema(schema, { io: "input" });

    const snapshot = {
      routes: Object.fromEntries(
        Object.entries(INTERNAL_API_SCHEMAS).map(([name, s]) => [
          name,
          {
            ...INTERNAL_API_ROUTES[name as keyof typeof INTERNAL_API_ROUTES],
            successStatus: s.successStatus,
            params: toJson(s.params),
            request: toJson(s.request),
            response: toJson(s.response),
          },
        ]),
      ),
      error: toJson(internalApiErrorSchema),
    };

    await expect(`${JSON.stringify(snapshot, null, 2)}\n`).toMatchFileSnapshot(
      "./internal-api.schema.snap",
    );
  });
});
