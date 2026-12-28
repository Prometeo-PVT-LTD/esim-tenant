import { tenantStatusResponseSchema } from "@esim-tenant/contracts";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { TEST_VALUES } from "../support/settings.js";
import { bootstrapBody } from "../support/internal-fixtures.js";
import { auditRows, type InternalApp, startInternalApp } from "../support/internal-app.js";

let app: InternalApp;

beforeAll(async () => {
  app = await startInternalApp();
});

afterAll(async () => {
  vi.unstubAllEnvs();
  await app?.close();
});

async function status() {
  const result = await app.call("GET", "/internal/v1/status", { requestId: "req-status" });
  expect(result.status).toBe(200);
  return tenantStatusResponseSchema.parse(result.body);
}

// The tests run in order: before bootstrap, then after.
describe("GET /internal/v1/status", () => {
  it("works before bootstrap: the configured tenant id, empty dates and zero counts", async () => {
    const body = await status();
    expect(body).toEqual({
      tenantId: TEST_VALUES.TENANT_ID,
      appVersion: "dev",
      schemaVersion: expect.stringMatching(/^\d{14}_internal_api$/),
      bootstrappedAt: null,
      liveAt: null,
      suspendedAt: null,
      initialSync: { status: "not_requested", requestedAt: null, finishedAt: null, error: null },
      counts: { orgs: 0, users: 0, esims: 0 },
      firstWebhookAt: null,
      firstCdrAt: null,
    });
  });

  it("writes one allow row per call, with the request id", async () => {
    const before = (await auditRows(app.client)).length;
    await status();
    const rows = (await auditRows(app.client)).slice(before);
    expect(rows).toEqual([
      expect.objectContaining({
        action: "internal.status.read",
        resource_type: "tenant",
        resource_id: TEST_VALUES.TENANT_ID,
        decision: "allow",
        reason: null,
        request_id: "req-status",
        org_id: null,
      }),
    ]);
  });

  it("reports the image version from APP_VERSION", async () => {
    vi.stubEnv("APP_VERSION", "a1b2c3d");
    expect((await status()).appVersion).toBe("a1b2c3d");
    vi.unstubAllEnvs();
  });

  it("shows bootstrap and the counts after bootstrap", async () => {
    const result = await app.call("POST", "/internal/v1/bootstrap", { body: bootstrapBody() });
    expect(result.status).toBe(200);
    const body = await status();
    expect(body.bootstrappedAt).not.toBeNull();
    expect(Date.parse(body.bootstrappedAt as string)).toBeLessThanOrEqual(Date.now());
    expect(body.counts).toEqual({ orgs: 1, users: 0, esims: 0 });
    expect(body.initialSync.status).toBe("not_requested");
    expect(body.liveAt).toBeNull();
  });

  it("shows the earliest webhook and CDR file times", async () => {
    await app.client.query(`
      INSERT INTO webhook_event (type, raw_payload, received_at) VALUES
        ('es2', '{}', '2026-12-20T08:00:00Z'), ('es2', '{}', '2026-12-19T07:30:00Z');
      INSERT INTO cdr_file (file_name, file_time_utc, file_suffix, checksum, downloaded_at) VALUES
        ('b.csv', now(), '002', 'checksum-b', '2026-12-21T09:15:00Z'),
        ('a.csv', now(), '001', 'checksum-a', '2026-12-21T09:00:00Z');
    `);
    const body = await status();
    expect(body.firstWebhookAt).toBe("2026-12-19T07:30:00.000Z");
    expect(body.firstCdrAt).toBe("2026-12-21T09:00:00.000Z");
  });
});
