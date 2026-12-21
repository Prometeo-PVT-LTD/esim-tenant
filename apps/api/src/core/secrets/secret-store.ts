import type { TenantEnvSecretFileName } from "@esim-tenant/contracts";

/** A secret's name: its *_FILE variable from @esim-tenant/contracts without "_FILE". */
export type SecretName = TenantEnvSecretFileName extends `${infer Name}_FILE` ? Name : never;

/** Nest injection token for the SecretStore. */
export const SECRET_STORE = Symbol("SECRET_STORE");

/**
 * Where the app gets secret values. The rest of the app uses only this interface,
 * so the file-based store can be replaced by another one later.
 */
export interface SecretStore {
  /** The secret's value. Throws if this secret is not configured. */
  get(name: SecretName): string;
}

/** Thrown when secrets are missing or unreadable. Names variables and paths, never values. */
export class SecretsError extends Error {
  override readonly name = "SecretsError";

  constructor(readonly problems: readonly string[]) {
    super(`Invalid secrets. Fix these settings:\n${problems.map((p) => `  - ${p}`).join("\n")}`);
  }
}
