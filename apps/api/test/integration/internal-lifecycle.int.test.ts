import {
  internalApiErrorSchema,
  type TenantLimitsRequest,
  type TenantLimitsResponse,
  tenantGoLiveResponseSchema,
  tenantInitialSyncResponseSchema,
  tenantLimitsResponseSchema,
  tenantStatusResponseSchema,
  tenantSupportSessionEndResponseSchema,
} from "@esim-tenant/contracts";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { computeAuditHash } from "../../src/core/audit/audit-hash.js";
import { bootstrapBody } from "../support/internal-fixtures.js";
import { auditRows, type InternalApp, startInternalApp } from "../support/internal-app.js";

const SESSION = "019b4a3e-7c2a-7d1e-9f00-00000000c001";
const OTHER_SESSION = "019b4a3e-7c2a-7d1e-9f00-00000000c002";

let app: InternalApp;
let rowsBefore = 0;

beforeAll(async () => {
  app = await startInternalApp();
});

afterAll(async () => {
  await app?.close();
});

beforeEach(async () => {
  rowsBefore = (await auditRows(app.client)).length;
});

async function newRows() {
  return (await auditRows(app.client)).slice(rowsBefore);
}

/** A limits body; platformUpdatedAt defaults to a time after bootstrap's. */
function limitsBody(overrides: Partial<TenantLimitsRequest> = {}): TenantLimitsRequest {
  return {
    maxSubResellers: 20,
    maxEsims: 5000,
    maxUsers: null,
    maxPackageTemplates: 100,
    customBranding: false,
    customDomain: true,
    apiAccess: true,
    platformUpdatedAt: "2026-12-23T09:00:00Z",
    suspended: false,
    ...overrides,
  };
}

async function putLimits(body: TenantLimitsRequest, requestId?: string) {
  const result = await app.call("PUT", "/internal/v1/limits", { body, requestId });
  expect(result.status).toBe(200);
  return tenantLimitsResponseSchema.parse(result.body);
}

async function storedSettings() {
  return (await app.client.query(`SELECT * FROM tenant_settings`)).rows[0];
}

async function status() {
  const result = await app.call("GET", "/internal/v1/status");
  return tenantStatusResponseSchema.parse(result.body);
}

// The tests run in order on one database: before bootstrap, then after.
describe("before bootstrap", () => {
  it.each([
    ["PUT", "/internal/v1/limits", limitsBody(), "internal.limits.update"],
    ["POST", "/internal/v1/initial-sync", {}, "internal.initial_sync.request"],
    ["POST", "/internal/v1/go-live", {}, "internal.go_live"],
  ])("%s %s is 409, with an allow row giving the reason", async (method, path, body, action) => {
    const result = await app.call(method, path, { body, requestId: "req-early" });
    expect(result.status).toBe(409);
    expect(internalApiErrorSchema.parse(result.body).error).toEqual({
      code: "conflict",
      message: "The tenant is not bootstrapped yet",
    });
    expect(await newRows()).toMatchObject([
      { action, decision: "allow", reason: "conflict", request_id: "req-early" },
    ]);
    expect(
      (await app.client.query(`SELECT count(*)::int AS n FROM tenant_settings`)).rows[0],
    ).toEqual({ n: 0 });
  });

  it("bootstraps", async () => {
    const result = await app.call("POST", "/internal/v1/bootstrap", { body: bootstrapBody() });
    expect(result.status).toBe(200);
  });
});

describe("PUT /internal/v1/limits", () => {
  let applied: TenantLimitsResponse;

  it("stores the values and sets limits_synced_at", async () => {
    const before = await storedSettings();
    applied = await putLimits(limitsBody(), "req-limits");
    expect(applied).toEqual({
      maxSubResellers: 20,
      maxEsims: 5000,
      maxUsers: null,
      maxPackageTemplates: 100,
      customBranding: false,
      customDomain: true,
      apiAccess: true,
      platformUpdatedAt: "2026-12-23T09:00:00.000Z",
      suspendedAt: null,
      limitsSyncedAt: expect.any(String),
    });
    expect(Date.parse(applied.limitsSyncedAt)).toBeGreaterThan(before.limits_synced_at.getTime());

    const after = await storedSettings();
    expect(after).toMatchObject({
      max_sub_resellers: 20,
      max_esims: 5000,
      max_users: null,
      max_package_templates: 100,
      custom_branding: false,
      custom_domain: true,
      api_access: true,
      limits_platform_updated_at: new Date("2026-12-23T09:00:00Z"),
      suspended_at: null,
    });
    expect(await newRows()).toMatchObject([
      {
        action: "internal.limits.update",
        decision: "allow",
        reason: null,
        request_id: "req-limits",
      },
    ]);
  });

  it("applies a repeat with the same platformUpdatedAt", async () => {
    const repeat = await putLimits(limitsBody());
    expect({ ...repeat, limitsSyncedAt: "" }).toEqual({ ...applied, limitsSyncedAt: "" });
  });

  it("ignores an older update: nothing changes, and the stored values come back", async () => {
    const before = await storedSettings();
    const result = await putLimits(
      limitsBody({ maxEsims: 1, suspended: true, platformUpdatedAt: "2026-12-23T08:59:59Z" }),
      "req-older",
    );
    expect(result.maxEsims).toBe(5000);
    expect(result.suspendedAt).toBeNull();
    expect(result.platformUpdatedAt).toBe("2026-12-23T09:00:00.000Z");
    expect(await storedSettings()).toEqual(before);
    expect(await newRows()).toMatchObject([
      { decision: "allow", reason: "older_update_ignored", request_id: "req-older" },
    ]);
  });

  let suspendedAt: string;

  it("suspends: suspended_at is set", async () => {
    const result = await putLimits(
      limitsBody({ suspended: true, platformUpdatedAt: "2026-12-23T10:00:00Z" }),
    );
    expect(result.suspendedAt).not.toBeNull();
    suspendedAt = result.suspendedAt as string;
    expect((await status()).suspendedAt).toBe(suspendedAt);
  });

  it("keeps the first suspended_at while still suspended", async () => {
    const result = await putLimits(
      limitsBody({ suspended: true, maxUsers: 7, platformUpdatedAt: "2026-12-23T11:00:00Z" }),
    );
    expect(result.suspendedAt).toBe(suspendedAt);
    expect(result.maxUsers).toBe(7);
  });

  it("resumes: suspended_at is cleared", async () => {
    const result = await putLimits(
      limitsBody({ suspended: false, platformUpdatedAt: "2026-12-23T12:00:00Z" }),
    );
    expect(result.suspendedAt).toBeNull();
    expect((await storedSettings()).suspended_at).toBeNull();
    expect((await status()).suspendedAt).toBeNull();
  });

  it("refuses an invalid body with 422 and changes nothing", async () => {
    const before = await storedSettings();
    const result = await app.call("PUT", "/internal/v1/limits", {
      body: { ...limitsBody({ platformUpdatedAt: "2026-12-24T00:00:00Z" }), maxEsims: -1 },
    });
    expect(result.status).toBe(422);
    expect(await storedSettings()).toEqual(before);
  });

  it("applies only one of two calls at the same moment, in time order", async () => {
    const [a, b] = await Promise.all([
      putLimits(limitsBody({ maxEsims: 111, platformUpdatedAt: "2026-12-23T13:00:00Z" })),
      putLimits(limitsBody({ maxEsims: 222, platformUpdatedAt: "2026-12-23T14:00:00Z" })),
    ]);
    // whichever ran first, the newer update wins and stays
    expect(b.maxEsims).toBe(222);
    expect([111, 222]).toContain(a.maxEsims);
    expect((await storedSettings()).max_esims).toBe(222);
  });
});

describe("POST /internal/v1/initial-sync", () => {
  let requestedAt: string;

  it("records the request: 202, status waiting", async () => {
    const result = await app.call("POST", "/internal/v1/initial-sync", {
      body: {},
      requestId: "req-sync",
    });
    expect(result.status).toBe(202);
    const { initialSync } = tenantInitialSyncResponseSchema.parse(result.body);
    expect(initialSync).toEqual({
      status: "waiting",
      requestedAt: expect.any(String),
      finishedAt: null,
      error: null,
    });
    requestedAt = initialSync.requestedAt as string;
    expect(await newRows()).toMatchObject([
      { action: "internal.initial_sync.request", decision: "allow", reason: null },
    ]);
    expect((await status()).initialSync).toEqual(initialSync);
  });

  it("a repeat is 202 too and changes nothing", async () => {
    const result = await app.call("POST", "/internal/v1/initial-sync", { body: { extra: 1 } });
    expect(result.status).toBe(202);
    const { initialSync } = tenantInitialSyncResponseSchema.parse(result.body);
    expect(initialSync).toMatchObject({ status: "waiting", requestedAt });
  });

  it("works without a body", async () => {
    const result = await app.call("POST", "/internal/v1/initial-sync");
    expect(result.status).toBe(202);
  });

  it("refuses a body that is not an object", async () => {
    const result = await app.call("POST", "/internal/v1/initial-sync", { rawBody: "[1,2]" });
    expect(result.status).toBe(422);
  });
});

describe("POST /internal/v1/go-live", () => {
  let liveAt: string;

  it("sets live_at", async () => {
    const result = await app.call("POST", "/internal/v1/go-live", { requestId: "req-live" });
    expect(result.status).toBe(200);
    liveAt = tenantGoLiveResponseSchema.parse(result.body).liveAt;
    expect(await newRows()).toMatchObject([
      { action: "internal.go_live", decision: "allow", reason: null, request_id: "req-live" },
    ]);
    expect((await status()).liveAt).toBe(liveAt);
  });

  it("a repeat returns the first live_at", async () => {
    const result = await app.call("POST", "/internal/v1/go-live", { body: {} });
    expect(result.status).toBe(200);
    expect(tenantGoLiveResponseSchema.parse(result.body).liveAt).toBe(liveAt);
  });
});

describe("POST /internal/v1/support-sessions/{id}/end", () => {
  let endedAt: string;
  const end = (id: string, body: unknown, requestId?: string) =>
    app.call("POST", `/internal/v1/support-sessions/${id}/end`, { body, requestId });

  it("adds the session to the revoked list", async () => {
    const result = await end(SESSION, { expiresAt: "2026-12-23T10:15:00Z" }, "req-end");
    expect(result.status).toBe(200);
    endedAt = tenantSupportSessionEndResponseSchema.parse(result.body).endedAt;

    const { rows } = await app.client.query(
      `SELECT session_id::text, revoked_at, expires_at FROM revoked_support_session`,
    );
    expect(rows).toEqual([
      {
        session_id: SESSION,
        revoked_at: new Date(endedAt),
        expires_at: new Date("2026-12-23T10:15:00Z"),
      },
    ]);
    expect(await newRows()).toMatchObject([
      {
        action: "internal.support_session.end",
        resource_type: "support_session",
        resource_id: SESSION,
        decision: "allow",
        reason: null,
        request_id: "req-end",
      },
    ]);
  });

  it("a repeat returns the first endedAt and keeps the first row", async () => {
    const result = await end(SESSION, { expiresAt: "2026-12-30T00:00:00Z" });
    expect(result.status).toBe(200);
    expect(tenantSupportSessionEndResponseSchema.parse(result.body).endedAt).toBe(endedAt);
    const { rows } = await app.client.query(`SELECT expires_at FROM revoked_support_session`);
    expect(rows).toEqual([{ expires_at: new Date("2026-12-23T10:15:00Z") }]);
  });

  it("keeps each session separately", async () => {
    const result = await end(OTHER_SESSION, { expiresAt: "2026-12-23T11:00:00Z" });
    expect(result.status).toBe(200);
    const { rows } = await app.client.query(
      `SELECT count(*)::int AS n FROM revoked_support_session`,
    );
    expect(rows[0]).toEqual({ n: 2 });
  });

  it.each([
    ["a missing expiresAt", SESSION, {}],
    ["a date that is not UTC", SESSION, { expiresAt: "2026-12-23T10:15:00+05:30" }],
    ["an id that is not a UUID", "session-1", { expiresAt: "2026-12-23T10:15:00Z" }],
  ])("refuses %s with 422", async (_case, id, body) => {
    const result = await end(id, body);
    expect(result.status).toBe(422);
    expect(internalApiErrorSchema.parse(result.body).error.code).toBe("invalid_input");
  });
});

describe("audit", () => {
  it("left one valid hash chain, one row per call", async () => {
    const { rows } = await app.client.query(
      `SELECT id::text, org_id::text, actor_user_id::text, platform_user_id::text,
              break_glass_session_id::text, action, resource_type, resource_id,
              decision::text, reason, request_id, created_at, prev_hash, hash
       FROM audit_event ORDER BY created_at, id`,
    );
    expect(rows.length).toBeGreaterThan(20);
    rows.forEach((row, index) => {
      expect(row.prev_hash).toBe(index === 0 ? null : rows[index - 1].hash);
      expect(row.hash).toBe(computeAuditHash(row.prev_hash, row));
      expect(row.org_id).toBeNull();
    });
  });
});
