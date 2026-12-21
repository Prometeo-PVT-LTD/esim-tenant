import { ConfigError, loadConfig, type TenantConfig } from "./config/config.js";
import { FileSecretStore } from "./secrets/file-secret-store.js";
import { type SecretStore, SecretsError } from "./secrets/secret-store.js";

/** Everything the app needs from its environment, loaded once at startup. */
export interface Settings {
  readonly config: TenantConfig;
  readonly secrets: SecretStore;
}

/** Thrown when settings or secrets are wrong. Lists every problem; never includes values. */
export class StartupSettingsError extends Error {
  override readonly name = "StartupSettingsError";
}

/** Loads the plain settings and the secrets. Reports the problems of both together. */
export function loadSettings(env: NodeJS.ProcessEnv): Settings {
  const messages: string[] = [];
  let config: TenantConfig | undefined;
  let secrets: SecretStore | undefined;

  try {
    config = loadConfig(env);
  } catch (error) {
    if (!(error instanceof ConfigError)) throw error;
    messages.push(error.message);
  }
  try {
    secrets = FileSecretStore.load(env);
  } catch (error) {
    if (!(error instanceof SecretsError)) throw error;
    messages.push(error.message);
  }

  if (!config || !secrets) throw new StartupSettingsError(messages.join("\n"));
  return { config, secrets };
}

/**
 * Loads the settings before Nest starts, so a mistake stops the process with one
 * clear message (variable names only, never values) instead of a stack trace.
 */
export function loadSettingsOrExit(): Settings {
  try {
    return loadSettings(process.env);
  } catch (error) {
    if (error instanceof StartupSettingsError) {
      console.error(error.message);
      process.exit(1);
    }
    throw error;
  }
}
