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

Still to come: `apps/web` (the Next.js frontend), the database schema, and the Podman
compose file and Containerfiles.

## Ports

| Service | Address |
|---|---|
| api | http://localhost:5100 |
| API documentation (Swagger) | http://localhost:5100/docs |

## Run it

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
