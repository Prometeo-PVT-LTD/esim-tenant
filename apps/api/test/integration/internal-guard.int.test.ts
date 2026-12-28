import { type InternalApiError, internalApiErrorSchema } from "@esim-tenant/contracts";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { TEST_SERVICE_KEY, TEST_SERVICE_KEY_HASH, TEST_VALUES } from "../support/settings.js";
import { auditRows, type InternalApp, startInternalApp } from "../support/internal-app.js";

// What every /internal call goes through, tested on the real endpoints of a tenant that is
// not bootstrapped: the key check, the request id, body checks, errors and their audit rows.
const SECRET_IN_ERROR = "made-up-secret-in-an-error-message";

const LIMITS = {
  maxSubResellers: 10,
  maxEsims: null,
  maxUsers: 50,
  maxPackageTemplates: null,
  customBranding: true,
  customDomain: false,
  apiAccess: false,
  platformUpdatedAt: "2026-12-22T10:00:00Z",
  suspended: false,
};
const SESSION = "019b4a3e-7c2a-7d1e-9f00-000000000001";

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

/** The audit rows written since the test started. */
async function newRows() {
  return (await auditRows(app.client)).slice(rowsBefore);
}

function expectErrorBody(body: unknown, code: string): InternalApiError {
  const parsed = internalApiErrorSchema.parse(body);
  expect(parsed.error.code).toBe(code);
  return parsed;
}

describe("service key", () => {
  it.each([
    ["no Authorization header", { key: null }, "missing_key"],
    ["an empty key", { authorization: "ServiceKey " }, "missing_key"],
    ["another scheme", { authorization: `Bearer ${TEST_SERVICE_KEY}` }, "wrong_scheme"],
    ["a wrong key", { key: "made-up-wrong-key-00000000000000000000000001" }, "wrong_key"],
    ["the stored hash as the key", { key: TEST_SERVICE_KEY_HASH }, "wrong_key"],
  ])("refuses %s with 401 and a deny row", async (_case, options, reason) => {
    const result = await app.call("GET", "/internal/v1/status", {
      ...options,
      requestId: `req-${reason}`,
    });
    expect(result.status).toBe(401);
    expect(result.body).toEqual({
      error: { code: "unauthorized", message: "Missing or invalid service key" },
    });
    expectErrorBody(result.body, "unauthorized");
    expect(result.requestId).toBe(`req-${reason}`);
    expect(await newRows()).toEqual([
      {
        action: "internal.status.read",
        resource_type: "tenant",
        resource_id: TEST_VALUES.TENANT_ID,
        decision: "deny",
        reason,
        request_id: `req-${reason}`,
        org_id: null,
        actor_user_id: null,
        platform_user_id: null,
      },
    ]);
  });

  it("lets the right key through, without a deny row", async () => {
    const result = await app.call("GET", "/internal/v1/status", { requestId: "req-ok" });
    expect(result.status).toBe(200);
    expect(await newRows()).toMatchObject([
      { action: "internal.status.read", decision: "allow", reason: null, request_id: "req-ok" },
    ]);
  });
});

describe("paths that are not routes", () => {
  it.each([
    ["GET", "/internal/v1/nothing-here"],
    ["GET", "/internal"],
    ["DELETE", "/internal/v1/status"],
    ["POST", "/internal/v2/bootstrap"],
  ])("without a key: %s %s is 401 with a deny row, like a real route", async (method, path) => {
    const result = await app.call(method, path, { key: null, requestId: "req-unknown" });
    expect(result.status).toBe(401);
    expectErrorBody(result.body, "unauthorized");
    expect(await newRows()).toMatchObject([
      {
        action: "internal.unknown_route",
        resource_type: "internal_api",
        resource_id: "unknown",
        decision: "deny",
        reason: "missing_key",
        request_id: "req-unknown",
      },
    ]);
  });

  it.each([
    ["GET", "/internal/v1/nothing-here"],
    ["GET", "/internal"],
    ["DELETE", "/internal/v1/status"],
  ])("with the key: %s %s is 404 not_found, with no audit row", async (method, path) => {
    const result = await app.call(method, path);
    expect(result.status).toBe(404);
    expect(result.body).toEqual({ error: { code: "not_found", message: "Not found" } });
    expect(await newRows()).toEqual([]);
  });

  it("leaves other paths alone", async () => {
    const result = await app.call("GET", "/health", { key: null });
    expect(result.status).toBe(200);
    expect(result.requestId).toBeNull();
    expect(await newRows()).toEqual([]);
  });
});

describe("request id", () => {
  it("returns the caller's id", async () => {
    const result = await app.call("GET", "/internal/v1/status", { requestId: "platform-req-42" });
    expect(result.requestId).toBe("platform-req-42");
  });

  it.each([
    ["missing", undefined],
    ["too long", "x".repeat(201)],
    ["with a space", "req 1"],
  ])("generates a new one when it is %s, and stores that one", async (_case, requestId) => {
    const result = await app.call("POST", "/internal/v1/initial-sync", { requestId });
    expect(result.requestId).toMatch(/^[0-9a-f-]{36}$/);
    expect(result.requestId).not.toBe(requestId);
    expect((await newRows())[0]?.request_id).toBe(result.requestId);
  });
});

describe("body checks (422)", () => {
  it("lists every wrong field, without the values sent", async () => {
    const result = await app.call("PUT", "/internal/v1/limits", {
      body: { ...LIMITS, maxEsims: "made-up-wrong-value", suspended: undefined },
      requestId: "req-422",
    });
    expect(result.status).toBe(422);
    const parsed = expectErrorBody(result.body, "invalid_input");
    const issues = (parsed.error.details as { issues: { path: string }[] }).issues;
    expect(issues.map((issue) => issue.path).sort()).toEqual(["maxEsims", "suspended"]);
    expect(result.text).not.toContain("made-up-wrong-value");
    expect(await newRows()).toMatchObject([
      {
        action: "internal.limits.update",
        decision: "allow",
        reason: "invalid_input",
        request_id: "req-422",
      },
    ]);
  });

  it("refuses a missing body", async () => {
    const result = await app.call("PUT", "/internal/v1/limits");
    expect(result.status).toBe(422);
    expectErrorBody(result.body, "invalid_input");
  });

  it("passes a valid body with unknown fields on to the endpoint", async () => {
    const result = await app.call("PUT", "/internal/v1/limits", {
      body: { ...LIMITS, suspended: true, addedLater: 1 },
    });
    // past the body check: this tenant is not bootstrapped, so the endpoint answers 409
    expect(result.status).toBe(409);
  });

  it("checks path parameters, and stores 'invalid' instead of a bad id", async () => {
    const result = await app.call("POST", "/internal/v1/support-sessions/not-a-uuid/end", {
      body: { expiresAt: "2026-12-22T10:00:00Z" },
    });
    expect(result.status).toBe(422);
    const parsed = expectErrorBody(result.body, "invalid_input");
    expect(JSON.stringify(parsed)).not.toContain("not-a-uuid");
    expect(await newRows()).toMatchObject([
      {
        action: "internal.support_session.end",
        resource_type: "support_session",
        resource_id: "invalid",
      },
    ]);
  });

  it("stores the session id when it is a UUID", async () => {
    const result = await app.call("POST", `/internal/v1/support-sessions/${SESSION}/end`, {
      body: { expiresAt: "not a date" },
    });
    expect(result.status).toBe(422);
    expect((await newRows())[0]).toMatchObject({ resource_id: SESSION });
  });

  it("broken JSON with the key: 422", async () => {
    const result = await app.call("PUT", "/internal/v1/limits", { rawBody: "{not json" });
    expect(result.status).toBe(422);
    expectErrorBody(result.body, "invalid_input");
    expect(await newRows()).toMatchObject([{ decision: "allow", reason: "invalid_input" }]);
  });

  it("broken JSON without the key: 401, so nothing is learned", async () => {
    const result = await app.call("PUT", "/internal/v1/limits", {
      key: null,
      rawBody: "{not json",
      requestId: "req-json",
    });
    expect(result.status).toBe(401);
    expect(result.requestId).toBe("req-json");
    expectErrorBody(result.body, "unauthorized");
    expect(await newRows()).toMatchObject([{ decision: "deny", reason: "missing_key" }]);
  });
});

describe("refused and failed calls", () => {
  it("409: the standard body and an allow row with the reason", async () => {
    const result = await app.call("POST", "/internal/v1/initial-sync", { requestId: "req-409" });
    expect(result.status).toBe(409);
    expect(result.body).toEqual({
      error: { code: "conflict", message: "The tenant is not bootstrapped yet" },
    });
    expect(await newRows()).toMatchObject([
      {
        action: "internal.initial_sync.request",
        decision: "allow",
        reason: "conflict",
        request_id: "req-409",
      },
    ]);
  });

  it("500: a fixed body; the details go to the log only, with the request id", async () => {
    // Make the support-session insert fail in this throwaway database only.
    await app.client.query(`
      CREATE FUNCTION test_fail_revoke() RETURNS trigger LANGUAGE plpgsql AS
        $$ BEGIN RAISE EXCEPTION 'boom: %', '${SECRET_IN_ERROR}'; END $$;
      CREATE TRIGGER test_fail_revoke BEFORE INSERT ON revoked_support_session
        FOR EACH ROW EXECUTE FUNCTION test_fail_revoke();`);
    try {
      const result = await app.call("POST", `/internal/v1/support-sessions/${SESSION}/end`, {
        body: { expiresAt: "2026-12-22T10:00:00Z" },
        requestId: "req-500",
      });
      expect(result.status).toBe(500);
      expect(result.body).toEqual({
        error: { code: "internal_error", message: "Internal error" },
      });
      expect(internalApiErrorSchema.parse(result.body)).toEqual(result.body);
      expect(result.text).not.toContain("boom");
      expect(result.text).not.toContain(SECRET_IN_ERROR);
      expect(await newRows()).toMatchObject([
        {
          action: "internal.support_session.end",
          decision: "allow",
          reason: "internal_error",
          request_id: "req-500",
        },
      ]);
      const logged = app.logs.filter((line) => line.includes("req-500"));
      expect(logged.some((line) => line.includes("boom"))).toBe(true);
    } finally {
      await app.client.query(`
        DROP TRIGGER test_fail_revoke ON revoked_support_session;
        DROP FUNCTION test_fail_revoke();`);
    }
  });
});

describe("secrets", () => {
  it("never shows the key or its hash in a response, a log line or an audit row", async () => {
    await app.call("GET", "/internal/v1/status", { key: null });
    await app.call("GET", "/internal/v1/status", { key: `${TEST_SERVICE_KEY}x` });
    await app.call("GET", "/internal/v1/status");
    await app.call("PUT", "/internal/v1/limits", { body: { wrong: true } });
    await app.call("POST", "/internal/v1/go-live");
    const responses = await Promise.all([
      app.call("GET", "/internal/v1/status", { authorization: `Bearer ${TEST_SERVICE_KEY}` }),
      app.call("GET", "/internal/v1/nothing-here"),
    ]);

    const { rows } = await app.client.query(`SELECT * FROM audit_event`);
    const everything = [
      ...app.logs,
      ...responses.map((response) => response.text),
      JSON.stringify(rows),
    ].join("\n");
    expect(everything).not.toContain(TEST_SERVICE_KEY);
    expect(everything).not.toContain(TEST_SERVICE_KEY_HASH);
  });
});

describe("unreadable bodies", () => {
  it("a body that is too large: 422", async () => {
    const result = await app.call("PUT", "/internal/v1/limits", {
      rawBody: JSON.stringify({ ...LIMITS, padding: "x".repeat(200_000) }),
    });
    expect(result.status).toBe(422);
    expectErrorBody(result.body, "invalid_input");
  });
});
