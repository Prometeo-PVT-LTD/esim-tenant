import type {
  LedgerAccount,
  LedgerEntry,
  LedgerTransaction,
} from "../../../src/generated/prisma/client.js";
import type { TestTenant } from "../test-tenant.js";

export interface LedgerEntryInput {
  readonly account: Pick<LedgerAccount, "id" | "orgId">;
  /** EUR, + credit / - debit, e.g. "2.5" or -1. Never 0. */
  readonly amount: string | number;
}

export interface LedgerTransactionOptions {
  /** Must add up to 0; the database refuses anything else when the transaction commits. */
  readonly entries: readonly LedgerEntryInput[];
  /**
   * Default adjustment. Only the types that need no linked row: top_up, usage_charge and
   * reversal need a top_up, usage_event or reversed transaction, which factories don't
   * make yet.
   */
  readonly type?: "adjustment" | "overrun";
  readonly createdById?: string | null;
}

export interface PostedLedgerTransaction {
  readonly transaction: LedgerTransaction;
  readonly entries: LedgerEntry[];
}

/**
 * One ledger transaction with its entries, committed for real. Each entry's org_id is
 * copied from its account. The factory does not check the total itself: an unbalanced set
 * is rejected by the database at commit and nothing is kept.
 */
export async function postLedgerTransaction(
  t: TestTenant,
  options: LedgerTransactionOptions,
): Promise<PostedLedgerTransaction> {
  return t.prisma.$transaction(async (tx) => {
    const transaction = await tx.ledgerTransaction.create({
      data: { type: options.type ?? "adjustment", createdById: options.createdById ?? null },
    });
    const entries: LedgerEntry[] = [];
    for (const entry of options.entries) {
      entries.push(
        await tx.ledgerEntry.create({
          data: {
            ledgerTransactionId: transaction.id,
            ledgerAccountId: entry.account.id,
            orgId: entry.account.orgId,
            amount: String(entry.amount),
          },
        }),
      );
    }
    return { transaction, entries };
  });
}

/** The account's balance: the sum of its entries, as text with 6 decimals, e.g. "2.500000". */
export async function balanceOf(
  t: TestTenant,
  account: Pick<LedgerAccount, "id">,
): Promise<string> {
  const { rows } = await t.client.query<{ balance: string }>(
    `SELECT coalesce(sum(amount), 0)::numeric(18,6)::text AS balance
     FROM ledger_entry WHERE ledger_account_id = $1`,
    [account.id],
  );
  return rows[0]?.balance ?? "0.000000";
}
