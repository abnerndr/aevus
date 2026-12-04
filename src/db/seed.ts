import { hashPassword } from "@/lib/auth/password";

import { closeDb, getDb } from "./client";

const defaultAdminEmail = "admin@aevus.local";
const defaultAdminPassword = "altere-esta-senha";
const defaultAdminName = "Administrador";

const feeExamples = [
  {
    channel: "mercado_livre" as const,
    listingType: "classic",
    commissionBps: 1200,
    fixedFeeCents: 600,
    shippingEstimateCents: 0,
    exampleLabel: "Exemplo de taxa do Mercado Livre Clássico",
  },
  {
    channel: "mercado_livre" as const,
    listingType: "premium",
    commissionBps: 1700,
    fixedFeeCents: 600,
    shippingEstimateCents: 0,
    exampleLabel: "Exemplo de taxa do Mercado Livre Premium",
  },
  {
    channel: "shopee" as const,
    listingType: "standard",
    commissionBps: 1400,
    fixedFeeCents: 400,
    shippingEstimateCents: 0,
    exampleLabel: "Exemplo de taxa da Shopee",
  },
  {
    channel: "tiktok_shop" as const,
    listingType: "standard",
    commissionBps: 800,
    fixedFeeCents: 0,
    shippingEstimateCents: 0,
    exampleLabel: "Exemplo de taxa do TikTok Shop",
  },
];

function adminIdentity() {
  const email = (process.env.ADMIN_EMAIL ?? defaultAdminEmail).trim().toLowerCase();
  const name = (process.env.ADMIN_NAME ?? defaultAdminName).trim() || defaultAdminName;
  const password = process.env.ADMIN_PASSWORD ?? (
    process.env.NODE_ENV === "production" ? "" : defaultAdminPassword
  );
  return { email, name, password };
}

export async function seedDatabase() {
  const db = getDb();
  let insertedExamples = 0;

  for (const example of feeExamples) {
    const existing = await db.feeRule.findFirst({
      where: {
        ownerId: null,
        channel: example.channel,
        listingType: example.listingType,
        categoryId: null,
      },
      select: { id: true },
    });
    if (existing) continue;

    await db.feeRule.create({
      data: { ...example, ownerId: null, categoryId: null },
    });
    insertedExamples += 1;
  }

  const admin = adminIdentity();
  const existingAdmin = await db.user.findFirst({
    where: { email: { equals: admin.email, mode: "insensitive" } },
    select: { id: true, role: true },
  });

  if (!existingAdmin) {
    if (!admin.email || !admin.password) {
      throw new Error("Defina ADMIN_EMAIL e ADMIN_PASSWORD para criar o administrador.");
    }
    await db.user.create({
      data: {
        name: admin.name,
        email: admin.email,
        passwordHash: await hashPassword(admin.password),
        role: "admin",
      },
    });
    console.log(`Administrador criado: ${admin.email}.`);
  } else if (existingAdmin.role !== "admin") {
    await db.user.update({ where: { id: existingAdmin.id }, data: { role: "admin" } });
    console.log(`Conta promovida a administrador: ${admin.email}.`);
  } else {
    console.log(`Administrador já existe: ${admin.email}.`);
  }

  console.log(`Exemplos de taxas inseridos: ${insertedExamples}.`);
}

const entry = process.argv[1]?.replaceAll("\\", "/") ?? "";
if (entry.endsWith("/src/db/seed.ts")) {
  seedDatabase()
    .catch(() => {
      console.error("Falha ao inserir o administrador e os exemplos de taxas. Confira DATABASE_URL e as migrations.");
      process.exitCode = 1;
    })
    .finally(() => closeDb());
}
