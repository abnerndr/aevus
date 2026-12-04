import "server-only";

import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";

import { PrismaClient } from "@/generated/prisma/client";

let pool: Pool | undefined;
let prisma: PrismaClient | undefined;

export function getPool() {
  if (!pool) {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) {
      throw new Error("Configure DATABASE_URL para conectar ao PostgreSQL.");
    }

    pool = new Pool({ connectionString, connectionTimeoutMillis: 3_000 });
    pool.on("error", () => {
      console.error("Falha em uma conexão ociosa do PostgreSQL.");
    });
  }

  return pool;
}

export function getDb() {
  if (!prisma) {
    prisma = new PrismaClient({ adapter: new PrismaPg(getPool()) });
  }

  return prisma;
}

export async function closeDb() {
  await prisma?.$disconnect();
  await pool?.end();
  prisma = undefined;
  pool = undefined;
}
