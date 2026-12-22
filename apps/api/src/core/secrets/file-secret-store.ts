import { readFileSync } from "node:fs";
import { inspect } from "node:util";
import { TENANT_ENV_SECRET_FILES, type TenantEnvSecretFileName } from "@esim-tenant/contracts";
import { type SecretName, type SecretStore, SecretsError } from "./secret-store.js";

/** SFTP needs exactly one of these: a key or a password. */
const SFTP_CHOICE: readonly TenantEnvSecretFileName[] = ["SFTP_KEY_FILE", "SFTP_PASSWORD_FILE"];

const LABEL = "[FileSecretStore]";

function secretName(variable: TenantEnvSecretFileName): SecretName {
  return variable.slice(0, -"_FILE".length) as SecretName;
}

/** Reads one secret file. Returns the value, or a problem that never includes the content. */
export function readSecretFile(
  variable: TenantEnvSecretFileName,
  path: string,
): { value: string } | { problem: string } {
  let content: string;
  try {
    content = readFileSync(path, "utf8");
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    return {
      problem:
        code === "ENOENT"
          ? `${variable}: file not found (${path})`
          : `${variable}: file cannot be read (${path})`,
    };
  }
  const value = content.replace(/\r?\n$/, "");
  if (value.trim() === "") return { problem: `${variable}: file is empty (${path})` };
  return { value };
}

/**
 * Secrets stored as files, for example Podman secrets mounted under /run/secrets.
 * Each *_FILE variable holds the path of one file. Every file is read and checked
 * once, by load(), and the values are then kept in memory.
 */
export class FileSecretStore implements SecretStore {
  readonly #values: ReadonlyMap<SecretName, string>;

  private constructor(values: ReadonlyMap<SecretName, string>) {
    this.#values = values;
  }

  /** Reads every secret named in the contract. Reports all problems at once. */
  static load(env: NodeJS.ProcessEnv): FileSecretStore {
    const values = new Map<SecretName, string>();
    const problems: string[] = [];

    for (const variable of TENANT_ENV_SECRET_FILES) {
      const path = env[variable]?.trim();
      if (!path) {
        if (!SFTP_CHOICE.includes(variable)) problems.push(`${variable}: missing`);
        continue;
      }
      const result = readSecretFile(variable, path);
      if ("value" in result) values.set(secretName(variable), result.value);
      else problems.push(result.problem);
    }

    const sftpSet = SFTP_CHOICE.filter((variable) => env[variable]?.trim());
    if (sftpSet.length !== 1) {
      problems.push(
        `${SFTP_CHOICE.join(" or ")}: set exactly one (${sftpSet.length === 0 ? "neither is set" : "both are set"})`,
      );
    }

    if (problems.length > 0) throw new SecretsError(problems);
    return new FileSecretStore(values);
  }

  get(name: SecretName): string {
    const value = this.#values.get(name);
    if (value === undefined) throw new SecretsError([`${name}: not configured`]);
    return value;
  }

  // Never show the values, however the store is printed or serialised.
  toString(): string {
    return LABEL;
  }

  toJSON(): string {
    return LABEL;
  }

  [inspect.custom](): string {
    return LABEL;
  }
}
