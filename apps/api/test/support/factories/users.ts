import type { Org, User, UserStatus } from "../../../src/generated/prisma/client.js";
import type { TestTenant } from "../test-tenant.js";
import { unique } from "./unique.js";

/**
 * Stored as password_hash for test users. Not a real hash: no password matches it. The
 * login tests (P1-A03) replace it with a real hash.
 */
export const TEST_PASSWORD_HASH = "test-only-not-a-real-hash";

export interface UserOptions {
  readonly org: Pick<Org, "id">;
  /** Default active. */
  readonly status?: UserStatus;
  /** Default false. */
  readonly isOrgAdmin?: boolean;
  readonly username?: string;
  readonly email?: string;
  /**
   * Default TEST_PASSWORD_HASH, or null for an invited user (no password set yet, as in
   * the real app).
   */
  readonly passwordHash?: string | null;
  /** Default null (system). */
  readonly createdById?: string | null;
}

/** One user in the given org. Username and email are unique per call. */
export async function createUser(t: TestTenant, options: UserOptions): Promise<User> {
  const status = options.status ?? "active";
  const name = `user-${unique()}`;
  return t.prisma.user.create({
    data: {
      orgId: options.org.id,
      username: options.username ?? name,
      email: options.email ?? `${name}@example.com`,
      passwordHash:
        options.passwordHash !== undefined
          ? options.passwordHash
          : status === "invited"
            ? null
            : TEST_PASSWORD_HASH,
      isOrgAdmin: options.isOrgAdmin ?? false,
      status,
      createdById: options.createdById ?? null,
    },
  });
}
