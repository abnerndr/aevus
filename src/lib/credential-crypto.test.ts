import { afterEach, describe, expect, it, vi } from "vitest";
import { createCredentialCipher, getCredentialCipher } from "./credential-crypto";

vi.mock("server-only", () => ({}));

const key = Buffer.alloc(32, 42);
const cipher = () => createCredentialCipher(key);

afterEach(() => vi.unstubAllEnvs());

describe("credential encryption", () => {
  it("round-trips a UTF-8 token", () => {
    const token = "token-de-teste-ç";

    expect(cipher().decrypt(cipher().encrypt(token)).toString("utf8")).toBe(token);
  });

  it("round-trips binary certificate bytes", () => {
    const certificate = Buffer.from([0, 255, 1, 128, 0]);

    expect(cipher().decrypt(cipher().encrypt(certificate))).toEqual(certificate);
  });

  it("uses a fresh nonce each time the same token is encrypted", () => {
    const { encrypt } = cipher();

    expect(encrypt("token")).not.toBe(encrypt("token"));
  });

  it.each([2, 3])("rejects tampering with envelope field %i", (field) => {
    const { encrypt, decrypt } = cipher();
    const parts = encrypt("token").split(".");
    const bytes = Buffer.from(parts[field], "base64url");
    bytes[0] ^= 1;
    parts[field] = bytes.toString("base64url");

    expect(() => decrypt(parts.join("."))).toThrow();
  });

  it("rejects a different encryption key", () => {
    const otherCipher = createCredentialCipher(Buffer.alloc(32, 43));

    expect(() => otherCipher.decrypt(cipher().encrypt("token"))).toThrow();
  });

  it("rejects an unknown envelope version", () => {
    const { encrypt, decrypt } = cipher();
    const [, ...fields] = encrypt("token").split(".");

    expect(() => decrypt(["v99", ...fields].join("."))).toThrow();
  });

  it("rejects a truncated authentication tag", () => {
    const { encrypt, decrypt } = cipher();
    const [version, nonce, tag, ciphertext] = encrypt("token").split(".");
    const truncatedTag = Buffer.from(tag, "base64url").subarray(0, 12);

    expect(() =>
      decrypt([version, nonce, truncatedTag.toString("base64url"), ciphertext].join(".")),
    ).toThrow();
  });

  it.each([31, 33])("rejects an AES key with %i bytes", (length) => {
    expect(() => createCredentialCipher(Buffer.alloc(length))).toThrow();
  });

  it("requires a configured key", () => {
    vi.stubEnv("CREDENTIAL_ENCRYPTION_KEY", undefined);

    expect(() => getCredentialCipher()).toThrow();
  });

  it("rejects a malformed base64 key", () => {
    vi.stubEnv("CREDENTIAL_ENCRYPTION_KEY", `${key.toString("base64")}!`);

    expect(() => getCredentialCipher()).toThrow();
  });

  it("reads the base64 key from the environment", () => {
    vi.stubEnv("CREDENTIAL_ENCRYPTION_KEY", key.toString("base64"));

    expect(getCredentialCipher().decrypt(cipher().encrypt("token")).toString("utf8")).toBe("token");
  });
});
