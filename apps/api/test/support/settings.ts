import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadSettings, type Settings } from "../../src/core/startup.js";

/** Made-up plain settings for tests. None of these are real. */
export const TEST_VALUES = {
  TENANT_ID: "0190a000-0000-7000-8000-000000000001",
  APP_URL: "http://localhost:3200",
  SFTP_HOST: "sftp.example.com",
  SFTP_USER: "example-user",
};

/** A made-up service key for tests, in the real format (43 base64url characters). Not real. */
export const TEST_SERVICE_KEY = "made-up-test-service-key-000000000000000001";

/** The SHA-256 hex of TEST_SERVICE_KEY, as SERVICE_KEY_HASH_FILE holds it. */
export const TEST_SERVICE_KEY_HASH = createHash("sha256").update(TEST_SERVICE_KEY).digest("hex");

/** Made-up secret values for tests, written to temporary files. None of these are real. */
export const TEST_SECRETS = {
  DATABASE_URL_FILE: "postgresql://test-user:made-up-db-password@localhost:5432/test",
  YESIM_TOKEN_FILE: "made-up-yesim-token-0001",
  SFTP_PASSWORD_FILE: "made-up-sftp-password-0001",
  JWT_SIGNING_KEY_FILE: "made-up-jwt-signing-key-0001",
  PLATFORM_PUBLIC_KEY_FILE: "made-up-platform-public-key-0001",
  SERVICE_KEY_HASH_FILE: TEST_SERVICE_KEY_HASH,
} as const;

/** A temporary folder for secret files. Call remove() when done. */
export class TempSecretFolder {
  readonly dir = mkdtempSync(join(tmpdir(), "tenant-secrets-"));

  /** Writes a file (with a trailing newline unless told otherwise) and returns its path. */
  write(fileName: string, content: string, newline = true): string {
    const path = join(this.dir, fileName);
    writeFileSync(path, newline ? `${content}\n` : content);
    return path;
  }

  /** Writes every TEST_SECRETS value and returns the matching *_FILE variables. */
  writeAll(): Record<string, string> {
    return Object.fromEntries(
      Object.entries(TEST_SECRETS).map(([variable, value]) => [
        variable,
        this.write(variable.toLowerCase(), value),
      ]),
    );
  }

  remove(): void {
    rmSync(this.dir, { recursive: true, force: true });
  }
}

/** Complete made-up settings, loaded the same way the app loads them at startup. */
export function loadTestSettings(folder: TempSecretFolder): Settings {
  return loadSettings({ ...TEST_VALUES, ...folder.writeAll() });
}
