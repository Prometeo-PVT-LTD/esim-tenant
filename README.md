# esim-tenant

The tenant application for the eSIM system. Each customer (tenant) runs its own copy, in its
own server space, connected only to its own database. It sells eSIM data through the
hierarchy reseller → sub_reseller → agent.

Platform code (tenant lists, plans, invoices, platform staff, provisioning) lives in the
separate `esim-platform` repo and is never copied here. The two repos share no code.

## What is in this repo

| Folder | What it is |
|---|---|
| `apps/api` | The backend (NestJS): an HTTP API, a worker for background jobs, the migrate command and the database schema (`apps/api/prisma`) |
| `packages/contracts` | Shared types: the calls the platform makes to this app, and the environment variable names the platform sets. Kept identical to the copy in `esim-platform` |
| `packages/ui` | Shared components and design tokens (empty until the web app is added) |
| `packages/config` | Shared TypeScript, ESLint and Prettier settings |
| `infra` | The compose file and Containerfile (Podman only) |

Still to come: `apps/web` (the Next.js frontend).

## Ports

| Service | Address |
|---|---|
| web | http://localhost:3200 (reserved: the web app is added later) |
| api | http://localhost:5100 |
| API documentation (Swagger) | http://localhost:5100/docs |
| Postgres | localhost:5434 |

## Secrets

The app reads each secret from a file, never from the code or the database. Locally the
files live in `.secrets/` in the repo root. Git and the image build both ignore that folder.

Create the folder and one file per secret. Each file holds only the value. The database
password lives only in the two `database_url` files, never in `.env`:

| File | What to put in it |
|---|---|
| `database_url` | `postgresql://<TENANT_DB_USER>:<TENANT_DB_PASSWORD>@postgres:5432/<TENANT_DB_NAME>`. Host `postgres`, port `5432`: the address inside the containers |
| `database_url.local` | The same, with host `127.0.0.1` and port `5434`: the address from your own machine. Used by `pnpm dev` and the Prisma tools |
| `yesim_token` | The Yesim API token of the **test account** only. Never use a live token in development |
| `sftp_password` | The Yesim SFTP password (for CDR files) |
| `jwt_signing_key` | A long random value, for example from `openssl rand -hex 32` |
| `platform_public_key` | The platform's public key. Any placeholder text until break-glass is built |
| `service_key_hash` | The SHA-256 of this tenant's service key, as 64 lowercase hex characters. See "Internal API locally" below |

For example:

```bash
mkdir -p .secrets
openssl rand -hex 32 > .secrets/jwt_signing_key
printf '%s' 'placeholder' > .secrets/platform_public_key
```

A trailing newline in a file is ignored. Locally SFTP uses a password; when a tenant's
Yesim access uses a key instead, the key goes in `SFTP_KEY_FILE` and the password is left out.

If anything is missing, the API and the worker stop at startup with a list of the variable
names to fix. Secret values are never printed.

## Run it without containers

You need Node 22.23.5 and pnpm 12.26.0, a filled-in `.env` (copy `.env.example`) and the
files in `.secrets/` (see "Secrets" above). On your own machine the app reads the repo-root
`.env` by itself.

The database must be running and migrated first. Start only the database container
(see "Run it with Podman" below), then apply the migrations:

```bash
pnpm install
podman compose --env-file .env -f infra/compose.yaml up -d postgres
pnpm db:migrate            # applies any new migrations to the local database
pnpm dev
```

This starts the API with Swagger turned on. To start the worker too:

```bash
pnpm --filter @esim-tenant/api dev:worker
```

Check that it works:

```bash
curl http://localhost:5100/health        # {"status":"ok"}
```

## Run it with Podman

First time only: install Podman from https://podman.io, then set it up.

```bash
pip3 install --user podman-compose
podman machine init        # macOS and Windows only
podman machine start       # macOS and Windows only
```

`podman compose` hands the work to another program. Make sure it uses `podman-compose`:

```bash
export PODMAN_COMPOSE_PROVIDER=podman-compose
```

If it says `podman-compose` is not found, add the folder pip installed it into to your `PATH`.
On macOS with the built-in Python that is `$HOME/Library/Python/3.9/bin`.

Then, from the root of the repo:

```bash
cp .env.example .env       # then fill in your local values
# create the files in .secrets/ (see "Secrets" above)
podman compose --env-file .env -f infra/compose.yaml build
podman compose --env-file .env -f infra/compose.yaml up -d postgres
podman ps                  # wait until postgres shows "(healthy)"
podman compose --env-file .env -f infra/compose.yaml run --rm api node dist/migrate.js
podman compose --env-file .env -f infra/compose.yaml up -d
```

**Always use `up -d`.** The API and the worker wait for the database to be healthy only
with `up -d`: `podman-compose` 1.6 ignores that wait when `up` runs attached (without
`-d`), so they can start before the database is ready and stop with "Can't reach database
server". To follow the logs, use `podman logs -f esim-tenant_api_1`.

This starts three containers: `postgres`, `api` and `worker`. The API and the worker use the
same image; only the start command differs. Each secret file is mounted into them under
`/run/secrets/`.

**The migrate step** (`run --rm api node dist/migrate.js`) applies any new database
migrations in a one-off container and ends with `Schema version: …`. With nothing new it
says "No pending migrations to apply", so it is safe to run every time. Run it at least:

- the first time
- after pulling changes that add a migration
- after deleting the database (`down -v`)

If you skip it, the API and the worker stop at startup with a list of the missing
migrations. It is a separate step because `podman-compose` 1.6 cannot reliably wait for one
container to finish successfully before starting the others (it does not check the exit
code, and it runs the container again when a dependent one starts). `run` does not wait for
the database to be healthy either, so start `postgres` and wait for "(healthy)" first.

If a file in `.secrets/` is missing, Podman stops with an error such as
`statfs .../.secrets/service_key_hash: no such file or directory`. If the command then seems
stuck, press Ctrl+C, create the file and run it again.

Stop `pnpm dev` first, because both use port 5100.

Check that it works:

```bash
podman ps                                  # postgres (healthy), api and worker running
podman logs esim-tenant_api_1              # startup log with "Schema version: …", no secret values
curl http://localhost:5100/health          # {"status":"ok"}
podman logs esim-tenant_worker_1           # "Worker started. No jobs are registered yet."
```

Stop it (the `--env-file .env` part is needed here too):

```bash
podman compose --env-file .env -f infra/compose.yaml down
```

The database is kept between runs. To delete it as well, add `-v` to the `down` command.

If the image build stops with "exit code 137", the Podman machine ran out of memory.
Give it 4 GB:

```bash
podman machine stop
podman machine set --memory 4096
podman machine start
```

## Internal API locally

The platform calls this app under `/internal/v1` with a service key. Locally you play the
platform yourself. The app stores only the key's hash, never the key.

**Make a key, once.** The key is 32 random bytes in base64url (43 characters, letters,
digits, `-` and `_` only). These commands keep the key in `.secrets/service_key.local`, for
your own curl calls (the app never reads that file), and write its hash for the app:

```bash
openssl rand -base64 32 | tr '+/' '-_' | tr -d '=\n' > .secrets/service_key.local
printf '%s' "$(cat .secrets/service_key.local)" | openssl dgst -sha256 -r | cut -d' ' -f1 > .secrets/service_key_hash
```

Then restart the API. It stops at startup if `service_key_hash` is not 64 lowercase hex
characters. Never paste the key into chat, tickets or code.

**Call it.** In the same terminal:

```bash
KEY=$(cat .secrets/service_key.local)
B=http://localhost:5100/internal/v1
curl -s -H "Authorization: ServiceKey $KEY" $B/status
```

Bootstrap first (use your own `TENANT_ID` from `.env`), then the other calls:

```bash
curl -s -X POST -H "Authorization: ServiceKey $KEY" -H 'Content-Type: application/json' $B/bootstrap -d '{"tenantId":"YOUR_TENANT_ID","tenantName":"Local Tenant","planCode":"INTERNAL","limits":{"maxSubResellers":10,"maxEsims":null,"maxUsers":50,"maxPackageTemplates":null,"customBranding":true,"customDomain":false,"apiAccess":false,"platformUpdatedAt":"2026-12-22T10:00:00Z"},"defaultSafetyBufferEur":"2.000000","firstAdmin":{"email":"first.admin@example.com"},"brand":{"displayName":"Local Brand"}}'
curl -s -X PUT -H "Authorization: ServiceKey $KEY" -H 'Content-Type: application/json' $B/limits -d '{"maxSubResellers":10,"maxEsims":null,"maxUsers":50,"maxPackageTemplates":null,"customBranding":true,"customDomain":false,"apiAccess":false,"platformUpdatedAt":"2026-12-22T11:00:00Z","suspended":false}'
curl -s -X POST -H "Authorization: ServiceKey $KEY" $B/initial-sync
curl -s -X POST -H "Authorization: ServiceKey $KEY" $B/go-live
curl -s -X POST -H "Authorization: ServiceKey $KEY" -H 'Content-Type: application/json' $B/support-sessions/019b4a3e-7c2a-7d1e-9f00-00000000c001/end -d '{"expiresAt":"2026-12-23T10:15:00Z"}'
```

To suspend, send `limits` again with `"suspended":true` and a later `platformUpdatedAt`; an
older one is ignored. Add `-H 'X-Request-Id: my-test-1'` to any call to find it in
`audit_event`.

**In Swagger** (http://localhost:5100/docs): press **Authorize**, enter `ServiceKey `
followed by the key under `ServiceKey`, and use the routes under **internal**. Swagger runs
only when `SWAGGER_ENABLED=true`: `pnpm dev` and the local containers set it.

Every call with a valid key, and every wrong key, adds a row to `audit_event`. The
endpoints, errors and audit rows are described in `apps/api/src/internal/README.md`.

## Database

The tenant database schema lives in `apps/api/prisma/`:

| Path | What it is |
|---|---|
| `schema.prisma` | The 49 tenant tables (ER model, part 2) |
| `migrations/` | The SQL that builds the database, applied in order. Parts Prisma cannot express (checks, triggers, protected tables) are written by hand and marked "Hand-written" |
| `rls/` | Row-level security: which tables get policies and the rules they follow. The policies themselves come later |

### Where the database URL comes from

Locally there is no plain `DATABASE_URL`. Every tool reads the URL from the file named by
`DATABASE_URL_FILE` in the root `.env`, which is `.secrets/database_url.local`
(`127.0.0.1:5434`, see "Secrets" above). Only CI sets a plain `DATABASE_URL`, for its own
throwaway database.

### Commands

Start Postgres first:

```bash
podman compose --env-file .env -f infra/compose.yaml up -d postgres
```

Then, from the repo root:

| Command | What it does |
|---|---|
| `pnpm db:migrate` | Applies any new migrations to the local database |
| `pnpm db:reset` | Wipes the local database and rebuilds it from all migrations (asks you to confirm) |
| `pnpm test:integration` | Runs the database tests, each file on its own throwaway database |
| `pnpm migrate:check` | Applies all migrations, then fails if they and `schema.prisma` differ |

- `db:reset` only runs against `127.0.0.1` or `localhost` on port 5434, so it can never wipe a
  database on a server. It refuses to run when a plain `DATABASE_URL` is set, and it never
  prints the URL. Run it yourself, in your own terminal.
- `test:integration` needs a database user that may create databases (the compose user can).
  Each test file works on its own `esim_tenant_test_…` copy of a migrated template and drops
  it at the end, so your local data is never touched. How to write one, and the factories
  that build test data: [`apps/api/test/README.md`](apps/api/test/README.md).

### The migrate command

The image has a `migrate` command: `node dist/migrate.js`. The platform runs it when it
deploys or upgrades a tenant, and records the schema version it prints.

- It applies the pending migrations and ends with `Schema version: <newest migration>`.
- It needs only `DATABASE_URL_FILE`, never a plain URL, and never prints the URL or its password.
- It exits with `0` on success and `1` on any failure.

Locally, use `pnpm db:migrate`, or the migrate step in "Run it with Podman" above.

### The startup check

The API and the worker compare the database with the migrations they ship before they do any
work:

| Database | What happens |
|---|---|
| Up to date | They start and log `Schema version: …` |
| Missing a migration | They stop with a list of the missing migrations. Run the migrate command first |
| Migrated by a newer version | They start, with a warning that lists the migrations they do not know (the previous version must keep working during an upgrade) |
| Not reachable | They stop with "Cannot read the database schema version: …" (no URL or password) |

### Protected tables

Some tables refuse changes, even from SQL typed by hand. The database answers with an error
such as `ledger_entry is protected: UPDATE is not allowed`.

| Tables | What is allowed |
|---|---|
| `audit_event`, `ledger_transaction`, `ledger_entry`, `usage_event`, `top_up`, `yesim_account_request_event` | Insert only. Corrections are new rows (for the ledger: reversals) |
| `sale`, `esim_assignment`, `cdr_file`, `cdr_record` | Insert, and updates to a few named columns only; statuses move forward only |
| `yesim_zone`, `yesim_template` | Insert, and status changes only |
| `yesim_top_up` | Insert and update (to fix typos; the app audits every edit) |

None of them can be deleted or truncated. Rules that need other rows are also checked by the
database: an org's parent must be the right type, and the entries of one ledger transaction
must add up to 0 (checked at commit).

### Changing the schema

1. Edit `schema.prisma`.
2. Create the migration without applying it:
   `pnpm --filter @esim-tenant/api exec prisma migrate dev --create-only --name <short-name>`
3. Read the SQL it wrote, and add any hand-written parts (checks, triggers), marked "Hand-written".
   With no change in `schema.prisma` it creates an empty migration: use that for a SQL-only
   change (for example a new trigger), or delete the folder if you don't need it.
4. Apply it with `pnpm db:migrate`, then run `pnpm migrate:check` and `pnpm test:integration`.

Never edit a migration that has already been merged. Each tenant is upgraded separately, so
a change must work with both the old and the new code: add first, remove in a later release.

## Checks

```bash
pnpm build
pnpm lint
pnpm typecheck
pnpm test
pnpm format        # fixes the formatting
```

The database checks (`pnpm test:integration`, `pnpm migrate:check`) need Postgres running;
see "Database" above.

## CI and images

Every pull request into `dev` or `main` runs these checks (`.github/workflows/ci.yml`):

| Check | What it does |
|---|---|
| Lint, typecheck, unit tests | `pnpm lint`, `pnpm typecheck` and `pnpm test` |
| Integration tests | `pnpm test:integration` against a throwaway Postgres in Podman |
| Migration check (fresh database) | Applies every migration to an empty Postgres, then fails if they and `schema.prisma` differ |
| Secret scan (gitleaks) | Scans the whole git history for passwords, tokens and keys |
| Dependency audit | Fails on any high or critical advisory in the dependencies |
| Forbidden terms check | Fails if a tracked file contains a term from the `BANNED_TERMS` repository variable |

The image is `ghcr.io/<owner>/esim-tenant-api`. One image runs both processes: the API by
default, the worker with `node dist/main.worker.js`.

| When | Image tags |
|---|---|
| A pull request is merged into `dev` | the short commit hash (for example `:586dfd9`) and `:dev` |
| A version tag `vX.Y.Z` is pushed on `main` | `:vX.Y.Z`, plus a GitHub release |

This repo never deploys anything. To roll out a release, the platform (`esim-platform`) starts
each tenant from the versioned image, for example `esim-tenant-api:v0.2.0`, and runs its
migrations. See `BRANCHING.md` for how branches, pull requests and release tags work.

## Rules

- Never commit secrets. `.env` files are ignored by git; only `.env.example` is committed.
- The database stores only the names of secrets, never their values.
- Never edit a migration that has already been merged; add a new one.
- API documentation is in Swagger. Document every new endpoint there.
- `packages/contracts` is shared with the platform: change it in both repos together.
