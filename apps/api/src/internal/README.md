# Internal

The `/internal/v1` endpoints the platform calls. They accept only this tenant's service key,
sent as `Authorization: ServiceKey <key>`, and are never exposed to the browser. The shapes
are in `packages/contracts` (`internal-api.ts`, described in `internal-api.md`).

## Endpoints

| Route | What it does |
|---|---|
| `GET /status` | The tenant's state: versions, bootstrap, go-live and suspension times, initial sync, counts, first webhook and CDR. Works before bootstrap |
| `POST /bootstrap` | Creates the settings, the reseller org, its ledger accounts and the default brand in one transaction. A repeat returns the same ids with `already_done`. 409 if `tenantId` is not this tenant's `TENANT_ID` |
| `PUT /limits` | Stores the plan limits and suspends or resumes. An update older than the stored `platformUpdatedAt` changes nothing and returns the stored values |
| `POST /initial-sync` | 202. Records the request; the status becomes `waiting`. The sync jobs come later |
| `POST /go-live` | Sets `liveAt` once; repeats return the first one. The recurring jobs come later |
| `POST /support-sessions/{id}/end` | Adds the session to `revoked_support_session`; repeats return the first `endedAt` |

`limits`, `initial-sync` and `go-live` answer 409 until the tenant is bootstrapped. Every
route is safe to repeat.

## How a call is handled

1. **`ServiceKeyMiddleware`** runs first, for every path under `/internal/`, known or not.
   It takes or makes the request id (`request-state.ts`) and checks the key
   (`service-key.ts`): the key's SHA-256 is compared with `SERVICE_KEY_HASH_FILE` in
   constant time. No key or a wrong key gives 401 and a `deny` audit row. The key itself is
   never stored, logged or put in an error.
2. **The controller** (`internal.controller.ts`) checks the path and body against the
   contract's zod schemas (`ZodBodyPipe`). Unknown fields are dropped.
3. **`InternalService`** does the work in a transaction, through `InternalRepository`, and
   writes the `allow` audit row in that same transaction.
4. **`InternalErrorFilter`** turns every error into the standard body
   `{ "error": { "code", "message", "details"? } }`:
   - a bad body or path: 422 `invalid_input`, with `details.issues` (field paths, never the
     values sent)
   - the wrong state: 409 `conflict`
   - a valid key on an unknown path: 404 `not_found`, with no audit row
   - anything else: 500 with the fixed body `internal_error`. The details go only to the
     app log, with the request id

## The audit rows

Every call with a valid key writes one `audit_event` row (`internal-audit.ts`):

- `action`: `internal.status.read`, `internal.bootstrap`, `internal.limits.update`,
  `internal.initial_sync.request`, `internal.go_live`, `internal.support_session.end`, or
  `internal.unknown_route` for a wrong key on an unknown path
- `decision`: `deny` only for key problems (`reason`: `missing_key`, `wrong_scheme` or
  `wrong_key`). Everything else is `allow`, and `reason` is the error code when the call was
  refused (`conflict`, `invalid_input`, `internal_error`) or `older_update_ignored`
- `request_id`: the `X-Request-Id` sent, if it is 1 to 200 visible ASCII characters;
  otherwise a new one, which is also sent back
- `org_id` is empty: these calls come from the platform, not from a user of an org

## Swagger

Each route's Swagger entry is built from the contract schemas (`internal-openapi.ts`), so
the page always shows what the code checks. `test/swagger-internal.test.ts` fails if a
route, body or response stops matching the contract.

## Tests

- Unit: `test/service-key.test.ts`, `test/internal-routes.test.ts`,
  `test/swagger-internal.test.ts`
- Integration, on a throwaway database: `internal-guard` (key, request id, errors),
  `internal-status`, `internal-bootstrap` and `internal-lifecycle` (limits, initial sync,
  go-live, support sessions), all under `test/integration/`
