export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.NEXT_PHASE === "phase-production-build") return;
  if (!process.env.DATABASE_URL) return;

  const { seedDatabase } = await import("./db/seed");
  try {
    await seedDatabase();
  } catch (error) {
    console.error("Seed automático não aplicado. Execute npm run db:migrate.", error);
  }
}
