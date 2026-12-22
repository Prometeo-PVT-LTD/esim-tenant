# Core

Shared building blocks every module uses:

- config and secrets
- database: the row-level security session and the org filter
- auth and policy (permission checks)
- audit, crypto
- queue (pg-boss in the tenant database)
- common helpers

Built so far:

- `config/`: reads and checks the plain settings (TENANT_ID, APP_URL, SFTP_HOST,
  SFTP_USER) at startup. Any module can inject the read-only result with the
  `TENANT_CONFIG` token. On a local machine, `local-env.ts` also loads the repo-root `.env`.
- `secrets/`: the `SecretStore` interface (`get(name)`) and `FileSecretStore`, which reads
  each secret from the file named by its `*_FILE` variable (Podman secrets under
  `/run/secrets`). Any module can inject it with the `SECRET_STORE` token. Values are never
  logged, printed or put in error messages.
- `startup.ts`: loads the settings and secrets once, before Nest starts, and stops the
  process with one clear message if anything is wrong (also when `SERVICE_KEY_HASH_FILE`
  does not hold 64 lowercase hex characters).
- `database/`: the Prisma client (`PrismaService`), the migrate command and the startup
  schema check (`SchemaVersionService`).
- `audit/`: `AuditWriter` appends rows to the hash-chained `audit_event` table. Call
  `append(tx, event)` inside the transaction that makes the change, so both are saved or
  neither is; `appendAlone(event)` for actions that change nothing else. Rows are written
  one at a time (a transaction-level advisory lock), and each row's `hash` is the SHA-256
  of the previous row's hash plus the row (`computeAuditHash` in `audit-hash.ts`, which the
  daily chain check will reuse). An event has no field for request bodies, keys or other
  secrets.
