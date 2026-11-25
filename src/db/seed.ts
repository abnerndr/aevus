import { getDb } from "./client";
import { feeRules } from "./schema";

const examples: (typeof feeRules.$inferInsert)[] = [
  {
    channel: "mercado_livre",
    listingType: "classic",
    commissionBps: 1200,
    fixedFeeCents: 600,
    shippingEstimateCents: 0,
    exampleLabel: "Exemplo de taxa do Mercado Livre Clássico",
  },
  {
    channel: "mercado_livre",
    listingType: "premium",
    commissionBps: 1700,
    fixedFeeCents: 600,
    shippingEstimateCents: 0,
    exampleLabel: "Exemplo de taxa do Mercado Livre Premium",
  },
  {
    channel: "shopee",
    listingType: "standard",
    commissionBps: 1400,
    fixedFeeCents: 400,
    shippingEstimateCents: 0,
    exampleLabel: "Exemplo de taxa da Shopee",
  },
  {
    channel: "tiktok_shop",
    listingType: "standard",
    commissionBps: 800,
    fixedFeeCents: 0,
    shippingEstimateCents: 0,
    exampleLabel: "Exemplo de taxa do TikTok Shop",
  },
];

async function main() {
  const db = getDb();

  try {
    const inserted = await db
      .insert(feeRules)
      .values(examples)
      .onConflictDoNothing({
        target: [feeRules.ownerId, feeRules.channel, feeRules.listingType, feeRules.categoryId],
      })
      .returning({ id: feeRules.id });
    console.log(`Exemplos de taxas inseridos: ${inserted.length}.`);
  } finally {
    await db.$client.end();
  }
}

void main().catch(() => {
  console.error("Falha ao inserir exemplos de taxas. Confira DATABASE_URL e as migrations.");
  process.exitCode = 1;
});
