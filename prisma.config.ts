import { config } from "dotenv";
import { defineConfig } from "prisma/config";

// Variável já exportada vence. Depois .env.local, depois .env.
config({ path: ".env.local" });
config({ path: ".env" });

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "node --env-file-if-exists=.env --env-file-if-exists=.env.local --conditions=react-server --import tsx src/db/seed.ts",
  },
  datasource: {
    // `prisma generate` não conecta. O valor real entra no migrate e na aplicação.
    url: process.env.DATABASE_URL ?? "postgresql://aevus:senha-local@127.0.0.1:5432/aevus",
  },
});
