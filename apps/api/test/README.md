# API tests

Two kinds of tests, each with its own command (run from `apps/api`):

| Kind | Where | Command | Needs |
|---|---|---|---|
| Unit | `test/*.test.ts` | `pnpm test` | Nothing |
| Integration | `test/integration/*.int.test.ts` | `pnpm test:integration` | Postgres |

Shared helpers live in `test/support/`. They are not tests themselves.

## Writing a new integration test

Name the file `test/integration/<topic>.int.test.ts`. Start a test tenant, build the data
you need with the factories, and close the tenant at the end:

```ts
import { afterAll, beforeAll, expect, it } from "vitest";
import { balanceOf, orgTree, postLedgerTransaction } from "../support/factories/index.js";
import { startTestTenant, type TestTenant } from "../support/test-tenant.js";

let t: TestTenant;

beforeAll(async () => {
  t = await startTestTenant();
});

afterAll(async () => {
  await t?.close();
});

it("moves money from the reseller to a sub-reseller", async () => {
  const { tenant, subResellers } = await orgTree(t, { subResellers: 1, agentsPerSubReseller: 2 });
  const sub = subResellers[0]!;

  await postLedgerTransaction(t, {
    entries: [
      { account: tenant.wallet, amount: "-20" },
      { account: sub.wallet, amount: "20" },
    ],
  });

  expect(await balanceOf(t, sub.wallet)).toBe("20.000000");
});
```

What `startTestTenant()` gives you:

| Field | What it is |
|---|---|
| `t.prisma` | The app's own Prisma client, on this test's database |
| `t.client` | A plain `pg` connection, for checking rows with SQL |
| `t.module` | The app's services, e.g. `t.module.get(InternalService)` |
| `t.db` | The database itself (`name`, `url`, `drop()`) |

Good to know:

- **One tenant per file.** Tests in one file share the tenant and its data, so build fresh
  rows in each test instead of counting on what an earlier test left. If a test needs a
  clean database or a different setup, start a second tenant inside it, and close it in a
  `finally`.
- **Testing HTTP:** for the `/internal/v1` endpoints, use `startInternalApp()` from
  `test/support/internal-app.ts`, which also starts the server and sends the test service
  key.
- **Made-up values only.** Never a real secret, token or customer detail. `test/support/settings.ts`
  has the test settings and service key.

## Factories

In `test/support/factories/`, imported from `../support/factories/index.js`. Each one takes
the test tenant `t` first, has sensible defaults that any option can change, and returns the
rows it created. Factories only build data the real app could build: they never turn off a
trigger or a constraint, so the database rules still apply to every row.

| Factory | What it builds |
|---|---|
| `bootstrapTenant(t, { maxSubResellers? })` | Sets the tenant up through the real bootstrap service, as `POST /internal/v1/bootstrap` does (audit row included). `maxSubResellers` defaults to `null`: no limit. Returns the reseller, its wallet and sales income, and the 5 system ledger accounts |
| `createSubReseller(t, options?)` | A sub-reseller with its `org_wallet` and `sales_income`. Needs `bootstrapTenant()` first. Refused when `tenant_settings.max_sub_resellers` is reached |
| `createAgent(t, { subReseller })` | An agent with its `org_wallet`. A 6th agent under one sub-reseller is refused (BR-302) |
| `orgTree(t, { subResellers?, agentsPerSubReseller? })` | The whole tree, 1 × 1 by default. Bootstraps first if needed. More than 5 agents per sub-reseller is refused before anything is created |
| `createUser(t, { org, status?, isOrgAdmin? })` | A user, `active` and not an admin by default. Its password hash is `TEST_PASSWORD_HASH`, which no password matches; an `invited` user has none yet |
| `createYesimAccount(t, { org?, status? })` | A `package_only` Yesim account: `active` with an org, `unassigned` without one. Yesim is never called |
| `createEsim(t, { account, org?, reason? })` | An eSIM in an active account, plus its current `esim_assignment`. The owner defaults to the account's org, the reason to `import` with no assigning user |
| `postLedgerTransaction(t, { entries, type? })` | An `adjustment` (or `overrun`) with its entries, committed. Entries must add up to 0: the database refuses anything else and keeps nothing |
| `balanceOf(t, account)` | The account's balance from its entries, as text with 6 decimals, e.g. `"7.500000"` |

The factories have their own tests in `test/integration/factories.int.test.ts`. When you add
a factory, add a test there too.

## How test databases are made and cleaned up

1. **Once per run** (`test/support/global-setup.ts`):
   - drops leftover test databases from earlier runs
   - creates one template database and applies every migration with the real migrate command
2. **For each test file:** `startTestTenant()` (or `createTestDatabase()`) makes a copy of the
   template, which takes well under a second, and drops it when the tenant is closed.
3. **At the end of the run:** the template is dropped.

Files run in parallel, at most 4 at a time; each one has its own database, so they never see
each other's data.

**Names.** Every test database is called `esim_tenant_test_<unix seconds>_<random>`. Nothing
else is ever created or dropped, so your own `esim_tenant` database is safe. A leftover (from
a run that crashed or was stopped) is dropped by a later run only when it is more than 2
hours old, or has an older name without a time in it. So two runs at the same moment never
drop each other's databases.

**The database user.** Tests connect as a user that may create databases: `DATABASE_URL` in
CI, or the file named by `DATABASE_URL_FILE` in the repo root `.env` on your computer. If
Postgres isn't running, the run stops at once and says how to start it.

## When to use an empty database instead

Most tests want every migration applied, so they use `startTestTenant()` or
`createTestDatabase()`. Tests of migrations themselves need a database that is empty or only
partly migrated. For those, use `createEmptyTestDatabase()` from `test/support/database.ts`,
then:

- `db.migrate()` runs the real migrate command and returns its exit code and output
- `db.applyOnly([...names])` applies only the named migrations, as an older version would have

`test/integration/migrate.int.test.ts` shows both.
