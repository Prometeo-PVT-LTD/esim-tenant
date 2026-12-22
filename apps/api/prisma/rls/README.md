# Row-level security policies

The policy SQL for the tenant database lives in this folder. It is written in task P1-B04;
until then, row-level security is **not switched on** for any table.

## Tables that get policies

Every table marked [RLS] in the ER model has an `org_id` column (17 tables):

| Section | Tables |
|---|---|
| D. Settings, org hierarchy and branding | `brand_profile` |
| E. Users and access | `user`, `role_template`, `audit_event` |
| F. Networks, prices, zones and templates | `yesim_account`, `location_zone`, `package_template`, `discount`, `yesim_account_request` |
| G. eSIMs, sales and packages | `esim`, `esim_assignment`, `sale`, `esim_package` |
| H. Usage | `usage_event` |
| I. Wallets and ledger | `ledger_entry`, `top_up`, `credit_alert_rule` |

## Rules the policies must follow

- Each request sets the list of org IDs the user may see:
  - reseller users: all orgs
  - sub-reseller users: itself and its agents
  - agent users: itself
- A row is visible only if its `org_id` is in that list.
- A row with `org_id` = null (for example a `ledger_entry` on a system account, an
  unassigned `yesim_account`, or an `audit_event` for a system or platform action such as
  an `/internal/v1` call) is visible to reseller users only.
- Background jobs run as an explicit system principal, never with row-level security
  switched off.
- Tenant-wide reference tables (`network`, `yesim_zone`, `yesim_template`…) have no
  `org_id`; permissions protect them instead.

## Note for P1-B04: triggers that read other rows

These triggers from the init migration read rows other than the one being written. Once
policies are on, they must still see every row they need (for example by running as a
role that is not limited by the policies), or they will give wrong answers:

- `org_check_parent` reads the parent `org`
- `ledger_entry_check_org` reads the `ledger_account`
- `ledger_transaction_check_balance` sums every `ledger_entry` of the transaction

The audit writer (`src/core/audit`) has the same need: it reads the newest `audit_event`
row of the whole table to link the hash chain. If it could see only some orgs' rows, the
chain would fork.
