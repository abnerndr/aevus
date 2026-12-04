import "server-only";

import { getDb } from "@/db/client";
import { isUniqueViolation } from "@/db/postgres-error";
import { hashPassword } from "@/lib/auth/password";
import type { AdminCreateUserInput, ManagedUser, UserRole } from "@/schemas/auth";

export type { ManagedUser };

const userSelection = { id: true, name: true, email: true, role: true, createdAt: true } as const;

function toManagedUser(row: {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  createdAt: Date;
}): ManagedUser {
  return { ...row, createdAt: row.createdAt.toISOString() };
}

export async function listManagedUsers(): Promise<ManagedUser[]> {
  const rows = await getDb().user.findMany({
    select: userSelection,
    orderBy: [{ createdAt: "asc" }, { email: "asc" }],
  });
  return rows.map(toManagedUser);
}

export async function createManagedUser(input: AdminCreateUserInput): Promise<ManagedUser | null> {
  try {
    const row = await getDb().user.create({
      data: {
        name: input.name,
        email: input.email,
        passwordHash: await hashPassword(input.password),
        role: input.role,
      },
      select: userSelection,
    });
    return toManagedUser(row);
  } catch (error) {
    if (isUniqueViolation(error)) return null;
    throw error;
  }
}
