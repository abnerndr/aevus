import { DatabaseError } from "pg";

import { Prisma } from "@/generated/prisma/client";

function walk(error: unknown) {
  const seen = new Set<unknown>();
  let current: unknown = error;
  const chain: unknown[] = [];
  while (current && typeof current === "object" && !seen.has(current)) {
    seen.add(current);
    chain.push(current);
    current = "cause" in current ? current.cause : undefined;
  }
  return chain;
}

export function databaseError(error: unknown) {
  return walk(error).find((item) => item instanceof DatabaseError) ?? null;
}

function prismaKnown(error: unknown) {
  return walk(error).find((item) => item instanceof Prisma.PrismaClientKnownRequestError) ?? null;
}

export function isUniqueViolation(error: unknown, constraint?: string) {
  const pg = databaseError(error);
  if (pg?.code === "23505") return !constraint || pg.constraint === constraint;

  const known = prismaKnown(error);
  if (known?.code !== "P2002") return false;
  if (!constraint) return true;
  const meta = known.meta as { constraint?: string; target?: string | string[] } | undefined;
  if (meta?.constraint === constraint) return true;
  const target = Array.isArray(meta?.target) ? meta.target.join("_") : meta?.target;
  return target === constraint;
}

export function isForeignKeyViolation(error: unknown, constraint?: string) {
  const pg = databaseError(error);
  if (pg?.code === "23503") return !constraint || pg.constraint === constraint;

  const known = prismaKnown(error);
  if (known?.code !== "P2003") return false;
  if (!constraint) return true;
  const meta = known.meta as { constraint?: string; field_name?: string } | undefined;
  return meta?.constraint === constraint || meta?.field_name === constraint;
}
