import { migrate } from "drizzle-orm/node-postgres/migrator";
import { getDb } from "./client";

async function main() {
  const db = getDb();

  try {
    await migrate(db, { migrationsFolder: "./drizzle" });
    console.log("Migrations aplicadas.");
  } finally {
    await db.$client.end();
  }
}

void main().catch(() => {
  console.error("Falha ao aplicar migrations. Confira DATABASE_URL e a pasta drizzle.");
  process.exitCode = 1;
});
