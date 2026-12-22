# Internal API (`/internal/v1`)

The calls the platform makes to one tenant's API. The exact shapes are the zod schemas in
`src/internal-api.ts`; this page explains them in plain language. Both files are identical in
`esim-tenant` and `esim-platform`.

## Rules for every call

- **Address:** every path below starts with `/internal/v1`. These routes are never exposed to the
  browser.
- **Service key:** every call sends `Authorization: ServiceKey <key>`.
  - The key is 32 random bytes, encoded as base64url (43 characters).
  - The tenant never stores the key. The file named by `SERVICE_KEY_HASH_FILE` holds the
    SHA-256 of the key as lowercase hex, and the tenant compares hashes in constant time.
  - A missing or wrong key gets 401.
- **Request id:** the platform sends `X-Request-Id`, and the tenant writes it into its audit log.
- **Dates:** ISO 8601 strings in UTC, ending in `Z`, e.g. `"2026-12-22T10:00:00Z"`. A date that
  can be empty is `null`; the field is never left out.
- **Money:** a decimal string, never a JSON number: 1 to 12 digits, then optionally a point and
  1 to 6 decimals (e.g. `"2"`, `"2.5"`, `"2.000000"`). No sign, no exponent; zero is allowed.
  The tenant always answers with exactly 6 decimals.
- **IDs:** UUID strings.
- **Unknown fields are ignored** in both directions: the tenant ignores request fields it doesn't
  know, and the platform ignores response fields it doesn't know. This lets the current and the
  previous tenant version work side by side.
- **Changes:** a shape change goes to the tenant repo first, and the old shape is kept until every
  tenant has upgraded. A breaking change becomes `/internal/v2`. The contract test fails if a
  shape changes without updating `test/internal-api.schema.snap`.

## Errors

Every response that isn't 2xx has this body:

```json
{ "error": { "code": "conflict", "message": "Already bootstrapped for another tenant" } }
```

| Status | `code` | `details` |
|---|---|---|
| 401 | `unauthorized` | optional JSON object |
| 404 | `not_found` | optional JSON object |
| 409 | `conflict` | optional JSON object |
| 422 | `invalid_input` | required: `{ "issues": [{ "path": "firstAdmin.email", "message": "Invalid email" }] }` |
| 500 | `internal_error` | none |

- `path` names the wrong field, with dots for nested fields.
- `details` never contains secrets or the values that were sent.
- A 500 always has the same body: `{ "error": { "code": "internal_error", "message": "Internal error" } }`.
  It never contains the error's text, a stack trace or SQL; the details are only in the tenant's
  log, under the request id.
- Callers treat any 5xx as "retry later", whatever the body. A 502 or 503 from a proxy may have
  a different body, or none.

## The limits object

Used by `PUT /limits` and inside `POST /bootstrap`. A copy of the platform's `tenant_limit` row.

| Field | Type |
|---|---|
| `maxSubResellers`, `maxEsims`, `maxUsers`, `maxPackageTemplates` | whole number of 0 or more, or `null` for unlimited |
| `customBranding`, `customDomain`, `apiAccess` | true or false |
| `platformUpdatedAt` | date: `tenant_limit.updated_at` on the platform |

`max_storage_gb` is not sent.

## GET /status

What the admin app shows about the tenant.

- **Request:** no body.
- **Response 200:**

  | Field | Meaning |
  |---|---|
  | `tenantId` | the tenant's ID, from the container's `TENANT_ID` value; never null, also before bootstrap |
  | `appVersion` | version of the running tenant image |
  | `schemaVersion` | name of the newest migration applied to the tenant database |
  | `bootstrappedAt`, `liveAt`, `suspendedAt` | date or null |
  | `initialSync` | `{ status, requestedAt, finishedAt, error }`; status is `not_requested`, `waiting`, `running`, `done` or `failed` |
  | `counts` | `{ orgs, users, esims }` |
  | `firstWebhookAt`, `firstCdrAt` | date or null: when the first Yesim webhook and the first CDR file arrived |

- **Errors:** 401.
- **Safe to repeat:** yes; it changes nothing.

## PUT /limits

Sets the tenant's limits and features, and suspends or resumes the tenant.

- **Request:** the limits object, plus `suspended` (true or false), all at the top level.
- **Response 200:** the values now stored (the limits object, with the stored `platformUpdatedAt`),
  plus `suspendedAt` (date or null) and `limitsSyncedAt` (date).
- **Suspended:** `suspended: true` sets `suspendedAt` (no sign-in, no new sales; containers and jobs
  keep running). `suspended: false` clears it.
- **Out-of-date calls:** if `platformUpdatedAt` is older than the stored one, nothing changes and
  the response shows the stored values.
- **Errors:** 401; 409 if the tenant is not bootstrapped yet; 422 for an invalid body.
- **Safe to repeat:** yes.

## POST /bootstrap

Sets up a new tenant's data: settings and limits, the reseller org, its ledger accounts and the
system accounts, the default brand, and the first admin's email. It starts no jobs.

- **Request:**

  | Field | Type |
  |---|---|
  | `tenantId` | UUID; must equal the container's `TENANT_ID` value |
  | `tenantName`, `planCode` | text, not empty |
  | `limits` | the limits object (no `suspended`) |
  | `defaultSafetyBufferEur` | money |
  | `firstAdmin` | `{ email }` |
  | `brand` | `{ displayName }` |

- **Response 200:**

  | Field | Meaning |
  |---|---|
  | `result` | `created` the first time, `already_done` on a repeat; the platform treats both the same |
  | `resellerOrgId` | the reseller org's ID |
  | `ledgerAccounts` | IDs of `orgWallet`, `salesIncome`, `yesimCost`, `yesimBalance`, `overrunLoss`, `rounding`, `unattributed` |
  | `firstAdminInvite` | `pending` until the invite is sent, then `invited` |

- **Errors:** 401; 409 if `tenantId` is not this tenant's ID; 422 for an invalid body.
- **Safe to repeat:** yes; a repeat returns `already_done` with the same IDs.

## POST /initial-sync

Starts the first tariff and account sync, run as jobs by the tenant's worker. The platform follows
progress through `GET /status`.

- **Request:** an empty object.
- **Response 202:** `{ initialSync }`, the same object as in `GET /status`. `status` is `waiting`
  until the job queue and Yesim gateway exist.
- **Errors:** 401; 409 if the tenant is not bootstrapped yet.
- **Safe to repeat:** yes; a repeat also returns 202 with the current progress.

## POST /go-live

Lets the tenant's scheduler start its recurring jobs. Before this, only the initial sync can run.

- **Request:** an empty object.
- **Response 200:** `{ liveAt }`.
- **Errors:** 401; 409 if the tenant is not bootstrapped yet.
- **Safe to repeat:** yes; a repeat returns the first `liveAt`.

## POST /support-sessions/{id}/end

Ends a break-glass support session early. The tenant adds it to its revoked list, which it checks
on every request that uses a support token.

- **Path:** `id` is the platform's `break_glass_session` ID (UUID).
- **Request:** `{ expiresAt }`: the session's original end.
- **Response 200:** `{ endedAt }`.
- **Errors:** 401; 422 for an invalid `id` or body.
- **Safe to repeat:** yes; a repeat returns the first `endedAt`.
