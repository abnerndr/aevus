import "server-only";

import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

const deriveKey = promisify(scrypt) as (
  password: string,
  salt: Buffer,
  size: number,
  options: { N: number; r: number; p: number; maxmem: number },
) => Promise<Buffer>;

const options = { N: 2 ** 15, r: 8, p: 3, maxmem: 64 * 1024 ** 2 };
const hashVersion = "scrypt:v1";

export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  const digest = await deriveKey(password, salt, 64, options);
  return `${hashVersion}:${salt.toString("hex")}:${digest.toString("hex")}`;
}

export async function verifyPassword(password: string, storedHash?: string) {
  const hash = storedHash?.match(/^scrypt:v1:([a-f0-9]{32}):([a-f0-9]{128})$/);
  // Run the same derivation when an account is missing or its hash is unusable.
  const salt = hash ? Buffer.from(hash[1], "hex") : Buffer.alloc(16);
  const digest = await deriveKey(password, salt, 64, options);
  return Boolean(hash && timingSafeEqual(digest, Buffer.from(hash[2], "hex")));
}
