import { execFileSync } from "node:child_process";
import path from "node:path";
import { Pool } from "pg";

import { closeDb } from "./client";
import { seedDatabase } from "./seed";

const initMigration = "20251204143000_init";

function prisma(args: string[]) {
  const binary = path.resolve("node_modules/.bin/prisma");
  execFileSync(binary, args, { stdio: "inherit", env: process.env });
}

async function baselineExistingDatabase(connectionString: string) {
  const pool = new Pool({ connectionString, connectionTimeoutMillis: 3_000 });
  try {
    const result = await pool.query<{
      users: string | null;
      focusIssuers: string | null;
      prismaMigrations: string | null;
    }>(`
      SELECT to_regclass('public.users')::text AS users,
             to_regclass('public.focus_issuers')::text AS "focusIssuers",
             to_regclass('public._prisma_migrations')::text AS "prismaMigrations"
    `);
    const row = result.rows[0];
    if (!row?.users || row.prismaMigrations) return;

    if (!row.focusIssuers) {
      throw new Error(
        "O banco tem tabelas antigas incompletas. Conclua as migrations anteriores ou recrie o volume do PostgreSQL.",
      );
    }

    prisma(["migrate", "resolve", "--applied", initMigration]);
  } finally {
    await pool.end();
  }
}

async function main() {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("Configure DATABASE_URL para conectar ao PostgreSQL.");
  }

  await baselineExistingDatabase(connectionString);
  prisma(["migrate", "deploy"]);
  await seedDatabase();
}

main()
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : "Falha ao aplicar migrations.");
    console.error("Confira DATABASE_URL e a pasta prisma/migrations.");
    process.exitCode = 1;
  })
  .finally(() => closeDb());
