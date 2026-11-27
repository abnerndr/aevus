/**
 * DB-backed NF-e marketplace delivery worker.
 * Polls due jobs (including Shopee 5-minute delay) and survives process restart.
 *
 * Usage:
 *   INVOICE_DELIVERY_WORKER_SECRET=... APP_URL=http://127.0.0.1:3000 \
 *     node --import tsx src/workers/invoice-delivery.ts
 *
 * Or against the internal route from Compose (see docs/deploy-dokploy.md).
 */

const intervalMs = Number(process.env.INVOICE_DELIVERY_POLL_MS ?? "30000");
const appUrl = (process.env.APP_URL ?? "http://127.0.0.1:3000").replace(/\/$/, "");
const secret = (process.env.INVOICE_DELIVERY_WORKER_SECRET ?? "").trim();

if (!secret) {
  console.error("INVOICE_DELIVERY_WORKER_SECRET é obrigatório para o worker.");
  process.exit(1);
}

async function tick() {
  const response = await fetch(`${appUrl}/api/internal/invoice-delivery`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${secret}`,
      Accept: "application/json",
    },
  });
  const text = await response.text();
  if (!response.ok) {
    console.error(`[invoice-delivery] HTTP ${response.status}: ${text.slice(0, 300)}`);
    return;
  }
  console.log(`[invoice-delivery] ${new Date().toISOString()} ${text.slice(0, 500)}`);
}

async function main() {
  console.log(`[invoice-delivery] polling ${appUrl} every ${intervalMs}ms`);
  for (;;) {
    try {
      await tick();
    } catch (error) {
      console.error("[invoice-delivery] tick failed", error);
    }
    await new Promise((resolve) => setTimeout(resolve, intervalMs));
  }
}

void main();
