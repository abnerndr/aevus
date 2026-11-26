import "server-only";

import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, sql } from "drizzle-orm";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { NextResponse } from "next/server";
import { cache } from "react";

import { getDb, type Database } from "@/db/client";
import { sessions, users } from "@/db/schema";
import type { LoginInput, RegistrationInput } from "@/schemas/auth";

import { hashPassword, verifyPassword } from "./password";

export const sessionCookieName = "aevus_session";
const sessionLifetimeSeconds = 7 * 24 * 60 * 60;
const publicUserSelection = { id: users.id, name: users.name, email: users.email };
export type SessionUser = Pick<typeof users.$inferSelect, keyof typeof publicUserSelection>;
type CurrentSession = { id: string; user: SessionUser };

function tokenHash(token?: string) {
  return token && /^[A-Za-z0-9_-]{43}$/.test(token)
    ? createHash("sha256").update(token).digest("hex")
    : null;
}

async function issueSession(
  db: Pick<Database, "insert" | "delete">,
  ownerId: string,
  currentToken?: string,
) {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + sessionLifetimeSeconds * 1000);
  const previousHash = tokenHash(currentToken);

  if (previousHash) {
    await db.delete(sessions).where(eq(sessions.tokenHash, previousHash));
  }

  await db.insert(sessions).values({
    ownerId,
    tokenHash: createHash("sha256").update(token).digest("hex"),
    expiresAt,
  });

  return { token, expiresAt };
}

export async function registerAccount(input: RegistrationInput, currentToken?: string) {
  const passwordHash = await hashPassword(input.password);

  return getDb().transaction(async (db) => {
    const [user] = await db.insert(users)
      .values({ name: input.name, email: input.email, passwordHash })
      .onConflictDoNothing()
      .returning(publicUserSelection);

    if (!user) return null;
    return { user, session: await issueSession(db, user.id, currentToken) };
  });
}

export async function loginAccount(input: LoginInput, currentToken?: string) {
  const db = getDb();
  const [account] = await db.select({ ...publicUserSelection, passwordHash: users.passwordHash })
    .from(users)
    .where(sql`lower(${users.email}) = ${input.email}`)
    .limit(1);

  const valid = await verifyPassword(input.password, account?.passwordHash);
  if (!account || !valid) return null;

  const user = { id: account.id, name: account.name, email: account.email };
  const session = await db.transaction((tx) => issueSession(tx, user.id, currentToken));
  return { user, session };
}

export async function findSession(token?: string): Promise<CurrentSession | null> {
  const hash = tokenHash(token);
  if (!hash) return null;

  const [session] = await getDb().select({ id: sessions.id, user: publicUserSelection })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.ownerId))
    .where(and(eq(sessions.tokenHash, hash), gt(sessions.expiresAt, sql`now()`)))
    .limit(1);

  return session ?? null;
}

export async function revokeSession(token?: string) {
  const hash = tokenHash(token);
  if (!hash) return false;

  const [session] = await getDb().delete(sessions)
    .where(eq(sessions.tokenHash, hash))
    .returning({ active: sql<boolean>`${sessions.expiresAt} > now()` });

  return session?.active ?? false;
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
