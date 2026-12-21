import { TENANT_ENV_VALUES, type TenantEnvValueName } from "@esim-tenant/contracts";
import { z } from "zod";

/**
 * The tenant's plain settings, keyed by the variable names from @esim-tenant/contracts.
 * Read-only: the object is frozen after it is checked.
 */
export type TenantConfig = Readonly<Record<TenantEnvValueName, string>>;

/** Nest injection token for the TenantConfig object. */
export const TENANT_CONFIG = Symbol("TENANT_CONFIG");

interface Rule {
  schema: z.ZodType<string>;
  /** Shown when the value is set but wrong. Never includes the value itself. */
  problem: string;
}

// One rule per name in TENANT_ENV_VALUES. The type check fails if a name is
// added to or removed from the contract without a matching rule here.
const RULES: Record<TenantEnvValueName, Rule> = {
  TENANT_ID: { schema: z.uuid(), problem: "must be a UUID" },
  APP_URL: { schema: z.url({ protocol: /^https?$/ }), problem: "must be an http or https URL" },
  SFTP_HOST: { schema: z.string().trim().min(1), problem: "must not be empty" },
  SFTP_USER: { schema: z.string().trim().min(1), problem: "must not be empty" },
};

/** Thrown when settings are missing or invalid. Names the variables, never their values. */
export class ConfigError extends Error {
  override readonly name = "ConfigError";

  constructor(readonly problems: readonly string[]) {
    super(
      `Invalid configuration. Fix these environment variables:\n${problems
        .map((p) => `  - ${p}`)
        .join("\n")}`,
    );
  }
}

/**
 * Reads and checks every plain setting. Reports all problems at once.
 * Variables not named in the contract are ignored.
 */
export function loadConfig(env: NodeJS.ProcessEnv): TenantConfig {
  const values: Partial<Record<TenantEnvValueName, string>> = {};
  const problems: string[] = [];

  for (const name of TENANT_ENV_VALUES) {
    const raw = env[name]?.trim();
    if (!raw) {
      problems.push(`${name}: missing`);
      continue;
    }
    const rule = RULES[name];
    const result = rule.schema.safeParse(raw);
    if (result.success) values[name] = result.data;
    else problems.push(`${name}: ${rule.problem}`);
  }

  if (problems.length > 0) throw new ConfigError(problems);
  return Object.freeze(values as Record<TenantEnvValueName, string>);
}
