import { describe, expect, it } from "vitest";
import { matchInternalRoute } from "../src/internal/internal-routes.js";
import { normalizeRequestId } from "../src/internal/request-state.js";

const SESSION = "019b4a3e-7c2a-7d1e-9f00-000000000001";

describe("matchInternalRoute", () => {
  it.each([
    ["GET", "/internal/v1/status", "status"],
    ["PUT", "/internal/v1/limits", "limits"],
    ["POST", "/internal/v1/bootstrap", "bootstrap"],
    ["POST", "/internal/v1/initial-sync", "initialSync"],
    ["POST", "/internal/v1/go-live", "goLive"],
    ["post", "/internal/v1/go-live/", "goLive"],
  ])("matches %s %s", (method, path, name) => {
    expect(matchInternalRoute(method, path)?.name).toBe(name);
  });

  it("reads the session id from the path", () => {
    expect(matchInternalRoute("POST", `/internal/v1/support-sessions/${SESSION}/end`)).toEqual({
      name: "supportSessionEnd",
      params: { id: SESSION },
    });
  });

  it("keeps a broken %-escape as it is instead of throwing", () => {
    expect(
      matchInternalRoute("POST", "/internal/v1/support-sessions/%E0%A4%A/end")?.params,
    ).toEqual({ id: "%E0%A4%A" });
  });

  it.each([
    ["POST", "/internal/v1/status"],
    ["GET", "/internal/v1/bootstrap"],
    ["GET", "/internal/v1/statuses"],
    ["GET", "/internal/v2/status"],
    ["GET", "/internal"],
    ["GET", "/internal/v1"],
    ["POST", "/internal/v1/support-sessions/end"],
    ["POST", `/internal/v1/support-sessions/${SESSION}/extra/end`],
    ["GET", "/health"],
  ])("does not match %s %s", (method, path) => {
    expect(matchInternalRoute(method, path)).toBeNull();
  });
});

describe("normalizeRequestId", () => {
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

  it.each(["req-1", "a", "x".repeat(200), "!~#$%&'*+-.^_`|"])("keeps %j", (value) => {
    expect(normalizeRequestId(value)).toBe(value);
  });

  it.each([
    ["missing", undefined],
    ["empty", ""],
    ["too long", "x".repeat(201)],
    ["with a space", "req 1"],
    ["with a tab", "req\t1"],
    ["not ASCII", "réq-1"],
    ["two headers", ["a", "b"]],
  ])("replaces a %s id with a new UUID", (_case, value) => {
    expect(normalizeRequestId(value as string | string[] | undefined)).toMatch(UUID);
  });
});
