import { describe, expect, it } from "vitest";
import {
  DatabaseError,
  LineRedactor,
  redactDatabaseUrl,
  redactError,
} from "../src/core/database/redact.js";

// Made-up connection details, never real ones.
const PASSWORD = "made-up p@ss/word";
const URL_WITH_PASSWORD = `postgresql://test-user:${encodeURIComponent(PASSWORD)}@db.example:5432/test`;

describe("redactDatabaseUrl", () => {
  it("removes the whole URL", () => {
    const text = `cannot connect to ${URL_WITH_PASSWORD} right now`;
    expect(redactDatabaseUrl(text, URL_WITH_PASSWORD)).toBe("cannot connect to [hidden] right now");
  });

  it("removes the password on its own, encoded or not", () => {
    const encoded = encodeURIComponent(PASSWORD);
    const text = `auth failed (${encoded}) for password ${PASSWORD}`;
    const result = redactDatabaseUrl(text, URL_WITH_PASSWORD);
    expect(result).not.toContain(PASSWORD);
    expect(result).not.toContain(encoded);
  });

  it("leaves other text alone", () => {
    expect(redactDatabaseUrl("relation does not exist", URL_WITH_PASSWORD)).toBe(
      "relation does not exist",
    );
  });
});

describe("redactError", () => {
  it("returns a DatabaseError with no URL or password in its message or stack", () => {
    const original = new Error(`connect ECONNREFUSED ${URL_WITH_PASSWORD} ${PASSWORD}`);
    const safe = redactError(original, URL_WITH_PASSWORD);
    expect(safe).toBeInstanceOf(DatabaseError);
    for (const text of [safe.message, safe.stack ?? "", String(safe)]) {
      expect(text).not.toContain(PASSWORD);
      expect(text).not.toContain(encodeURIComponent(PASSWORD));
      expect(text).not.toContain(URL_WITH_PASSWORD);
    }
  });
});

describe("LineRedactor", () => {
  it("hides a password split across two chunks", () => {
    const redactor = new LineRedactor(URL_WITH_PASSWORD);
    const half = Math.floor(PASSWORD.length / 2);
    const lines = [
      ...redactor.push(`error for ${PASSWORD.slice(0, half)}`),
      ...redactor.push(`${PASSWORD.slice(half)} here\nnext line\n`),
      ...redactor.flush(),
    ];
    expect(lines).toEqual(["error for [hidden] here", "next line"]);
  });

  it("returns an unfinished last line on flush", () => {
    const redactor = new LineRedactor(URL_WITH_PASSWORD);
    expect(redactor.push(`no newline ${URL_WITH_PASSWORD}`)).toEqual([]);
    expect(redactor.flush()).toEqual(["no newline [hidden]"]);
    expect(redactor.flush()).toEqual([]);
  });
});
