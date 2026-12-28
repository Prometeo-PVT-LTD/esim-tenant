import { randomBytes } from "node:crypto";
import type {
  Esim,
  EsimAssignment,
  EsimAssignmentReason,
  EsimStatus,
  Org,
  YesimAccount,
  YesimAccountStatus,
} from "../../../src/generated/prisma/client.js";
import type { TestTenant } from "../test-tenant.js";
import { digits, unique } from "./unique.js";

export interface YesimAccountOptions {
  /** The seller the account belongs to. Leave out for an unassigned account. */
  readonly org?: Pick<Org, "id"> | null;
  /** Default active with an org, unassigned without one. */
  readonly status?: YesimAccountStatus;
  readonly name?: string | null;
}

/**
 * One Yesim account (eSIM group), as the account sync would store it: a package_only
 * account with a code as its Yesim name. Made-up ids only; Yesim is never called.
 */
export async function createYesimAccount(
  t: TestTenant,
  options: YesimAccountOptions = {},
): Promise<YesimAccount> {
  const orgId = options.org?.id ?? null;
  const status = options.status ?? (orgId ? "active" : "unassigned");
  const now = new Date();
  return t.prisma.yesimAccount.create({
    data: {
      orgId,
      yesimAccountId: `test-account-${unique()}`,
      yesimName: `ACC-${randomBytes(2).toString("hex").toUpperCase()}`,
      name: options.name ?? null,
      accountType: "package_only",
      status,
      assignedAt: orgId ? now : null,
      archivedAt: status === "archived" ? now : null,
      lastSyncedAt: now,
    },
  });
}

export interface EsimOptions {
  /** The Yesim account the eSIM sits in. Must be active (ER model T15). */
  readonly account: Pick<YesimAccount, "id">;
  /** The owner. Default: the account's org. */
  readonly org?: Pick<Org, "id">;
  /** Default free. */
  readonly status?: EsimStatus;
  /**
   * Why the owner holds it. Default import with no assigning user: the eSIM came in with
   * the stock. "import" is still to confirm with Ameen; if it is dropped, only this
   * default changes (to sale, move or return).
   */
  readonly reason?: EsimAssignmentReason;
  readonly assignedById?: string | null;
  readonly iccid?: string;
  readonly imsi?: string;
}

export interface CreatedEsim {
  readonly esim: Esim;
  /** The current ownership row (valid_to null), written in the same transaction. */
  readonly assignment: EsimAssignment;
}

/** One eSIM with its matching current esim_assignment. Made-up numbers only. */
export async function createEsim(t: TestTenant, options: EsimOptions): Promise<CreatedEsim> {
  return t.prisma.$transaction(async (tx) => {
    const account = await tx.yesimAccount.findUniqueOrThrow({ where: { id: options.account.id } });
    if (account.status !== "active") {
      throw new Error(
        `createEsim: the Yesim account is ${account.status}; only active accounts hold eSIMs`,
      );
    }
    const orgId = options.org?.id ?? account.orgId;
    if (!orgId) throw new Error("createEsim: give an org");
    const id = unique();
    const esim = await tx.esim.create({
      data: {
        orgId,
        yesimAccountId: account.id,
        yesimSubscriberId: `test-subscriber-${id}`,
        iccid: options.iccid ?? `89${digits(17)}`,
        imsi: options.imsi ?? digits(15),
        yesimEsimId: `test-esim-${id}`,
        sponsor: "TEST",
        status: options.status ?? "free",
      },
    });
    const assignment = await tx.esimAssignment.create({
      data: {
        esimId: esim.id,
        orgId,
        validFrom: esim.createdAt,
        reason: options.reason ?? "import",
        assignedById: options.assignedById ?? null,
      },
    });
    return { esim, assignment };
  });
}
