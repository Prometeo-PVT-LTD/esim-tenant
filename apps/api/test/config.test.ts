import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { TENANT_ENV_VALUES } from "@esim-tenant/contracts";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ConfigError, loadConfig } from "../src/core/config/config.js";
import { loadLocalEnvFile } from "../src/core/config/local-env.js";
import { TEST_VALUES } from "./support/settings.js";

function problemsFor(env: NodeJS.ProcessEnv): readonly string[] {
  try {
    loadConfig(env);
  } catch (error) {
    if (error instanceof ConfigError) return error.problems;
    throw error;
  }
  return [];
}

describe("loadConfig", () => {
  it("loads valid settings into a read-only object", () => {
    const config = loadConfig({ ...TEST_VALUES });
    expect(config).toEqual(TEST_VALUES);
    expect(Object.isFrozen(config)).toBe(true);
  });

  it("reads exactly the names in TENANT_ENV_VALUES", () => {
    const config = loadConfig({ ...TEST_VALUES, SOMETHING_ELSE: "ignored" });
    expect(Object.keys(config).sort()).toEqual([...TENANT_ENV_VALUES].sort());
  });

  it("reports every missing variable by name", () => {
    expect(problemsFor({})).toEqual(TENANT_ENV_VALUES.map((name) => `${name}: missing`));
  });

  it("treats an empty or blank value as missing", () => {
    expect(problemsFor({ ...TEST_VALUES, SFTP_HOST: "  " })).toEqual(["SFTP_HOST: missing"]);
  });

  it("rejects a TENANT_ID that is not a UUID", () => {
    expect(problemsFor({ ...TEST_VALUES, TENANT_ID: "tenant-1" })).toEqual([
      "TENANT_ID: must be a UUID",
    ]);
  });

  it("rejects an APP_URL that is not an http or https URL", () => {
    expect(problemsFor({ ...TEST_VALUES, APP_URL: "not a url" })).toEqual([
      "APP_URL: must be an http or https URL",
    ]);
    expect(problemsFor({ ...TEST_VALUES, APP_URL: "ftp://example.com" })).toEqual([
      "APP_URL: must be an http or https URL",
    ]);
  });

  it("lists all problems in one message, without the bad values", () => {
    const badId = "made-up-bad-tenant-id";
    try {
      loadConfig({ ...TEST_VALUES, TENANT_ID: badId, APP_URL: "", SFTP_USER: undefined });
      expect.unreachable();
    } catch (error) {
      const message = (error as Error).message;
      expect(message).toContain("TENANT_ID: must be a UUID");
      expect(message).toContain("APP_URL: missing");
      expect(message).toContain("SFTP_USER: missing");
      expect(message).not.toContain(badId);
    }
  });
});

describe("loadLocalEnvFile", () => {
  let dir: string | undefined;

  afterEach(() => {
    if (dir) rmSync(dir, { recursive: true, force: true });
    dir = undefined;
    vi.unstubAllEnvs();
  });

  function writeEnv(content: string): string {
    dir = mkdtempSync(join(tmpdir(), "tenant-env-"));
    const file = join(dir, ".env");
    writeFileSync(file, content);
    return file;
  }

  it("loads values, keeps ones already set, and resolves relative *_FILE paths", () => {
    const file = writeEnv(
      "SFTP_HOST=from-file\nSFTP_USER=from-file\nYESIM_TOKEN_FILE=.secrets/yesim_token\n",
    );
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("SFTP_HOST", "already-set");
    vi.stubEnv("SFTP_USER", undefined);
    vi.stubEnv("YESIM_TOKEN_FILE", undefined);

    loadLocalEnvFile(file);

    expect(process.env.SFTP_HOST).toBe("already-set");
    expect(process.env.SFTP_USER).toBe("from-file");
    expect(process.env.YESIM_TOKEN_FILE).toBe(join(dir!, ".secrets/yesim_token"));
  });

  it("does nothing in production", () => {
    const file = writeEnv("SFTP_USER=from-file\n");
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("SFTP_USER", undefined);

    loadLocalEnvFile(file);

    expect(process.env.SFTP_USER).toBeUndefined();
  });
});
