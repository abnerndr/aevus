import "server-only";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const algorithm = "aes-256-gcm";
const keyBytes = 32;
const nonceBytes = 12;
const tagBytes = 16;
const version = "v1";

function decodeField(field: string) {
  const bytes = Buffer.from(field, "base64url");

  if (bytes.toString("base64url") !== field) {
    throw new Error("Formato de credencial criptografada inválido.");
  }

  return bytes;
}

export function createCredentialCipher(key: Buffer) {
  if (key.length !== keyBytes) {
    throw new Error("A chave de criptografia precisa ter 32 bytes.");
  }

  const secret = Buffer.from(key);

  return {
    encrypt(value: string | Buffer): string {
      const nonce = randomBytes(nonceBytes);
      const cipher = createCipheriv(algorithm, secret, nonce, { authTagLength: tagBytes });
      const plaintext = typeof value === "string" ? Buffer.from(value, "utf8") : value;
      const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);

      return [
        version,
        nonce.toString("base64url"),
        cipher.getAuthTag().toString("base64url"),
        ciphertext.toString("base64url"),
      ].join(".");
    },

    decrypt(encrypted: string): Buffer {
      const parts = encrypted.split(".");

      if (parts.length !== 4 || parts[0] !== version) {
        throw new Error("Formato de credencial criptografada inválido.");
      }

      const [nonce, tag, ciphertext] = parts.slice(1).map(decodeField);

      if (nonce.length !== nonceBytes || tag.length !== tagBytes) {
        throw new Error("Formato de credencial criptografada inválido.");
      }

      const decipher = createDecipheriv(algorithm, secret, nonce, { authTagLength: tagBytes });
      decipher.setAuthTag(tag);

      try {
        return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
      } catch {
        throw new Error("Não foi possível autenticar a credencial criptografada.");
      }
    },
  };
}

export function getCredentialCipher() {
  const encodedKey = process.env.CREDENTIAL_ENCRYPTION_KEY;

  if (!encodedKey) {
    throw new Error("Configure CREDENTIAL_ENCRYPTION_KEY com uma chave de 32 bytes em Base64.");
  }

  const key = Buffer.from(encodedKey, "base64");

  if (key.toString("base64") !== encodedKey) {
    throw new Error("CREDENTIAL_ENCRYPTION_KEY precisa estar em Base64.");
  }

  return createCredentialCipher(key);
}
