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

## Run it without containers

You need Node 22.23.5 and pnpm 12.26.0.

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
cp .env.example .env       # then set TENANT_DB_PASSWORD in .env
podman compose --env-file .env -f infra/compose.yaml up --build -d
```

This starts three containers: `postgres`, `api` and `worker`. The API and the worker use the
same image; only the start command differs. They are not connected to the database yet.

Stop `pnpm dev` first, because both use port 5100.

Check that it works:

```bash
podman ps                                  # postgres (healthy), api and worker running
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

## Rules

- Never commit secrets. `.env` files are ignored by git; only `.env.example` is committed.
- The database stores only the names of secrets, never their values.
- API documentation is in Swagger. Document every new endpoint there.
- `packages/contracts` is shared with the platform: change it in both repos together.
