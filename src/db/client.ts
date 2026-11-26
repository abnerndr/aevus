import "server-only";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

export type Database = NodePgDatabase<typeof schema> & { $client: Pool };

let database: Database | undefined;

export function getDb(): Database {
  if (!database) {
    const connectionString = process.env.DATABASE_URL;

    if (!connectionString) {
      throw new Error("Configure DATABASE_URL para conectar ao PostgreSQL.");
    }

    const pool = new Pool({ connectionString, connectionTimeoutMillis: 3_000 });
    pool.on("error", () => {
      console.error("Falha em uma conexão ociosa do PostgreSQL.");
    });

    database = drizzle(pool, { schema });
  }

  return database;
}
