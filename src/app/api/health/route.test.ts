import { expect, it, vi } from "vitest";
import { getDb } from "@/db/client";
import { GET } from "./route";

vi.mock("@/db/client", () => ({ getDb: vi.fn() }));

it("reports readiness after a successful PostgreSQL query", async () => {
  const execute = vi.fn().mockResolvedValue({ rows: [] });
  vi.mocked(getDb).mockReturnValue({ execute } as unknown as ReturnType<typeof getDb>);

  const response = await GET();

  expect(execute).toHaveBeenCalledOnce();
  expect(response.status).toBe(200);
  expect(response.headers.get("cache-control")).toBe("no-store");
  expect(await response.json()).toEqual({
    success: true,
    data: { status: "ok" },
  });
});

it("reports unavailable without disclosing database errors", async () => {
  const execute = vi.fn().mockRejectedValue(new Error("private-database.example"));
  vi.mocked(getDb).mockReturnValue({ execute } as unknown as ReturnType<typeof getDb>);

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
