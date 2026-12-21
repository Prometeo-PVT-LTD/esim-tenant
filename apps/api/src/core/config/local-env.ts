import { existsSync, readFileSync } from "node:fs";
import { dirname, isAbsolute, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseEnv } from "node:util";

/** The repo-root .env, seen from src/core/config or dist/core/config. */
const ROOT_ENV_FILE = fileURLToPath(new URL("../../../../../.env", import.meta.url));

/**
 * Local development only: loads the repo-root .env, if there is one.
 * - Does nothing when NODE_ENV is "production" (containers get their settings from Podman).
 * - Never overrides a variable that is already set.
 * - A relative path in a *_FILE variable is read as relative to the .env file's folder,
 *   so ".secrets/yesim_token" means the .secrets folder in the repo root.
 */
export function loadLocalEnvFile(file: string = ROOT_ENV_FILE): void {
  if (process.env.NODE_ENV === "production" || !existsSync(file)) return;

  const parsed = parseEnv(readFileSync(file, "utf8"));
  const baseDir = dirname(file);

  for (const [name, value] of Object.entries(parsed)) {
    if (value === undefined || process.env[name] !== undefined) continue;
    process.env[name] =
      name.endsWith("_FILE") && value !== "" && !isAbsolute(value)
        ? resolve(baseDir, value)
        : value;
  }
}
