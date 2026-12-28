import { inspect } from "node:util";
import { TENANT_ENV_SECRET_FILES } from "@esim-tenant/contracts";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FileSecretStore } from "../src/core/secrets/file-secret-store.js";
import { SecretsError } from "../src/core/secrets/secret-store.js";
import { loadSettings, StartupSettingsError } from "../src/core/startup.js";
import { TempSecretFolder, TEST_SECRETS, TEST_VALUES } from "./support/settings.js";

let folder: TempSecretFolder;

beforeEach(() => {
  folder = new TempSecretFolder();
});

afterEach(() => {
  folder.remove();
});

/** The problems FileSecretStore.load reports for this environment (empty if it loads). */
function problemsFor(env: NodeJS.ProcessEnv): readonly string[] {
  try {
    FileSecretStore.load(env);
  } catch (error) {
    if (error instanceof SecretsError) return error.problems;
    throw error;
  }
  return [];
}

describe("FileSecretStore", () => {
  it("reads a secret and trims one trailing newline", () => {
    const env = folder.writeAll();
    env.YESIM_TOKEN_FILE = folder.write("token", "made-up-token\n"); // file ends "\n\n"
    const store = FileSecretStore.load(env);
    expect(store.get("YESIM_TOKEN")).toBe("made-up-token\n");
    expect(store.get("DATABASE_URL")).toBe(TEST_SECRETS.DATABASE_URL_FILE);
  });

  it("also accepts a file without a trailing newline", () => {
    const env = folder.writeAll();
    env.JWT_SIGNING_KEY_FILE = folder.write("jwt", "made-up-key", false);
    expect(FileSecretStore.load(env).get("JWT_SIGNING_KEY")).toBe("made-up-key");
  });

  it("fails on an unset variable and names it", () => {
    const env = folder.writeAll();
    delete env.SERVICE_KEY_HASH_FILE;
    expect(problemsFor(env)).toEqual(["SERVICE_KEY_HASH_FILE: missing"]);
  });

  it("fails on a missing file and names the variable", () => {
    const env = folder.writeAll();
    env.YESIM_TOKEN_FILE = `${folder.dir}/does-not-exist`;
    expect(problemsFor(env)).toEqual([
      `YESIM_TOKEN_FILE: file not found (${folder.dir}/does-not-exist)`,
    ]);
  });

  it("fails on an empty file and names the variable", () => {
    const env = folder.writeAll();
    env.DATABASE_URL_FILE = folder.write("empty", "", false);
    expect(problemsFor(env)).toEqual([`DATABASE_URL_FILE: file is empty (${folder.dir}/empty)`]);
  });

  it("fails on a path that cannot be read as a file", () => {
    const env = folder.writeAll();
    env.PLATFORM_PUBLIC_KEY_FILE = folder.dir;
    expect(problemsFor(env)).toEqual([
      `PLATFORM_PUBLIC_KEY_FILE: file cannot be read (${folder.dir})`,
    ]);
  });

  it("reports every problem at once", () => {
    expect(problemsFor({})).toEqual([
      "DATABASE_URL_FILE: missing",
      "YESIM_TOKEN_FILE: missing",
      "JWT_SIGNING_KEY_FILE: missing",
      "PLATFORM_PUBLIC_KEY_FILE: missing",
      "SERVICE_KEY_HASH_FILE: missing",
      "SFTP_KEY_FILE or SFTP_PASSWORD_FILE: set exactly one (neither is set)",
    ]);
  });

  describe("SFTP needs exactly one of a key or a password", () => {
    it("passes with the password only", () => {
      const store = FileSecretStore.load(folder.writeAll());
      expect(store.get("SFTP_PASSWORD")).toBe(TEST_SECRETS.SFTP_PASSWORD_FILE);
      expect(() => store.get("SFTP_KEY")).toThrow("SFTP_KEY: not configured");
    });

    it("passes with the key only", () => {
      const env = folder.writeAll();
      delete env.SFTP_PASSWORD_FILE;
      env.SFTP_KEY_FILE = folder.write("sftp_key", "made-up-sftp-key");
      expect(FileSecretStore.load(env).get("SFTP_KEY")).toBe("made-up-sftp-key");
    });

    it("fails with both", () => {
      const env = folder.writeAll();
      env.SFTP_KEY_FILE = folder.write("sftp_key", "made-up-sftp-key");
      expect(problemsFor(env)).toEqual([
        "SFTP_KEY_FILE or SFTP_PASSWORD_FILE: set exactly one (both are set)",
      ]);
    });

    it("fails with neither", () => {
      const env = folder.writeAll();
      delete env.SFTP_PASSWORD_FILE;
      expect(problemsFor(env)).toEqual([
        "SFTP_KEY_FILE or SFTP_PASSWORD_FILE: set exactly one (neither is set)",
      ]);
    });
  });

  it("reads exactly the variables in TENANT_ENV_SECRET_FILES", () => {
    const env = folder.writeAll();
    env.SFTP_KEY_FILE = folder.write("sftp_key", "made-up-sftp-key");
    delete env.SFTP_PASSWORD_FILE;
    env.SOMETHING_ELSE_FILE = folder.write("other", "ignored");
    const store = FileSecretStore.load(env);
    for (const variable of TENANT_ENV_SECRET_FILES) {
      if (variable === "SFTP_PASSWORD_FILE") continue;
      expect(() => store.get(variable.replace(/_FILE$/, "") as never)).not.toThrow();
    }
    // Every contract variable except the SFTP choice is required.
    const required = TENANT_ENV_SECRET_FILES.filter((v) => !v.startsWith("SFTP_"));
    expect(problemsFor({}).filter((p) => p.endsWith(": missing"))).toEqual(
      required.map((v) => `${v}: missing`),
    );
  });

  it("never shows a secret value in errors or printed output", () => {
    const secret = "made-up-secret-value-that-must-not-leak";
    const env = folder.writeAll();
    env.YESIM_TOKEN_FILE = folder.write("token", secret);

    const store = FileSecretStore.load(env);
    const printed = [
      String(store),
      `${store}`,
      JSON.stringify(store),
      JSON.stringify({ store }),
      inspect(store, { showHidden: true, depth: Infinity }),
    ];
    for (const text of printed) expect(text).not.toContain(secret);

    // Errors: another secret is broken (both SFTP set, one file empty), and a
    // missing name is asked for. None of the messages may contain the value.
    env.SFTP_KEY_FILE = folder.write("sftp_key", secret);
    env.JWT_SIGNING_KEY_FILE = folder.write("empty", "", false);
    const messages: string[] = [];
    try {
      loadSettings({ ...TEST_VALUES, ...env });
    } catch (error) {
      expect(error).toBeInstanceOf(StartupSettingsError);
      messages.push((error as Error).message, String(error), inspect(error));
    }
    try {
      store.get("SFTP_KEY");
    } catch (error) {
      messages.push((error as Error).message, inspect(error));
    }
    expect(messages.length).toBeGreaterThan(0);
    for (const text of messages) expect(text).not.toContain(secret);
  });
});

describe("service key hash at startup", () => {
  const settingsWithHash = (hash: string) => {
    const env = folder.writeAll();
    env.SERVICE_KEY_HASH_FILE = folder.write("service_key_hash_custom", hash);
    return () => loadSettings({ ...TEST_VALUES, ...env });
  };

  it("accepts 64 lowercase hex characters", () => {
    expect(settingsWithHash("0123456789abcdef".repeat(4))).not.toThrow();
  });

  it.each([
    ["too short", "abc123"],
    ["upper case", "0123456789ABCDEF".repeat(4)],
    ["not hex", "made-up-not-a-hash-".repeat(4)],
    ["the key instead of its hash", "made-up-test-service-key-000000000000000001"],
  ])("stops startup when the hash is %s, without showing it", (_case, hash) => {
    const load = settingsWithHash(hash);
    expect(load).toThrow(StartupSettingsError);
    try {
      load();
    } catch (error) {
      const message = (error as Error).message;
      expect(message).toContain("SERVICE_KEY_HASH_FILE: must hold the SHA-256");
      expect(message).not.toContain(hash);
    }
  });
});
