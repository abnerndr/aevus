import { Duplex } from "node:stream";
import { setTimeout as delay } from "node:timers/promises";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { expect, it, vi } from "vitest";
import { getDb } from "@/db/client";
import * as schema from "@/db/schema";
import { GET } from "./route";

vi.mock("@/db/client", () => ({ getDb: vi.fn() }));

it("reports readiness after a successful PostgreSQL query", async () => {
  const query = vi.fn().mockResolvedValue({ rows: [] });
  vi.mocked(getDb).mockReturnValue({ $client: { query } } as unknown as ReturnType<typeof getDb>);

  const response = await GET();

  expect(query).toHaveBeenCalledOnce();
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(await response.json()).toEqual({
    success: true,
    data: { status: "ok" },
  });
});

it("reports unavailable without disclosing database errors", async () => {
  const query = vi.fn().mockRejectedValue(new Error("private-database.example"));
  vi.mocked(getDb).mockReturnValue({ $client: { query } } as unknown as ReturnType<typeof getDb>);

  const response = await GET();

  expect(response.status).toBe(503);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(await response.json()).toEqual({
    success: false,
    error: {
      code: "INDISPONIVEL",
      message: "Serviço temporariamente indisponível.",
    },
  });
});

it("reports unavailable when an established PostgreSQL connection stops answering", async () => {
  // Minimal backend messages for authentication, readiness and one completed SELECT.
  const authenticationOk = Buffer.from("520000000800000000", "hex");
  const readyForQuery = Buffer.from("5a0000000549", "hex");
  const commandComplete = Buffer.from("430000000d53454c454354203100", "hex");
  let queryCount = 0;

  const stream = Object.assign(
    new Duplex({
      read() {},
      write(chunk: Buffer, _encoding, done) {
        if (chunk[0] === 0) {
          queueMicrotask(() => this.push(Buffer.concat([authenticationOk, readyForQuery])));
        } else if (chunk[0] === "Q".charCodeAt(0) && ++queryCount === 1) {
          queueMicrotask(() => this.push(Buffer.concat([commandComplete, readyForQuery])));
        }
        done();
      },
    }),
    {
      connect() {
        queueMicrotask(() => stream.emit("connect"));
      },
      setNoDelay() {},
      ref() {},
      unref() {},
    },
  );
  const pool = new Pool({ stream: () => stream, connectionTimeoutMillis: 3_000 });
  vi.mocked(getDb).mockReturnValue(drizzle(pool, { schema }));

  const deadline = new AbortController();
  try {
    expect((await GET()).status).toBe(200);
    const stalledResponse = await Promise.race([
      GET(),
      delay(1_750, "no response", { signal: deadline.signal }),
    ]);

    expect(queryCount).toBe(2);
    expect(stalledResponse).toMatchObject({ status: 503 });
  } finally {
    deadline.abort();
    const closed = pool.end();
    stream.destroy();
    await closed;
  }
});
