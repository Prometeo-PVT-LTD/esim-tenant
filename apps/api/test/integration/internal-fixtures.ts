import type { TenantBootstrapRequest } from "@esim-tenant/contracts";
import { TEST_VALUES } from "../test-settings.js";

/** A valid bootstrap body for the test tenant. Made-up values only. */
export function bootstrapBody(
  overrides: Partial<TenantBootstrapRequest> = {},
): TenantBootstrapRequest {
  return {
    tenantId: TEST_VALUES.TENANT_ID,
    tenantName: "Test Tenant",
    planCode: "INTERNAL",
    limits: {
      maxSubResellers: 10,
      maxEsims: null,
      maxUsers: 50,
      maxPackageTemplates: null,
      customBranding: true,
      customDomain: false,
      apiAccess: false,
      platformUpdatedAt: "2026-12-22T10:00:00Z",
    },
    defaultSafetyBufferEur: "2.000000",
    firstAdmin: { email: "first.admin@example.com" },
    brand: { displayName: "Test Brand" },
    ...overrides,
  };
}
