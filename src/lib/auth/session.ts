import "server-only";

import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { NextResponse } from "next/server";
import { cache } from "react";

import { getDb } from "@/db/client";
import { isUniqueViolation } from "@/db/postgres-error";
import { Prisma } from "@/generated/prisma/client";
import type { LoginInput, RegistrationInput } from "@/schemas/auth";

import { hashPassword, verifyPassword } from "./password";

export const sessionCookieName = "aevus_session";
const sessionLifetimeSeconds = 7 * 24 * 60 * 60;

export type SessionUser = {
  id: string;
  name: string;
  email: string;
  role: "admin" | "seller";
};
export type PublicUser = Omit<SessionUser, "role">;
type CurrentSession = { id: string; user: SessionUser };
type Transaction = Prisma.TransactionClient;

const userSelection = { id: true, name: true, email: true, role: true } as const;

function toPublicUser(user: SessionUser): PublicUser {
  return { id: user.id, name: user.name, email: user.email };
}

function tokenHash(token?: string) {
  return token && /^[A-Za-z0-9_-]{43}$/.test(token)
    ? createHash("sha256").update(token).digest("hex")
    : null;
}

async function issueSession(db: Transaction, ownerId: string, currentToken?: string) {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + sessionLifetimeSeconds * 1000);
  const previousHash = tokenHash(currentToken);

  if (previousHash) {
    await db.session.deleteMany({ where: { tokenHash: previousHash } });
  }

  await db.session.create({
    data: {
      ownerId,
      tokenHash: createHash("sha256").update(token).digest("hex"),
      expiresAt,
    },
  });

  return { token, expiresAt };
}

export async function registerAccount(input: RegistrationInput, currentToken?: string) {
  const passwordHash = await hashPassword(input.password);

  return getDb().$transaction(async (db) => {
    try {
      const user = await db.user.create({
        data: { name: input.name, email: input.email, passwordHash, role: "seller" },
        select: userSelection,
      });
      return { user: toPublicUser(user), session: await issueSession(db, user.id, currentToken) };
    } catch (error) {
      if (isUniqueViolation(error)) return null;
      throw error;
    }
  });
}

export async function loginAccount(input: LoginInput, currentToken?: string) {
  const db = getDb();
  const account = await db.user.findFirst({
    where: { email: { equals: input.email, mode: "insensitive" } },
    select: { ...userSelection, passwordHash: true },
  });

  const valid = await verifyPassword(input.password, account?.passwordHash);
  if (!account || !valid) return null;

  const user = { id: account.id, name: account.name, email: account.email, role: account.role };
  const session = await db.$transaction((tx) => issueSession(tx, user.id, currentToken));
  return { user: toPublicUser(user), session };
}

export async function findSession(token?: string): Promise<CurrentSession | null> {
  const hash = tokenHash(token);
  if (!hash) return null;

  const session = await getDb().session.findFirst({
    where: { tokenHash: hash, expiresAt: { gt: new Date() } },
    select: { id: true, owner: { select: userSelection } },
  });

  return session ? { id: session.id, user: session.owner } : null;
}

export async function revokeSession(token?: string) {
  const hash = tokenHash(token);
  if (!hash) return false;

  try {
    const session = await getDb().session.delete({
      where: { tokenHash: hash },
      select: { expiresAt: true },
    });
    return session.expiresAt > new Date();
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") return false;
    throw error;
  }
}

const getCurrentSession = cache(async () => {
  const cookieStore = await cookies();
  return findSession(cookieStore.get(sessionCookieName)?.value);
});

export async function getCurrentUser() {
  return (await getCurrentSession())?.user ?? null;
}

export async function requirePanelSession() {
  const session = await getCurrentSession();
  if (!session) redirect("/login");
  return session;
}

export async function requirePanelUser() {
  return (await requirePanelSession()).user;
}

export async function requireAdminSession() {
  const session = await requirePanelSession();
  if (session.user.role !== "admin") redirect("/");
  return session;
}

export function setSessionCookie(
  response: NextResponse,
  session?: { token: string; expiresAt: Date },
) {
  response.cookies.set(sessionCookieName, session?.token ?? "", {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: session?.expiresAt ?? new Date(0),
    ...(session ? {} : { maxAge: 0 }),
  });
  return response;
}
