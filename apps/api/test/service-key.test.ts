import * as crypto from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import {
  checkServiceKey,
  parseServiceKeyHeader,
  serviceKeyMatches,
} from "../src/internal/service-key.js";
import { TEST_SERVICE_KEY, TEST_SERVICE_KEY_HASH } from "./support/settings.js";

vi.mock("node:crypto", async (importOriginal) => {
  const original = await importOriginal<typeof crypto>();
  return { ...original, timingSafeEqual: vi.fn(original.timingSafeEqual) };
});

describe("parseServiceKeyHeader", () => {
  it.each([
    ["no header", undefined, "missing_key"],
    ["an empty header", "", "missing_key"],
    ["only spaces", "   ", "missing_key"],
    ["the scheme without a key", "ServiceKey", "missing_key"],
    ["the scheme and spaces", "ServiceKey   ", "missing_key"],
    ["another scheme", `Bearer ${TEST_SERVICE_KEY}`, "wrong_scheme"],
    ["Basic auth", "Basic dXNlcjpwYXNz", "wrong_scheme"],
    ["the key without a scheme", TEST_SERVICE_KEY, "wrong_scheme"],
    ["two headers", ["ServiceKey a", "ServiceKey b"], "wrong_scheme"],
    ["a key with a space inside", "ServiceKey abc def", "wrong_key"],
    ["a very long key", `ServiceKey ${"a".repeat(257)}`, "wrong_key"],
  ] as const)("refuses %s", (_case, header, problem) => {
    expect(parseServiceKeyHeader(header as string | string[] | undefined)).toEqual({ problem });
  });

  it.each([
    `ServiceKey ${TEST_SERVICE_KEY}`,
    `servicekey ${TEST_SERVICE_KEY}`,
    `SERVICEKEY ${TEST_SERVICE_KEY}`,
    `  ServiceKey   ${TEST_SERVICE_KEY}  `,
  ])("reads the key from %j", (header) => {
    expect(parseServiceKeyHeader(header)).toEqual({ key: TEST_SERVICE_KEY });
  });
});

describe("serviceKeyMatches", () => {
  it("accepts the key whose SHA-256 is the stored hash", () => {
    expect(serviceKeyMatches(TEST_SERVICE_KEY, TEST_SERVICE_KEY_HASH)).toBe(true);
  });

  it.each([
    ["a different key", `${TEST_SERVICE_KEY.slice(0, -1)}2`],
    ["the key in another case", TEST_SERVICE_KEY.toUpperCase()],
    ["an empty key", ""],
    ["the stored hash itself", TEST_SERVICE_KEY_HASH],
  ])("refuses %s", (_case, key) => {
    expect(serviceKeyMatches(key, TEST_SERVICE_KEY_HASH)).toBe(false);
  });

  it.each([
    ["too short", "abc"],
    ["upper case", TEST_SERVICE_KEY_HASH.toUpperCase()],
    ["not hex", "z".repeat(64)],
    ["empty", ""],
  ])("refuses every key when the stored hash is %s, without throwing", (_case, stored) => {
    expect(serviceKeyMatches(TEST_SERVICE_KEY, stored)).toBe(false);
  });

  it("compares the two hashes with the constant-time function", () => {
    const spy = vi.mocked(crypto.timingSafeEqual);
    spy.mockClear();
    serviceKeyMatches("a wrong key", TEST_SERVICE_KEY_HASH);
    serviceKeyMatches(TEST_SERVICE_KEY, TEST_SERVICE_KEY_HASH);
    expect(spy).toHaveBeenCalledTimes(2);
    for (const [a, b] of spy.mock.calls) {
      expect((a as Buffer).length).toBe(32);
      expect((b as Buffer).length).toBe(32);
    }
  });
});

describe("checkServiceKey", () => {
  it("accepts the right header and key", () => {
    expect(checkServiceKey(`ServiceKey ${TEST_SERVICE_KEY}`, TEST_SERVICE_KEY_HASH)).toEqual({
      ok: true,
    });
  });

  it("names the problem without the key", () => {
    const result = checkServiceKey("ServiceKey made-up-wrong-key", TEST_SERVICE_KEY_HASH);
    expect(result).toEqual({ ok: false, problem: "wrong_key" });
    expect(JSON.stringify(result)).not.toContain("made-up-wrong-key");
  });
});
