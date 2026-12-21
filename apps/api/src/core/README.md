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
  process with one clear message if anything is wrong.
