import { describe, expect, it } from "vitest";

import { authorizationMatchesSecret, timingSafeEqualString } from "./secure-compare";

describe("timingSafeEqualString", () => {
  it("matches equal strings and rejects mismatches", () => {
    expect(timingSafeEqualString("abc", "abc")).toBe(true);
    expect(timingSafeEqualString("abc", "abd")).toBe(false);
    expect(timingSafeEqualString("abc", "ab")).toBe(false);
  });
});

describe("authorizationMatchesSecret", () => {
  it("accepts Bearer or raw secret", () => {
    expect(authorizationMatchesSecret("Bearer secret", "secret")).toBe(true);
    expect(authorizationMatchesSecret("secret", "secret")).toBe(true);
    expect(authorizationMatchesSecret("Bearer wrong", "secret")).toBe(false);
    expect(authorizationMatchesSecret(null, "secret")).toBe(false);
  });
});
