import { describe, expect, it } from "vitest";
import { appVersion } from "../src/internal/app-version.js";

describe("appVersion", () => {
  it.each([
    [{ APP_VERSION: "a1b2c3d" }, "a1b2c3d"],
    [{ APP_VERSION: "v1.2.0" }, "v1.2.0"],
    [{ APP_VERSION: "  v1.2.0  " }, "v1.2.0"],
    [{ APP_VERSION: "" }, "dev"],
    [{ APP_VERSION: "   " }, "dev"],
    [{}, "dev"],
  ])("%j gives %s", (env, expected) => {
    expect(appVersion(env)).toBe(expected);
  });
});
