# esim-tenant

The tenant application for the eSIM system. Each customer (tenant) runs its own copy, in its
own server space, connected only to its own database. It sells eSIM data through the
hierarchy reseller → sub_reseller → agent.

Platform code (tenant lists, plans, invoices, platform staff, provisioning) lives in the
separate `esim-platform` repo and is never copied here. The two repos share no code.

## What is in this repo

| Folder | What it is |
|---|---|
| `apps/api` | The backend (NestJS): an HTTP API and a worker for background jobs |
| `packages/contracts` | Shared types: the calls the platform makes to this app, and the environment variable names the platform sets. Kept identical to the copy in `esim-platform` |
| `packages/ui` | Shared components and design tokens (empty until the web app is added) |
| `packages/config` | Shared TypeScript, ESLint and Prettier settings |
| `infra` | The compose file and Containerfile (Podman only) |

Still to come: `apps/web` (the Next.js frontend) and the database schema.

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

Create the folder and one file per secret. Each file holds only the value:

| File | What to put in it |
|---|---|
| `database_url` | `postgresql://<TENANT_DB_USER>:<TENANT_DB_PASSWORD>@postgres:5432/<TENANT_DB_NAME>`. Note the host `postgres` and port `5432`: this is the address inside the containers, not the `DATABASE_URL` in `.env` |
| `yesim_token` | The Yesim API token of the **test account** only. Never use a live token in development |
| `sftp_password` | The Yesim SFTP password (for CDR files) |
| `jwt_signing_key` | A long random value, for example from `openssl rand -hex 32` |
| `platform_public_key` | The platform's public key. Any placeholder text until break-glass is built |
| `service_key_hash` | The hash of this tenant's service key. Any placeholder text until the `/internal` endpoints are built |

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

```bash
pnpm install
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
podman compose --env-file .env -f infra/compose.yaml up --build -d
```

This starts three containers: `postgres`, `api` and `worker`. The API and the worker use the
same image; only the start command differs. Each secret file is mounted into them under
`/run/secrets/`. They are not connected to the database yet.

If a file in `.secrets/` is missing, Podman stops with an error such as
`statfs .../.secrets/service_key_hash: no such file or directory`. If the command then seems
stuck, press Ctrl+C, create the file and run it again.

Stop `pnpm dev` first, because both use port 5100.

Check that it works:

```bash
podman ps                                  # postgres (healthy), api and worker running
podman logs esim-tenant_api_1              # startup log, no secret values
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

## Checks

```bash
pnpm build
pnpm lint
pnpm typecheck
pnpm test
pnpm format        # fixes the formatting
```

## CI and images

Every pull request into `dev` or `main` runs these checks (`.github/workflows/ci.yml`):

| Check | What it does |
|---|---|
| Lint, typecheck, unit tests | `pnpm lint`, `pnpm typecheck` and `pnpm test` |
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
- API documentation is in Swagger. Document every new endpoint there.
- `packages/contracts` is shared with the platform: change it in both repos together.
