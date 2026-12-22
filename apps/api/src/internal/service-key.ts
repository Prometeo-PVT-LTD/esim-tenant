import { createHash, timingSafeEqual } from "node:crypto";
import { SERVICE_KEY_SCHEME } from "@esim-tenant/contracts";
import { SERVICE_KEY_HASH_PATTERN } from "../core/startup.js";

/** Why a call was refused. Stored in the audit row; never the key itself. */
export type ServiceKeyProblem = "missing_key" | "wrong_scheme" | "wrong_key";

/** Longer values are refused without hashing them. The real key is 43 characters. */
const MAX_KEY_LENGTH = 256;

/**
 * Reads "Authorization: ServiceKey <key>". The scheme is matched without regard to case,
 * as HTTP auth schemes are.
 */
export function parseServiceKeyHeader(
  header: string | string[] | undefined,
): { key: string } | { problem: ServiceKeyProblem } {
  if (header === undefined) return { problem: "missing_key" };
  if (Array.isArray(header)) return { problem: "wrong_scheme" };
  const value = header.trim();
  if (value === "") return { problem: "missing_key" };

  const space = value.indexOf(" ");
  const scheme = space === -1 ? value : value.slice(0, space);
  if (scheme.toLowerCase() !== SERVICE_KEY_SCHEME.toLowerCase()) return { problem: "wrong_scheme" };

  const key = space === -1 ? "" : value.slice(space + 1).trim();
  if (key === "") return { problem: "missing_key" };
  if (key.length > MAX_KEY_LENGTH || /\s/.test(key)) return { problem: "wrong_key" };
  return { key };
}

/**
 * Whether the key's SHA-256 equals the stored hash. The two 32-byte hashes are compared
 * in constant time, so the time taken says nothing about how close a wrong key was.
 */
export function serviceKeyMatches(key: string, storedHashHex: string): boolean {
  if (!SERVICE_KEY_HASH_PATTERN.test(storedHashHex)) return false;
  const actual = createHash("sha256").update(key, "utf8").digest();
  const expected = Buffer.from(storedHashHex, "hex");
  return timingSafeEqual(actual, expected);
}

/** The whole check: header, then key. */
export function checkServiceKey(
  header: string | string[] | undefined,
  storedHashHex: string,
): { ok: true } | { ok: false; problem: ServiceKeyProblem } {
  const parsed = parseServiceKeyHeader(header);
  if ("problem" in parsed) return { ok: false, problem: parsed.problem };
  return serviceKeyMatches(parsed.key, storedHashHex)
    ? { ok: true }
    : { ok: false, problem: "wrong_key" };
}
