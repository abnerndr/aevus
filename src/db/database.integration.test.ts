import { randomUUID } from "node:crypto";
import { Pool, type PoolClient } from "pg";
import { afterAll, describe, expect, it } from "vitest";

const databaseUrl = process.env.TEST_DATABASE_URL;

describe.skipIf(!databaseUrl)("PostgreSQL data invariants", () => {
  const pool = new Pool({ connectionString: databaseUrl });

  afterAll(() => pool.end());

  async function withOwners(
    test: (client: PoolClient, owner: string, otherOwner: string) => Promise<void>,
  ) {
    const client = await pool.connect();
    const owner = randomUUID();
    const otherOwner = randomUUID();

    try {
      await client.query("BEGIN");
      await client.query(
        "INSERT INTO users (id, name, email, password_hash) VALUES ($1, 'A', $2, 'test-only'), ($3, 'B', $4, 'test-only')",
        [owner, owner + "@example.test", otherOwner, otherOwner + "@example.test"],
      );
      await test(client, owner, otherOwner);
    } finally {
      let discard = false;
      try {
        await client.query("ROLLBACK");
      } catch {
        // Conexão pode já estar quebrada; ainda assim libera o client do pool.
        discard = true;
      }
      client.release(discard);
    }
  }

  async function insertStore(client: PoolClient, owner: string) {
    const result = await client.query<{ id: string }>(
      "INSERT INTO stores (owner_id, channel, shop_name, external_shop_id) VALUES ($1, 'mercado_livre', 'Loja', '900719925474099312345') RETURNING id",
      [owner],
    );
    return result.rows[0].id;
  }

  async function insertOrder(client: PoolClient, owner: string, store: string, externalId: string) {
    const result = await client.query<{ id: string }>(
      "INSERT INTO orders (owner_id, store_id, external_order_id, buyer_data, total_amount_cents, status) VALUES ($1, $2, $3, '{}', 1190, 'paid') RETURNING id",
      [owner, store, externalId],
    );
    return result.rows[0].id;
  }

  it("allows equal SKUs across owners and rejects duplicates within one owner", async () => {
    await withOwners(async (client, owner, otherOwner) => {
      const statement =
        "INSERT INTO products (owner_id, sku, title, cost_price_cents, base_price_cents) VALUES ($1, 'SHARED-SKU', 'Produto', 400, 1190)";
      await client.query(statement, [owner]);
      await client.query(statement, [otherOwner]);

      await expect(client.query(statement, [owner])).rejects.toMatchObject({ code: "23505" });
    });
  });

  it("rejects negative stock", async () => {
    await withOwners(async (client, owner) => {
      await expect(
        client.query(
          "INSERT INTO products (owner_id, sku, title, cost_price_cents, base_price_cents, stock) VALUES ($1, 'SKU', 'Produto', 400, 1190, -1)",
          [owner],
        ),
      ).rejects.toMatchObject({ code: "23514" });
    });
  });

  it("rejects attaching an order to another owner's store", async () => {
    await withOwners(async (client, owner, otherOwner) => {
      const store = await insertStore(client, otherOwner);

      await expect(insertOrder(client, owner, store, "order-01")).rejects.toMatchObject({
        code: "23503",
      });
    });
  });

  it("accepts a provider order ID in different stores and rejects a replay in the same store", async () => {
    await withOwners(async (client, owner, otherOwner) => {
      const store = await insertStore(client, owner);
      const otherStore = await insertStore(client, otherOwner);
      const externalId = "900719925474099312346";

      await insertOrder(client, owner, store, externalId);
      await insertOrder(client, otherOwner, otherStore, externalId);

      await expect(insertOrder(client, owner, store, externalId)).rejects.toMatchObject({
        code: "23505",
      });
    });
  });

  it("rejects setting an invoice from a different order as the active invoice", async () => {
    await withOwners(async (client, owner) => {
      const store = await insertStore(client, owner);
      const order = await insertOrder(client, owner, store, "order-01");
      const otherOrder = await insertOrder(client, owner, store, "order-02");
      const invoiceResult = await client.query<{ id: string }>(
        "INSERT INTO invoices (owner_id, order_id) VALUES ($1, $2) RETURNING id",
        [owner, order],
      );
      const invoiceId = invoiceResult.rows[0].id;
      const statement = "UPDATE orders SET invoice_id = $1 WHERE id = $2";

      await client.query(statement, [invoiceId, order]);
      await expect(client.query(statement, [invoiceId, otherOrder])).rejects.toMatchObject({
        code: "23503",
      });
    });
  });

  it("allows seller rates for the same channel and prevents duplicate owner defaults", async () => {
    await withOwners(async (client, owner, otherOwner) => {
      const statement =
        "INSERT INTO fee_rules (owner_id, channel, listing_type, commission_bps, fixed_fee_cents, shipping_estimate_cents) VALUES ($1, 'mercado_livre', 'classic', 500, 100, 0)";

      await client.query(statement, [owner]);
      await client.query(statement, [otherOwner]);

      await expect(client.query(statement, [owner])).rejects.toMatchObject({ code: "23505" });
    });
  });
});
